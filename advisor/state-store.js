// state-store.js — Almacén volátil unificado.
//   · MemoryStore : Map en RAM con TTL pasivo (1–10 agentes, < 0.5 ms).
//   · RedisStore  : cliente RESP2 nativo (node:net / node:tls) para enjambres masivos.
// Cero retención en disco. Si Redis falla, degrada a RAM local (fail-open) y reintenta cada 5 s.
// API (todas async): get, set(k,v,px), del, setNxPx(k,v,px)→bool, incrFloatEx(k,delta,px)→number, close().
import net from 'node:net';
import tls from 'node:tls';

const now = () => Date.now();

// ───────────────────────── RAM ─────────────────────────
export class MemoryStore {
  kind = 'memory';
  #m = new Map();
  #ops = 0;
  #swept = now();

  #live(k) {
    const e = this.#m.get(k);
    if (!e) return undefined;
    if (e.x <= now()) { this.#m.delete(k); return undefined; }
    return e;
  }
  // Limpieza pasiva: nunca hay timers; se barre cada 256 ops (máx. 1×/s).
  #tick() {
    if (this.#m.size > 200_000) this.#m.clear(); // tope duro anti-fuga
    if ((++this.#ops & 255) !== 0 && this.#m.size < 50_000) return;
    const t = now();
    if (t - this.#swept < 1000) return;
    this.#swept = t;
    for (const [k, e] of this.#m) if (e.x <= t) this.#m.delete(k);
  }

  async get(k) { this.#tick(); return this.#live(k)?.v ?? null; }
  async set(k, v, px) { this.#tick(); this.#m.set(k, { v: String(v), x: now() + px }); }
  async del(k) { this.#m.delete(k); }
  async setNxPx(k, v, px) {
    this.#tick();
    if (this.#live(k)) return false;
    this.#m.set(k, { v: String(v), x: now() + px });
    return true;
  }
  // Ventana fija: el TTL se fija en el primer incremento (igual que el script Lua de Redis).
  async incrFloatEx(k, d, px) {
    this.#tick();
    const e = this.#live(k);
    if (e) { e.v = String(Number(e.v) + d); return Number(e.v); }
    this.#m.set(k, { v: String(d), x: now() + px });
    return d;
  }
  close() { this.#m.clear(); }
}

// ───────────────────────── Redis (RESP2) ─────────────────────────
const P = 'kadv:';
const SCRIPT =
  "local v=redis.call('INCRBYFLOAT',KEYS[1],ARGV[1]) " +
  "if redis.call('PTTL',KEYS[1])<0 then redis.call('PEXPIRE',KEYS[1],ARGV[2]) end return v";

const enc = (args) => {
  let s = `*${args.length}\r\n`;
  for (const a of args) { const t = String(a); s += `$${Buffer.byteLength(t)}\r\n${t}\r\n`; }
  return s;
};

// Parser RESP incremental → [valor, siguiente] | null (frame incompleto). Tolera tipos RESP3.
function parse(b, i = 0) {
  if (i >= b.length) return null;
  const eol = b.indexOf('\r\n', i);
  if (eol < 0) return null;
  const t = String.fromCharCode(b[i]);
  const line = b.toString('utf8', i + 1, eol);
  const next = eol + 2;
  switch (t) {
    case '+': return [line, next];
    case '-': return [Object.assign(new Error(line), { server: true }), next];
    case ':': case ',': return [Number(line), next];
    case '#': return [line === 't', next];
    case '_': return [null, next];
    case '$': {
      const n = Number(line);
      if (n < 0) return [null, next];
      if (b.length < next + n + 2) return null;
      return [b.toString('utf8', next, next + n), next + n + 2];
    }
    case '*': case '~': case '>': case '%': {
      let n = Number(line);
      if (n < 0) return [null, next];
      if (t === '%') n *= 2;
      const out = [];
      let p = next;
      for (let k = 0; k < n; k++) { const r = parse(b, p); if (!r) return null; out.push(r[0]); p = r[1]; }
      return [out, p];
    }
    default: throw new Error('RESP inválido');
  }
}

export class RedisStore {
  kind = 'redis';
  #cfg; #fb = new MemoryStore(); #log; #timeout;
  #sock = null; #ready = null; #q = []; #buf = Buffer.alloc(0);
  #downUntil = 0; #warned = false;

  constructor(url, { log, timeoutMs = 150 } = {}) {
    const u = new URL(url);
    this.#cfg = {
      host: u.hostname || '127.0.0.1',
      port: Number(u.port) || 6379,
      tls: u.protocol === 'rediss:',
      user: decodeURIComponent(u.username || ''),
      pass: decodeURIComponent(u.password || ''),
      db: Number(u.pathname.slice(1)) || 0,
    };
    this.#log = log;
    this.#timeout = timeoutMs;
  }

  #dial() {
    return new Promise((resolve, reject) => {
      const { host, port, tls: secure } = this.#cfg;
      const s = secure ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
      s.setNoDelay(true);
      s.unref();
      s.setTimeout(300, () => s.destroy(new Error('connect timeout')));
      s.once('error', reject);
      s.once(secure ? 'secureConnect' : 'connect', () => { s.off('error', reject); s.setTimeout(0); this.#sock = s; resolve(); });
      s.on('error', (e) => this.#drop(e));
      s.on('close', () => this.#drop(new Error('conexión cerrada')));
      s.on('data', (d) => this.#onData(d));
    });
  }

  #up() {
    return (this.#ready ??= (async () => {
      await this.#dial();
      const { user, pass, db } = this.#cfg;
      if (pass) await this.#raw(user ? ['AUTH', user, pass] : ['AUTH', pass]);
      if (db) await this.#raw(['SELECT', db]);
    })().catch((e) => { this.#drop(e); throw e; }));
  }

  #drop(e) {
    const s = this.#sock;
    this.#sock = null; this.#ready = null; this.#buf = Buffer.alloc(0);
    s?.destroy();
    for (const p of this.#q.splice(0)) { clearTimeout(p.t); p.rej(e); }
    this.#downUntil = now() + 5000;
    if (!this.#warned) { this.#warned = true; this.#log?.warn(`Redis no disponible (${e.message}); usando RAM local`); }
  }

  #onData(d) {
    this.#buf = this.#buf.length ? Buffer.concat([this.#buf, d]) : d;
    try {
      for (;;) {
        const r = parse(this.#buf);
        if (!r) break;
        this.#buf = this.#buf.subarray(r[1]);
        const p = this.#q.shift();
        if (!p) continue;
        clearTimeout(p.t);
        if (r[0] instanceof Error) p.rej(r[0]); else p.res(r[0]);
      }
    } catch (e) { this.#drop(e); }
  }

  #raw(args) {
    return new Promise((res, rej) => {
      const p = { res, rej, t: null };
      p.t = setTimeout(() => rej(new Error('redis timeout')), this.#timeout);
      p.t.unref();
      this.#q.push(p);
      this.#sock.write(enc(args));
    });
  }

  async #do(fn, fb) {
    if (now() < this.#downUntil) return fb();
    try {
      await this.#up();
      const r = await fn();
      if (this.#warned) { this.#warned = false; this.#log?.info('Redis restablecido'); }
      return r;
    } catch (e) {
      if (!e.server) this.#drop(e); // errores de red/timeout resincronizan la conexión
      return fb();
    }
  }

  get(k) { return this.#do(() => this.#raw(['GET', P + k]), () => this.#fb.get(k)); }
  set(k, v, px) { return this.#do(async () => { await this.#raw(['SET', P + k, v, 'PX', Math.ceil(px)]); }, () => this.#fb.set(k, v, px)); }
  del(k) { return this.#do(async () => { await this.#raw(['DEL', P + k]); }, () => this.#fb.del(k)); }
  setNxPx(k, v, px) { return this.#do(async () => (await this.#raw(['SET', P + k, v, 'NX', 'PX', Math.ceil(px)])) === 'OK', () => this.#fb.setNxPx(k, v, px)); }
  incrFloatEx(k, d, px) { return this.#do(async () => Number(await this.#raw(['EVAL', SCRIPT, 1, P + k, d, Math.ceil(px)])), () => this.#fb.incrFloatEx(k, d, px)); }
  close() { this.#sock?.destroy(); this.#fb.close(); }
}

export function createStore({ env = process.env, log } = {}) {
  if (env.REDIS_URL) {
    try { return new RedisStore(env.REDIS_URL, { log }); }
    catch { log?.warn('REDIS_URL inválida; usando RAM local'); } // nunca se imprime la URL (puede traer credenciales)
  }
  return new MemoryStore();
}

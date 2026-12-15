// pqc-node-kit/planes.js  -  Adaptador Strategy (en memoria) para los 3 planes comerciales.
//
//   Start     SHA3-256: deteccion de bucles y colisiones (sin claves; solo integridad).
//   Scale     ML-DSA-44: anti-secuestro de sesion (clave ligada a la sesion) + oraculo de salud firmado.
//   Sovereign Ed25519 + ML-DSA-65 + sesion en Redis efimero con TTL estricto (~2 KB por sesion, tope 4 KB).
//
// Interfaz comun:  plan.sign(payload) -> header | await plan.verify(sid, header, payload) -> {ok, ...} | plan.close()
// Nunca lanza en verify(): devuelve {ok:false, reason}. El llamador decide si descarta en silencio.
import { createHash } from 'node:crypto';
import { PLAN, MS, Sealer, openAt, decodeHeader } from './core.js';

const sha3hex = (x) => createHash('sha3-256').update(x).digest('hex');
const fail = (reason) => ({ ok: false, reason });
const codeOf = (e) => (e && e.code) || 'error';
const evictOldest = (map, max) => { while (map.size > max) map.delete(map.keys().next().value); };

// ------------------------------------------------------------ stores (TTL estricto)
export const MAX_TTL_SEC = 86400;
function assertTtl(t) {
  if (!Number.isInteger(t) || t < 1 || t > MAX_TTL_SEC) {
    throw new RangeError('TTL estricto requerido: entero entre 1 y 86400 s');
  }
}
/** Store en memoria (tests / single-node). Mismo contrato que Redis. */
export class MemoryStore {
  #m = new Map(); #clock;
  constructor(clock = Date.now) { this.#clock = clock; }
  async set(key, value, ttlSec) {
    assertTtl(ttlSec);
    if (typeof value !== 'string') throw new TypeError('value debe ser string');
    this.#m.set(key, { v: value, exp: this.#clock() + ttlSec * 1000 });
  }
  async get(key) {
    const e = this.#m.get(key);
    if (!e) return null;
    if (this.#clock() >= e.exp) { this.#m.delete(key); return null; }
    return e.v;
  }
  async del(key) { this.#m.delete(key); }
  get size() { return this.#m.size; }
}
/** ioredis:  createPlan('sovereign', { store: fromIoredis(redis), ... }) */
export const fromIoredis = (c) => ({
  set: (k, v, ttl) => { assertTtl(ttl); return c.set(k, v, 'EX', ttl); },
  get: (k) => c.get(k),
  del: (k) => c.del(k),
});
/** node-redis v4+ */
export const fromNodeRedis = (c) => ({
  set: (k, v, ttl) => { assertTtl(ttl); return c.set(k, v, { EX: ttl }); },
  get: (k) => c.get(k),
  del: (k) => c.del(k),
});

// ------------------------------------------------------------------------ Start
export class StartPlan {
  id = PLAN.START;
  #sealer; #hist = new Map(); #seen = new Map(); #o; #windowNs;
  constructor({ loopThreshold = 3, history = 32, maxSessions = 10000, maxDigests = 10000, windowMs = 50 } = {}) {
    this.#o = { loopThreshold, history, maxSessions, maxDigests };
    this.#windowNs = BigInt(windowMs) * MS;
    this.#sealer = new Sealer(PLAN.START, Buffer.alloc(32), Buffer.alloc(32));
    this.pk = this.#sealer.publicKey();
  }
  sign(payload) { return this.#sealer.sealHeader(payload); }
  /** Bucle = mismo hash repetido >= loopThreshold veces en la sesion. Colision = mismo hash desde otra sesion. */
  observe(sid, payload) {
    const h = sha3hex(typeof payload === 'string' ? Buffer.from(payload) : payload);
    let arr = this.#hist.get(sid);
    if (!arr) { arr = []; this.#hist.set(sid, arr); evictOldest(this.#hist, this.#o.maxSessions); }
    arr.push(h);
    if (arr.length > this.#o.history) arr.shift();
    const repeats = arr.reduce((n, x) => n + (x === h ? 1 : 0), 0);
    const prev = this.#seen.get(h);
    this.#seen.delete(h);
    this.#seen.set(h, sid);
    evictOldest(this.#seen, this.#o.maxDigests);
    return { hash: h, repeats, loop: repeats >= this.#o.loopThreshold, collision: prev !== undefined && prev !== sid };
  }
  async verify(sid, header, payload) {
    try {
      const p = decodeHeader(header);
      if (!p) return fail('BadFormat');
      openAt(p, payload, this.pk, this.#windowNs);
    } catch (e) { return fail(codeOf(e)); }
    return { ok: true, ...this.observe(sid, payload) };
  }
  close() { this.#sealer.wipe(); this.#hist.clear(); this.#seen.clear(); }
}

// ------------------------------------------------------------------------ Scale
export class ScalePlan {
  id = PLAN.SCALE;
  #sealer; #sessions = new Map(); #windowNs; #max;
  constructor({ sealer, windowMs = 50, maxSessions = 10000 } = {}) {
    if (!sealer || sealer.plan !== PLAN.SCALE) throw new TypeError('Scale requiere un Sealer(PLAN.SCALE)');
    this.#sealer = sealer;
    this.#windowNs = BigInt(windowMs) * MS;
    this.#max = maxSessions;
    this.pk = sealer.publicKey();
  }
  /** Liga la sesion a la clave publica del cliente: un sid robado sin la clave no sirve. */
  bind(sid, clientPk) {
    if (!clientPk || clientPk.plan !== PLAN.SCALE) throw new TypeError('clientPk de plan Scale requerida');
    this.#sessions.set(sid, { pk: clientPk, last: 0n });
    evictOldest(this.#sessions, this.#max);
  }
  unbind(sid) { this.#sessions.delete(sid); }
  sign(payload) { return this.#sealer.sealHeader(payload); }
  async verify(sid, header, payload) {
    const s = this.#sessions.get(sid);
    if (!s) return fail('unbound');
    try {
      const p = decodeHeader(header);
      if (!p) return fail('BadFormat');
      const meta = openAt(p, payload, s.pk, this.#windowNs);
      if (meta.tsNs <= s.last) return fail('hijack_or_replay'); // el tiempo solo avanza
      s.last = meta.tsNs;
      return { ok: true, tsNs: meta.tsNs };
    } catch (e) { return fail(codeOf(e)); }
  }
  /** Oraculo de salud: estado firmado con ML-DSA-44; el cliente lo verifica con la clave publica del servidor. */
  attestHealth(stats = {}) {
    const body = JSON.stringify({ status: 'ok', ts: Date.now(), ...stats });
    return { body, proof: this.#sealer.sealHeader(body) };
  }
  static verifyHealth(body, proof, serverPk, windowMs = 5000) {
    try {
      const p = decodeHeader(proof);
      if (!p) return false;
      openAt(p, body, serverPk, BigInt(windowMs) * MS);
      return true;
    } catch { return false; }
  }
  close() { this.#sealer.wipe(); this.#sessions.clear(); }
}

// -------------------------------------------------------------------- Sovereign
// Registro de sesion (binario, luego Base64): ver(1) | exp_ms(8) | last_ts_ns(8) | ed_pk(32) | pq_pk(1952)
export const SESSION_BYTES = 1 + 8 + 8 + 32 + 1952; // 2001 B  (< 4 KB)
export class SovereignPlan {
  id = PLAN.SOVEREIGN;
  #sealer; #store; #ttl; #windowNs; #now; #prefix;
  constructor({ sealer, store, ttlSec = 900, windowMs = 50, now = Date.now, prefix = 'qp:sess:' } = {}) {
    if (!sealer || sealer.plan !== PLAN.SOVEREIGN) throw new TypeError('Sovereign requiere un Sealer(PLAN.SOVEREIGN)');
    if (!store || typeof store.set !== 'function') throw new TypeError('store requerido (Redis/MemoryStore)');
    assertTtl(ttlSec);
    this.#sealer = sealer; this.#store = store; this.#ttl = ttlSec;
    this.#windowNs = BigInt(windowMs) * MS; this.#now = now; this.#prefix = prefix;
    this.pk = sealer.publicKey();
  }
  async open(sid, clientPk, ttlSec = this.#ttl) {
    assertTtl(ttlSec);
    if (!clientPk || clientPk.plan !== PLAN.SOVEREIGN) throw new TypeError('clientPk de plan Sovereign requerida');
    const b = Buffer.alloc(SESSION_BYTES);
    try {
      b[0] = 1;
      b.writeBigUInt64BE(BigInt(this.#now()) + BigInt(ttlSec) * 1000n, 1);
      clientPk.ed.copy(b, 17);
      clientPk.pq.copy(b, 49);
      await this.#store.set(this.#prefix + sid, b.toString('base64'), ttlSec);
    } finally { b.fill(0); }
  }
  async close(sid) { await this.#store.del(this.#prefix + sid); }
  sign(payload) { return this.#sealer.sealHeader(payload); }
  async verify(sid, header, payload) {
    const key = this.#prefix + sid;
    const raw = await this.#store.get(key);
    if (!raw) return fail('no_session');
    const b = Buffer.from(raw, 'base64');
    try {
      if (b.length !== SESSION_BYTES || b[0] !== 1) return fail('corrupt_session');
      const exp = b.readBigUInt64BE(1);
      const nowMs = BigInt(this.#now());
      if (nowMs >= exp) { await this.#store.del(key); return fail('expired'); }
      const pk = { plan: PLAN.SOVEREIGN, ed: Buffer.from(b.subarray(17, 49)), pq: Buffer.from(b.subarray(49)) };
      const p = decodeHeader(header);
      if (!p) return fail('BadFormat');
      const meta = openAt(p, payload, pk, this.#windowNs);
      if (meta.tsNs <= b.readBigUInt64BE(9)) return fail('hijack_or_replay');
      b.writeBigUInt64BE(meta.tsNs, 9);
      const remaining = Math.ceil(Number(exp - nowMs) / 1000); // el TTL NUNCA se extiende
      if (remaining < 1) return fail('expired');
      await this.#store.set(key, b.toString('base64'), remaining);
      return { ok: true, tsNs: meta.tsNs };
    } catch (e) {
      return fail(codeOf(e));
    } finally { b.fill(0); } // limpieza de RAM del registro de sesion
  }
  wipe() { this.#sealer.wipe(); }
}

// ----------------------------------------------------------------------- fabrica
/** createPlan('start' | 'scale' | 'sovereign' | PLAN.x, opciones) */
export function createPlan(plan, opts = {}) {
  const id = typeof plan === 'string' ? PLAN[plan.toUpperCase()] : plan;
  switch (id) {
    case PLAN.START: return new StartPlan(opts);
    case PLAN.SCALE: return new ScalePlan(opts);
    case PLAN.SOVEREIGN: return new SovereignPlan(opts);
    default: throw new TypeError(`plan desconocido: ${plan}`);
  }
}

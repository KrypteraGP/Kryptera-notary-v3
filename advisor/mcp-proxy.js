// mcp-proxy.js — Proxy JSON-RPC transparente por stdio (NDJSON, el transporte estándar de MCP).
// Cliente ⇄ [Advisor] ⇄ servidor MCP hijo.  Solo se inspeccionan los `tools/call`; todo lo demás pasa intacto.
// REGLA DE ORO: stdout pertenece al protocolo. Todo diagnóstico va por stderr.
import { spawn } from 'node:child_process';

// Quoting para cmd.exe (Windows exige shell para .cmd/.bat tras CVE-2024-27980; los args vienen de la config del usuario).
const winQuote = (a) => (/^[\w@%+=:,./\\-]+$/.test(a) ? a : `"${a.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`);

function launch(cmd, args) {
  // La licencia y la config del Advisor no se filtran al servidor hijo.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('KRYPTERA_')));
  const opts = { stdio: ['pipe', 'pipe', 'inherit'], env, windowsHide: true };
  if (process.platform === 'win32' && !/\.exe$/i.test(cmd)) return spawn(cmd, args.map(winQuote), { ...opts, shell: true });
  return spawn(cmd, args, opts);
}

/** @returns {Promise<number>} código de salida del servidor hijo */
export function runProxy({ cmd, args = [], advisor, agentId, log, stdin = process.stdin, stdout = process.stdout }) {
  return new Promise((resolve) => {
    let child;
    try { child = launch(cmd, args); } catch (e) { log.warn(`no se pudo iniciar «${cmd}»: ${e.message}`); resolve(127); return; }

    let done = false;
    const finish = (code) => {
      if (done) return;
      done = true;
      process.off('SIGINT', kill);
      process.off('SIGTERM', kill);
      resolve(code);
    };
    const kill = () => { try { child.kill(); } catch { /* ya terminó */ } };
    process.once('SIGINT', kill);
    process.once('SIGTERM', kill);

    stdout.on?.('error', () => {});
    child.stdin.on('error', () => {});
    child.on('error', (e) => { log.warn(`no se pudo iniciar «${cmd}»: ${e.message}`); finish(127); });
    child.on('close', (code, sig) => finish(code ?? (sig ? 1 : 0)));

    // Un único escritor de líneas completas hacia stdout (evita intercalar mensajes del hijo y respuestas propias).
    const emit = (line) => { try { stdout.write(`${line}\n`); } catch { /* cliente cerrado */ } };
    const toChild = (line) => { if (child.stdin.writable) child.stdin.write(`${line}\n`); };

    const handle = async (line) => {
      try {
        if (!line.includes('"tools/call"')) return toChild(line); // camino rápido: sin JSON.parse
        let msg;
        try { msg = JSON.parse(line); } catch { return toChild(line); }
        if (msg?.method !== 'tools/call' || msg.id === undefined) return toChild(line);

        const p = msg.params ?? {};
        const v = await advisor.inspect({ tool: String(p.name ?? ''), args: p.arguments, agentId });
        if (v.proceed) {
          if (v.stripped) return toChild(JSON.stringify({ ...msg, params: { ...p, arguments: v.arguments } }));
          return toChild(line);
        }
        // Bloqueo: se responde al cliente como resultado de herramienta (el LLM lo lee y se auto-corrige).
        emit(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { isError: true, content: [{ type: 'text', text: v.message }] } }));
      } catch (e) {
        log.warn(`error en el proxy, se reenvía sin inspeccionar: ${e.message}`);
        toChild(line);
      }
    };

    // Cliente → hijo. La cola preserva el orden aunque la inspección sea asíncrona (Redis).
    let q = Promise.resolve();
    let inb = '';
    stdin.setEncoding?.('utf8');
    stdin.on('data', (d) => {
      inb += d;
      let i;
      while ((i = inb.indexOf('\n')) >= 0) {
        const l = inb.slice(0, i);
        inb = inb.slice(i + 1);
        q = q.then(() => handle(l));
      }
    });
    stdin.on('end', () => {
      q = q.then(() => (inb ? handle(inb) : undefined)).then(() => child.stdin.end());
    });

    // Hijo → cliente, línea a línea.
    let outb = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      outb += d;
      let i;
      while ((i = outb.indexOf('\n')) >= 0) { emit(outb.slice(0, i)); outb = outb.slice(i + 1); }
    });
    child.stdout.on('end', () => { if (outb) emit(outb); outb = ''; });
  });
}

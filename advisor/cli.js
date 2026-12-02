#!/usr/bin/env node
// cli.js — Punto de entrada universal:  npx -y @krypteragp/advisor --wrap <cmd> [args...]   |   --http [--port N]
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { bootstrap, SITE } from './advisor.js';
import { runProxy } from './mcp-proxy.js';
import { startServer } from './server.js';

if (Number(process.versions.node.split('.')[0]) < 22) {
  process.stderr.write(`Kryptera Advisor requiere Node.js >= 22 (detectado ${process.versions.node}).\n`);
  process.exit(1);
}

const version = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

const HELP = `Kryptera Advisor ${version} — agente de pre-vuelo para MCP (100% offline, cero dependencias)

Uso:
  npx -y @krypteragp/advisor --wrap <comando> [args...]    Envuelve un servidor MCP (stdio)
  npx -y @krypteragp/advisor --http [--port 4040]          Servidor local en 127.0.0.1 (POST /inspect, GET /health)

Entorno:
  WORKSPACE_ROOT        Raíz(es) autorizadas (separadas por '${process.platform === 'win32' ? ';' : ':'}'). Por defecto: directorio actual
  KRYPTERA_LICENSE      Licencia (o archivo ./Kryptera.lic). Sin licencia = Modo Sombra gratuito
  REDIS_URL             Estado compartido para enjambres (opcional)
  KRYPTERA_AGENT_ID     Identificador del agente (por defecto: único por proceso)
  KRYPTERA_PATH_TOOLS   Regex: solo estas herramientas se validan por ruta de disco
  KRYPTERA_QUIET=1      Silencia los mensajes informativos
  KRYPTERA_PORT / KRYPTERA_HOST / KRYPTERA_ALLOWED_HOSTS   Ajustes de --http

Más info: ${SITE}
`;

const argv = process.argv.slice(2);
const wrapAt = argv.indexOf('--wrap');
const own = wrapAt >= 0 ? argv.slice(0, wrapAt) : argv; // opciones propias: todo lo que sigue a --wrap es del hijo
const opt = (name) => { const i = own.indexOf(name); return i >= 0 ? own[i + 1] : undefined; };

if (own.includes('--help') || own.includes('-h')) { process.stdout.write(HELP); process.exit(0); }
if (own.includes('--version') || own.includes('-v')) { process.stdout.write(`${version}\n`); process.exit(0); }

const wantHttp = own.includes('--http');
if (wrapAt < 0 && !wantHttp) { process.stderr.write(HELP); process.exit(2); }
if (wrapAt >= 0 && wantHttp) { process.stderr.write('Usa --wrap o --http, no ambos.\n'); process.exit(2); }

let rest = [];
if (wrapAt >= 0) {
  rest = argv.slice(wrapAt + 1);
  if (rest[0] === '--') rest = rest.slice(1);
  if (!rest.length) { process.stderr.write('Falta el comando a envolver.\n  Ej.: kryptera-advisor --wrap npx -y @modelcontextprotocol/server-filesystem .\n'); process.exit(2); }
}

const { advisor, store, license, log, roots } = bootstrap();
const lic = license.get();
log.info(
  lic.shadowMode
    ? `MODO SOMBRA (observa y reporta; no bloquea)${lic.reason !== 'no-license' ? ` · licencia no válida: ${lic.reason}` : ''} · ${SITE}`
    : `MODO ACTIVO · plan ${lic.plan}`,
);
log.info(`workspace: ${roots.join(', ')} · estado: ${store.kind}`);

const shutdown = (code) => { log.info(advisor.summary()); store.close(); process.exit(code); };

if (wantHttp) {
  const port = Number(opt('--port') ?? process.env.KRYPTERA_PORT ?? 4040);
  const host = opt('--host') ?? process.env.KRYPTERA_HOST ?? '127.0.0.1';
  if (!Number.isInteger(port) || port < 0 || port > 65535) { process.stderr.write('Puerto inválido.\n'); process.exit(2); }
  const allowedHosts = (process.env.KRYPTERA_ALLOWED_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const server = await startServer({ advisor, license, store, host, port, version, allowedHosts }).catch((e) => {
    process.stderr.write(`No se pudo abrir ${host}:${port}: ${e.message}\n`);
    process.exit(1);
  });
  log.info(`escuchando en http://${host}:${server.address().port}  (POST /inspect · GET /health)`);
  const stop = () => { server.close(() => shutdown(0)); server.closeIdleConnections?.(); setTimeout(() => shutdown(0), 2000).unref(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
} else {
  const agentId = process.env.KRYPTERA_AGENT_ID || `proxy-${process.pid}-${randomBytes(3).toString('hex')}`;
  const code = await runProxy({ cmd: rest[0], args: rest.slice(1), advisor, agentId, log });
  shutdown(code);
}

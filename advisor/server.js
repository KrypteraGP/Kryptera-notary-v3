// server.js — Servidor HTTP local (Keep-Alive) para integraciones directas desde Python, Go, Rust o cURL.
//   POST /inspect  {tool, arguments, agent_id?}  → veredicto
//   GET  /health                                 → estado
// Solo loopback por defecto. Rechaza Host ajeno (DNS rebinding) y cualquier petición con Origin (CSRF desde navegador).
import http from 'node:http';

const MAX_BODY = 64 * 1024; // 64 KB

export function startServer({ advisor, license, store, host = '127.0.0.1', port = 4040, version = '0.0.0', allowedHosts = [] }) {
  const okHosts = new Set(['127.0.0.1', 'localhost', '[::1]', ...allowedHosts]);

  const send = (res, code, obj, extra = {}) => {
    const b = JSON.stringify(obj);
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(b),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    });
    res.end(b);
  };

  const readBody = (req) => new Promise((resolve) => {
    const chunks = [];
    let n = 0;
    let over = false;
    req.on('data', (c) => {
      if (over) return;
      n += c.length;
      if (n > MAX_BODY) { over = true; chunks.length = 0; resolve(null); return; }
      chunks.push(c);
    });
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks).toString('utf8')); });
    req.on('error', () => resolve(null));
  });

  const server = http.createServer(async (req, res) => {
    try {
      const h = (req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
      if (!okHosts.has(h) || req.headers.origin) return send(res, 403, { error: 'forbidden' });

      const url = (req.url || '').split('?')[0];
      if (url === '/health') {
        if (req.method !== 'GET') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'GET' });
        return send(res, 200, { status: 'ok', version, mode: license.get().shadowMode ? 'shadow' : 'active', store: store.kind });
      }
      if (url !== '/inspect') return send(res, 404, { error: 'not_found' });
      if (req.method !== 'POST') return send(res, 405, { error: 'method_not_allowed' }, { Allow: 'POST' });

      if (Number(req.headers['content-length']) > MAX_BODY) {
        res.once('finish', () => req.destroy());
        return send(res, 413, { error: 'payload_too_large', max_bytes: MAX_BODY }, { Connection: 'close' });
      }
      const raw = await readBody(req);
      if (raw === null) {
        res.once('finish', () => req.destroy());
        return send(res, 413, { error: 'payload_too_large', max_bytes: MAX_BODY }, { Connection: 'close' });
      }

      let body;
      try { body = JSON.parse(raw); } catch { return send(res, 400, { error: 'invalid_json' }); }
      const tool = body?.tool;
      const args = body?.arguments ?? body?.args ?? {};
      const agentId = typeof body?.agent_id === 'string' ? body.agent_id.slice(0, 128) : 'http';
      if (typeof tool !== 'string' || !tool || tool.length > 256) return send(res, 400, { error: 'tool_required' });
      if (args === null || typeof args !== 'object' || Array.isArray(args)) return send(res, 400, { error: 'arguments_must_be_object' });

      const v = await advisor.inspect({ tool, args, agentId });
      return send(res, 200, {
        proceed: v.proceed,
        mode: license.get().shadowMode ? 'shadow' : 'active',
        bypassed: Boolean(v.bypassed),
        risks: (v.risks || []).map(({ code, severity, detail }) => ({ code, severity, detail })),
        what_breaks: v.what_breaks ?? '',
        how_to_improve: v.how_to_improve ?? '',
        message: v.message ?? '',
        arguments: v.arguments ?? args, // sin `confirm` si se consumió un bypass
      });
    } catch {
      return send(res, 500, { error: 'internal_error' });
    }
  });

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 10_000;

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => { server.off('error', reject); resolve(server); });
  });
}

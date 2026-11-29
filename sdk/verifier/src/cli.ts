#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { selfCheck, verifyChain, verifyCustoms, type Jwks } from './verify-customs.js';
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k: string): string | undefined => { const i = args.indexOf(k); return i !== -1 && args[i + 1] ? args[i + 1] : undefined; };
async function loadJwks(src: string): Promise<Jwks> {
  if (src.startsWith('http://') || src.startsWith('https://')) { const r = await fetch(src); if (!r.ok) throw new Error(`JWKS_HTTP_${r.status}`); return (await r.json()) as Jwks; }
  return JSON.parse(readFileSync(src, 'utf8')) as Jwks;
}
(async () => {
  try {
    if (cmd === 'selfcheck') { console.log(JSON.stringify({ ok: true, vectors_passed: selfCheck(args[1] ?? 'spec/vectors-v3.json') })); process.exit(0); }
    const jwksArg = opt('--jwks');
    if (!jwksArg) throw new Error('Uso: kryptera-verify <token|chain|selfcheck> <input> --jwks <url|file>');
    const jwks = await loadJwks(jwksArg);
    if (cmd === 'token') {
      const res = await verifyCustoms(args[1], jwks, { expectedSidHash: opt('--sid-hash'), expectedActionHash: opt('--action-hash'), maxAgeMs: opt('--max-age-ms') ? Number(opt('--max-age-ms')) : undefined, allowRetired: args.includes('--allow-retired') });
      console.log(JSON.stringify(res)); process.exit(res.ok ? 0 : 1);
    }
    if (cmd === 'chain') {
      if (!args[1]) throw new Error('Falta archivo JSON de tokens');
      const raw = JSON.parse(readFileSync(args[1], 'utf8'));
      const tokens = Array.isArray(raw) ? raw : Array.isArray(raw.tokens) ? raw.tokens : Object.values(raw).flat();
      const res = verifyChain(tokens, jwks); console.log(JSON.stringify(res)); process.exit(res.status === 'INVALIDA' ? 1 : 0);
    }
    throw new Error('Comando inválido. Usa: token | chain | selfcheck');
  } catch (e: any) { console.error(JSON.stringify({ ok: false, error: e?.message ?? String(e) })); process.exit(2); }
})();

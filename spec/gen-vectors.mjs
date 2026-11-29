import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'vectors-v3.json');
const ZERO = '0'.repeat(64);
const b64u = (b) => Buffer.from(b).toString('base64url');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const jcs = (o) => '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + JSON.stringify(o[k])).join(',') + '}';

const RX = { hex: /^[0-9a-f]{64}$/, seq: /^[1-9][0-9]{0,15}$/, ts: /^[1-9][0-9]{12,14}$/, m: /^[A-Za-z0-9_-]+$/, kid: /^[A-Za-z0-9_-]{43}$/ };
const ENV_KEYS = ['kid', 'link', 'm', 'prev', 'seq', 'sid_h', 'ts', 'v'].join();

const linkOf = (e) => sha(['v3', e.sid_h, e.seq, e.prev, e.ts, e.m].join('|'));
const signingString = (e) => ['kryptera-notary-v3', e.sid_h, e.seq, e.prev, e.link, e.ts, e.m, e.kid].join('|');

const shapeOk = (e) =>
  e !== null && typeof e === 'object' && !Array.isArray(e) &&
  Object.keys(e).sort().join() === ENV_KEYS &&
  e.v === 3 && Number.isSafeInteger(e.seq) && Number.isSafeInteger(e.ts) &&
  typeof e.sid_h === 'string' && RX.hex.test(e.sid_h) &&
  typeof e.prev === 'string' && RX.hex.test(e.prev) &&
  typeof e.link === 'string' && RX.hex.test(e.link) &&
  RX.seq.test(String(e.seq)) && RX.ts.test(String(e.ts)) &&
  typeof e.m === 'string' && RX.m.test(e.m) &&
  typeof e.kid === 'string' && RX.kid.test(e.kid);

const verifyToken = (tok, jwks) => {
  const p = typeof tok === 'string' ? tok.split('.') : [];
  if (p.length !== 2) return { err: 'ERR_MALFORMED' };
  let raw, e;
  try {
    raw = Buffer.from(p[0], 'base64url').toString('utf8');
    e = JSON.parse(raw);
  } catch {
    return { err: 'ERR_MALFORMED' };
  }
  if (!shapeOk(e) || jcs(e) !== raw) return { err: 'ERR_MALFORMED' };
  if (linkOf(e) !== e.link) return { err: 'ERR_CHAIN_BROKEN', e };
  const k = jwks.keys.find((x) => x.kid === e.kid);
  if (!k) return { err: 'ERR_INVALID_SIG', e };
  const pub = createPublicKey({ key: { kty: k.kty, crv: k.crv, x: k.x }, format: 'jwk' });
  const ok = verify(null, Buffer.from(signingString(e)), pub, Buffer.from(p[1], 'base64url'));
  return ok ? { e } : { err: 'ERR_INVALID_SIG', e };
};

const verifyChain = (tokens, jwks) => {
  const bad = (error, seq) => ({ status: 'INVALIDA', error, seq, gaps: [], warnings: [] });
  if (!Array.isArray(tokens) || tokens.length === 0) return bad('ERR_MALFORMED', null);
  const items = [];
  for (const t of tokens) {
    const r = verifyToken(t, jwks);
    if (r.err) return bad(r.err, r.e ? r.e.seq : null);
    items.push(r.e);
  }
  items.sort((a, b) => a.seq - b.seq);
  const gaps = [];
  const warnings = [];
  let last = null;
  for (const e of items) {
    if (last && e.sid_h !== last.sid_h) return bad('ERR_CHAIN_BROKEN', e.seq);
    if (last && e.seq === last.seq) {
      if (e.link === last.link) continue;
      return bad('ERR_CHAIN_BROKEN', e.seq);
    }
    const expected = last ? last.seq + 1 : 1;
    if (e.seq === expected) {
      if (e.prev !== (last ? last.link : ZERO)) return bad('ERR_CHAIN_BROKEN', e.seq);
    } else {
      gaps.push([expected, e.seq - 1]);
    }
    if (last && e.ts < last.ts && !warnings.includes('CLOCK_SKEW_WARN')) warnings.push('CLOCK_SKEW_WARN');
    last = e;
  }
  return { status: gaps.length ? 'INTEGRA_CON_HUECOS' : 'INTEGRA', gaps, warnings };
};

const mkKey = (label) => {
  const seed = createHash('sha256').update(label).digest();
  const der = Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]);
  const priv = createPrivateKey({ key: der, format: 'der', type: 'pkcs8' });
  const j = createPublicKey(priv).export({ format: 'jwk' });
  const kid = b64u(createHash('sha256').update(`{"crv":"${j.crv}","kty":"${j.kty}","x":"${j.x}"}`).digest());
  return { priv, kid, jwk: { kty: j.kty, crv: j.crv, x: j.x, kid, alg: 'EdDSA', use: 'sig', kryptera_status: 'active' } };
};

const key = mkKey('kryptera-test-vector-key-1 NOT FOR PRODUCTION');
const other = mkKey('kryptera-test-vector-key-2 NOT FOR PRODUCTION');
const jwks = { keys: [key.jwk] };

const SID = 'vector-session-0001';
const SID_H = sha(SID);
const T0 = 1790000000000;
const at = (n) => T0 + n * 1000;

const mOf = (n, ts) => ({
  action_hash: sha('action-' + n),
  aud: 'https://tools.example.com/mcp',
  autonomy_index: 20 + n,
  decision: 'allow',
  engine_sha256: sha('engine-v1'),
  exp: Math.floor(ts / 1000) + 300,
  iat: Math.floor(ts / 1000),
  iss: 'https://api.krypteragp.com',
  parent_receipt_hash: null,
  policy_hash: sha('policy-v1'),
  trust_score: 90 - n,
});

const mkLink = (seq, prev, ts, claimKid = key.kid, sigKey = key.priv) => {
  const e = { v: 3, sid_h: SID_H, seq, prev, ts, m: b64u(jcs(mOf(seq, ts))), kid: claimKid };
  e.link = linkOf(e);
  return { e, sig: sign(null, Buffer.from(signingString(e)), sigKey) };
};
const token = ({ e, sig }) => b64u(jcs(e)) + '.' + b64u(sig);

const L = [];
let prev = ZERO;
for (let n = 1; n <= 4; n++) {
  const x = mkLink(n, prev, at(n));
  L.push(x);
  prev = x.e.link;
}

const altered = { ...L[1].e, m: b64u(jcs({ ...mOf(2, at(2)), decision: 'block' })) };
const forged = mkLink(2, L[0].e.link, at(2), key.kid, other.priv);
const skewed = mkLink(3, L[1].e.link, T0 + 500);

const doc = {
  spec: 'kryptera-notary-v3',
  warning: 'Llave de prueba publica. NUNCA aceptar en produccion.',
  jwks,
  primitives: {
    sid: SID,
    sid_h: SID_H,
    genesis_prev: ZERO,
    m_jcs: jcs(mOf(1, at(1))),
    link_input: ['v3', SID_H, 1, ZERO, at(1), L[0].e.m].join('|'),
    signing_string: signingString(L[0].e),
    sig_b64u: b64u(L[0].sig),
    token: token(L[0]),
  },
  vectors: [
    { id: 'V1', description: 'Tres eslabones validos', tokens: [token(L[0]), token(L[1]), token(L[2])],
      expect: { status: 'INTEGRA', gaps: [], warnings: [] } },
    { id: 'V2', description: 'Payload m alterado sin recalcular link', tokens: [token(L[0]), token({ e: altered, sig: L[1].sig }), token(L[2])],
      expect: { status: 'INVALIDA', error: 'ERR_CHAIN_BROKEN', seq: 2, gaps: [], warnings: [] } },
    { id: 'V3', description: 'Firma de otra llave con kid legitimo', tokens: [token(L[0]), token(forged), token(L[2])],
      expect: { status: 'INVALIDA', error: 'ERR_INVALID_SIG', seq: 2, gaps: [], warnings: [] } },
    { id: 'V4', description: 'Falta el eslabon 3 (respuesta perdida)', tokens: [token(L[0]), token(L[1]), token(L[3])],
      expect: { status: 'INTEGRA_CON_HUECOS', gaps: [[3, 3]], warnings: [] } },
    { id: 'V5', description: 'ts decreciente: solo advertencia', tokens: [token(L[0]), token(L[1]), token(skewed)],
      expect: { status: 'INTEGRA', gaps: [], warnings: ['CLOCK_SKEW_WARN'] } },
  ],
};

for (const v of doc.vectors) {
  const got = verifyChain(v.tokens, doc.jwks);
  if (jcs(got) !== jcs(v.expect)) {
    console.error('FALLA', v.id, 'obtenido:', jcs(got), 'esperado:', jcs(v.expect));
    process.exit(1);
  }
  console.log('OK', v.id, v.description);
}

const text = JSON.stringify(doc, null, 2) + '\n';
if (process.argv.includes('--check')) {
  if (readFileSync(OUT, 'utf8') !== text) {
    console.error('vectors-v3.json difiere de la regeneracion (no determinista o editado)');
    process.exit(1);
  }
  console.log('CHECK OK: archivo identico a la regeneracion');
} else {
  writeFileSync(OUT, text);
  console.log('escrito', OUT);
}

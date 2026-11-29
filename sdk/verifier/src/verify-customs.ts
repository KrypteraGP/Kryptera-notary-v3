import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const SPEC = 'kryptera-notary-v3';
export const ZERO = '0'.repeat(64);

export interface Envelope { v: 3; sid_h: string; seq: number; prev: string; link: string; ts: number; m: string; kid: string; }
export interface Jwk { kty: string; crv: string; x: string; kid: string; kryptera_status?: string; }
export interface Jwks { keys: Jwk[]; }
export interface ChainResult { status: 'INTEGRA' | 'INTEGRA_CON_HUECOS' | 'INVALIDA'; error?: string; seq?: number | null; gaps: number[][]; warnings: string[]; }
export type TokenResult = { e: Envelope; keyStatus?: string } | { err: string; e?: Envelope };
export interface CustomsOptions { expectedSidHash?: string; expectedActionHash?: string; maxAgeMs?: number; allowRetired?: boolean; nowMs?: number; }
export type CustomsResult = { ok: true; envelope: Envelope; metadata: Record<string, unknown>; keyStatus: string } | { ok: false; error: string; envelope?: Envelope };

const RX = { hex: /^[0-9a-f]{64}$/, seq: /^[1-9][0-9]{0,15}$/, ts: /^[1-9][0-9]{12,14}$/, m: /^[A-Za-z0-9_-]+$/, kid: /^[A-Za-z0-9_-]{43}$/ };
const ENV_KEYS = ['kid', 'link', 'm', 'prev', 'seq', 'sid_h', 'ts', 'v'].join();

export const sha256hex = (s: string): string => createHash('sha256').update(s).digest('hex');
export const sidHash = (sid: string): string => sha256hex(sid);
export const jcs = (v: unknown): string => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(jcs).join(',') + ']';
  const o = v as Record<string, unknown>;
  return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + jcs(o[k])).join(',') + '}';
};
export const linkOf = (e: Pick<Envelope, 'sid_h' | 'seq' | 'prev' | 'ts' | 'm'>): string => sha256hex(['v3', e.sid_h, e.seq, e.prev, e.ts, e.m].join('|'));
export const signingString = (e: Omit<Envelope, 'v'>): string => [SPEC, e.sid_h, e.seq, e.prev, e.link, e.ts, e.m, e.kid].join('|');

const shapeOk = (e: unknown): e is Envelope => {
  if (e === null || typeof e !== 'object' || Array.isArray(e)) return false;
  const x = e as Record<string, unknown>;
  return Object.keys(x).sort().join() === ENV_KEYS && x.v === 3 && Number.isSafeInteger(x.seq) && Number.isSafeInteger(x.ts) &&
    typeof x.sid_h === 'string' && RX.hex.test(x.sid_h) && typeof x.prev === 'string' && RX.hex.test(x.prev) &&
    typeof x.link === 'string' && RX.hex.test(x.link) && RX.seq.test(String(x.seq)) && RX.ts.test(String(x.ts)) &&
    typeof x.m === 'string' && RX.m.test(x.m) && typeof x.kid === 'string' && RX.kid.test(x.kid);
};

export const verifyToken = (tok: unknown, jwks: Jwks): TokenResult => {
  const p = typeof tok === 'string' ? tok.split('.') : [];
  if (p.length !== 2) return { err: 'ERR_MALFORMED' };
  let raw: string; let e: unknown;
  try { raw = Buffer.from(p[0], 'base64url').toString('utf8'); e = JSON.parse(raw); } catch { return { err: 'ERR_MALFORMED' }; }
  if (!shapeOk(e) || jcs(e) !== raw) return { err: 'ERR_MALFORMED' };
  if (linkOf(e) !== e.link) return { err: 'ERR_CHAIN_BROKEN', e };
  const k = jwks.keys.find((x) => x.kid === e.kid);
  if (!k) return { err: 'ERR_INVALID_SIG', e };
  try {
    const pub = createPublicKey({ key: { kty: k.kty, crv: k.crv, x: k.x }, format: 'jwk' });
    const ok = verify(null, Buffer.from(signingString(e)), pub, Buffer.from(p[1], 'base64url'));
    return ok ? { e, keyStatus: k.kryptera_status ?? 'active' } : { err: 'ERR_INVALID_SIG', e };
  } catch { return { err: 'ERR_INVALID_SIG', e }; }
};

export const verifyCustoms = async (tok: unknown, jwks: Jwks, opts: CustomsOptions = {}): Promise<CustomsResult> => {
  const res = verifyToken(tok, jwks);
  if ('err' in res) return { ok: false, error: res.err, envelope: res.e };
  const status = res.keyStatus ?? 'active';
  if (status === 'retired' && !opts.allowRetired) return { ok: false, error: 'ERR_KEY_RETIRED', envelope: res.e };
  if (opts.expectedSidHash && res.e.sid_h !== opts.expectedSidHash) return { ok: false, error: 'ERR_SID_MISMATCH', envelope: res.e };
  if (opts.maxAgeMs !== undefined && (opts.nowMs ?? Date.now()) - res.e.ts > opts.maxAgeMs) return { ok: false, error: 'ERR_EXPIRED', envelope: res.e };
  let metadata: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(Buffer.from(res.e.m, 'base64url').toString('utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) metadata = parsed as Record<string, unknown>;
  } catch { return { ok: false, error: 'ERR_MALFORMED', envelope: res.e }; }
  if (opts.expectedActionHash && metadata.action_hash !== opts.expectedActionHash) return { ok: false, error: 'ERR_ACTION_MISMATCH', envelope: res.e };
  return { ok: true, envelope: res.e, metadata, keyStatus: status };
};

export const verifyChain = (tokens: unknown, jwks: Jwks): ChainResult => {
  const bad = (error: string, seq: number | null): ChainResult => ({ status: 'INVALIDA', error, seq, gaps: [], warnings: [] });
  if (!Array.isArray(tokens) || tokens.length === 0) return bad('ERR_MALFORMED', null);
  const items: Envelope[] = [];
  for (const t of tokens) { const r = verifyToken(t, jwks); if ('err' in r) return bad(r.err, r.e ? r.e.seq : null); items.push(r.e); }
  items.sort((a, b) => a.seq - b.seq);
  const gaps: number[][] = []; const warnings: string[] = []; let last: Envelope | null = null;
  for (const e of items) {
    if (last && e.sid_h !== last.sid_h) return bad('ERR_CHAIN_BROKEN', e.seq);
    if (last && e.seq === last.seq) { if (e.link === last.link) continue; return bad('ERR_CHAIN_BROKEN', e.seq); }
    const expected = last ? last.seq + 1 : 1;
    if (e.seq === expected) { if (e.prev !== (last ? last.link : ZERO)) return bad('ERR_CHAIN_BROKEN', e.seq); }
    else { gaps.push([expected, e.seq - 1]); }
    if (last && e.ts < last.ts && !warnings.includes('CLOCK_SKEW_WARN')) warnings.push('CLOCK_SKEW_WARN');
    last = e;
  }
  return { status: gaps.length ? 'INTEGRA_CON_HUECOS' : 'INTEGRA', gaps, warnings };
};

export const selfCheck = (vectorsPath: string): number => {
  const doc = JSON.parse(readFileSync(vectorsPath, 'utf8'));
  const fail = (what: string): never => { throw new Error('SELFCHECK_FAIL ' + what); };
  if (doc.spec !== SPEC) fail('spec');
  const pr = doc.primitives;
  if (sidHash(pr.sid) !== pr.sid_h) fail('sid_h');
  if (pr.genesis_prev !== ZERO) fail('genesis');
  const first = verifyToken(pr.token, doc.jwks);
  if ('err' in first) return fail('primitives.token ' + first.err);
  const e = first.e;
  if (e.sid_h !== pr.sid_h || e.seq !== 1 || e.prev !== ZERO) fail('primitives.envelope');
  if (Buffer.from(e.m, 'base64url').toString('utf8') !== pr.m_jcs) fail('primitives.m_jcs');
  if (['v3', e.sid_h, e.seq, e.prev, e.ts, e.m].join('|') !== pr.link_input) fail('primitives.link_input');
  if (signingString(e) !== pr.signing_string) fail('primitives.signing_string');
  if (pr.token.split('.')[1] !== pr.sig_b64u) fail('primitives.sig');
  for (const v of doc.vectors) { if (jcs(verifyChain(v.tokens, doc.jwks)) !== jcs(v.expect)) fail(v.id); }
  return doc.vectors.length;
};

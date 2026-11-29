"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.selfCheck = exports.verifyChain = exports.verifyCustoms = exports.verifyToken = exports.signingString = exports.linkOf = exports.jcs = exports.sidHash = exports.sha256hex = exports.ZERO = exports.SPEC = void 0;
const node_crypto_1 = require("node:crypto");
const node_fs_1 = require("node:fs");
exports.SPEC = 'kryptera-notary-v3';
exports.ZERO = '0'.repeat(64);
const RX = { hex: /^[0-9a-f]{64}$/, seq: /^[1-9][0-9]{0,15}$/, ts: /^[1-9][0-9]{12,14}$/, m: /^[A-Za-z0-9_-]+$/, kid: /^[A-Za-z0-9_-]{43}$/ };
const ENV_KEYS = ['kid', 'link', 'm', 'prev', 'seq', 'sid_h', 'ts', 'v'].join();
const sha256hex = (s) => (0, node_crypto_1.createHash)('sha256').update(s).digest('hex');
exports.sha256hex = sha256hex;
const sidHash = (sid) => (0, exports.sha256hex)(sid);
exports.sidHash = sidHash;
const jcs = (v) => {
    if (v === null || typeof v !== 'object')
        return JSON.stringify(v);
    if (Array.isArray(v))
        return '[' + v.map(exports.jcs).join(',') + ']';
    const o = v;
    return '{' + Object.keys(o).sort().map((k) => JSON.stringify(k) + ':' + (0, exports.jcs)(o[k])).join(',') + '}';
};
exports.jcs = jcs;
const linkOf = (e) => (0, exports.sha256hex)(['v3', e.sid_h, e.seq, e.prev, e.ts, e.m].join('|'));
exports.linkOf = linkOf;
const signingString = (e) => [exports.SPEC, e.sid_h, e.seq, e.prev, e.link, e.ts, e.m, e.kid].join('|');
exports.signingString = signingString;
const shapeOk = (e) => {
    if (e === null || typeof e !== 'object' || Array.isArray(e))
        return false;
    const x = e;
    return Object.keys(x).sort().join() === ENV_KEYS && x.v === 3 && Number.isSafeInteger(x.seq) && Number.isSafeInteger(x.ts) &&
        typeof x.sid_h === 'string' && RX.hex.test(x.sid_h) && typeof x.prev === 'string' && RX.hex.test(x.prev) &&
        typeof x.link === 'string' && RX.hex.test(x.link) && RX.seq.test(String(x.seq)) && RX.ts.test(String(x.ts)) &&
        typeof x.m === 'string' && RX.m.test(x.m) && typeof x.kid === 'string' && RX.kid.test(x.kid);
};
const verifyToken = (tok, jwks) => {
    const p = typeof tok === 'string' ? tok.split('.') : [];
    if (p.length !== 2)
        return { err: 'ERR_MALFORMED' };
    let raw;
    let e;
    try {
        raw = Buffer.from(p[0], 'base64url').toString('utf8');
        e = JSON.parse(raw);
    }
    catch {
        return { err: 'ERR_MALFORMED' };
    }
    if (!shapeOk(e) || (0, exports.jcs)(e) !== raw)
        return { err: 'ERR_MALFORMED' };
    if ((0, exports.linkOf)(e) !== e.link)
        return { err: 'ERR_CHAIN_BROKEN', e };
    const k = jwks.keys.find((x) => x.kid === e.kid);
    if (!k)
        return { err: 'ERR_INVALID_SIG', e };
    try {
        const pub = (0, node_crypto_1.createPublicKey)({ key: { kty: k.kty, crv: k.crv, x: k.x }, format: 'jwk' });
        const ok = (0, node_crypto_1.verify)(null, Buffer.from((0, exports.signingString)(e)), pub, Buffer.from(p[1], 'base64url'));
        return ok ? { e, keyStatus: k.kryptera_status ?? 'active' } : { err: 'ERR_INVALID_SIG', e };
    }
    catch {
        return { err: 'ERR_INVALID_SIG', e };
    }
};
exports.verifyToken = verifyToken;
const verifyCustoms = async (tok, jwks, opts = {}) => {
    const res = (0, exports.verifyToken)(tok, jwks);
    if ('err' in res)
        return { ok: false, error: res.err, envelope: res.e };
    const status = res.keyStatus ?? 'active';
    if (status === 'retired' && !opts.allowRetired)
        return { ok: false, error: 'ERR_KEY_RETIRED', envelope: res.e };
    if (opts.expectedSidHash && res.e.sid_h !== opts.expectedSidHash)
        return { ok: false, error: 'ERR_SID_MISMATCH', envelope: res.e };
    if (opts.maxAgeMs !== undefined && (opts.nowMs ?? Date.now()) - res.e.ts > opts.maxAgeMs)
        return { ok: false, error: 'ERR_EXPIRED', envelope: res.e };
    let metadata = {};
    try {
        const parsed = JSON.parse(Buffer.from(res.e.m, 'base64url').toString('utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
            metadata = parsed;
    }
    catch {
        return { ok: false, error: 'ERR_MALFORMED', envelope: res.e };
    }
    if (opts.expectedActionHash && metadata.action_hash !== opts.expectedActionHash)
        return { ok: false, error: 'ERR_ACTION_MISMATCH', envelope: res.e };
    return { ok: true, envelope: res.e, metadata, keyStatus: status };
};
exports.verifyCustoms = verifyCustoms;
const verifyChain = (tokens, jwks) => {
    const bad = (error, seq) => ({ status: 'INVALIDA', error, seq, gaps: [], warnings: [] });
    if (!Array.isArray(tokens) || tokens.length === 0)
        return bad('ERR_MALFORMED', null);
    const items = [];
    for (const t of tokens) {
        const r = (0, exports.verifyToken)(t, jwks);
        if ('err' in r)
            return bad(r.err, r.e ? r.e.seq : null);
        items.push(r.e);
    }
    items.sort((a, b) => a.seq - b.seq);
    const gaps = [];
    const warnings = [];
    let last = null;
    for (const e of items) {
        if (last && e.sid_h !== last.sid_h)
            return bad('ERR_CHAIN_BROKEN', e.seq);
        if (last && e.seq === last.seq) {
            if (e.link === last.link)
                continue;
            return bad('ERR_CHAIN_BROKEN', e.seq);
        }
        const expected = last ? last.seq + 1 : 1;
        if (e.seq === expected) {
            if (e.prev !== (last ? last.link : exports.ZERO))
                return bad('ERR_CHAIN_BROKEN', e.seq);
        }
        else {
            gaps.push([expected, e.seq - 1]);
        }
        if (last && e.ts < last.ts && !warnings.includes('CLOCK_SKEW_WARN'))
            warnings.push('CLOCK_SKEW_WARN');
        last = e;
    }
    return { status: gaps.length ? 'INTEGRA_CON_HUECOS' : 'INTEGRA', gaps, warnings };
};
exports.verifyChain = verifyChain;
const selfCheck = (vectorsPath) => {
    const doc = JSON.parse((0, node_fs_1.readFileSync)(vectorsPath, 'utf8'));
    const fail = (what) => { throw new Error('SELFCHECK_FAIL ' + what); };
    if (doc.spec !== exports.SPEC)
        fail('spec');
    const pr = doc.primitives;
    if ((0, exports.sidHash)(pr.sid) !== pr.sid_h)
        fail('sid_h');
    if (pr.genesis_prev !== exports.ZERO)
        fail('genesis');
    const first = (0, exports.verifyToken)(pr.token, doc.jwks);
    if ('err' in first)
        return fail('primitives.token ' + first.err);
    const e = first.e;
    if (e.sid_h !== pr.sid_h || e.seq !== 1 || e.prev !== exports.ZERO)
        fail('primitives.envelope');
    if (Buffer.from(e.m, 'base64url').toString('utf8') !== pr.m_jcs)
        fail('primitives.m_jcs');
    if (['v3', e.sid_h, e.seq, e.prev, e.ts, e.m].join('|') !== pr.link_input)
        fail('primitives.link_input');
    if ((0, exports.signingString)(e) !== pr.signing_string)
        fail('primitives.signing_string');
    if (pr.token.split('.')[1] !== pr.sig_b64u)
        fail('primitives.sig');
    for (const v of doc.vectors) {
        if ((0, exports.jcs)((0, exports.verifyChain)(v.tokens, doc.jwks)) !== (0, exports.jcs)(v.expect))
            fail(v.id);
    }
    return doc.vectors.length;
};
exports.selfCheck = selfCheck;

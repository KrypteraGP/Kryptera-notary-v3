"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.withFetchCustoms = withFetchCustoms;
const verify_customs_js_1 = require("../verify-customs.js");
function withFetchCustoms(jwks, opts, handler) {
    const hdr = opts.headerName ?? 'x-kryptera-notary';
    const mode = opts.mode ?? 'enforce';
    return async (req) => {
        const res = await (0, verify_customs_js_1.verifyCustoms)(req.headers.get(hdr), typeof jwks === 'function' ? await jwks() : jwks, opts);
        if (!res.ok && mode === 'enforce') {
            const status = res.error === 'ERR_EXPIRED' || res.error === 'ERR_INVALID_SIG' || res.error === 'ERR_MALFORMED' ? 401 : 403;
            return new Response(JSON.stringify({ ok: false, error: res.error }), { status, headers: { 'content-type': 'application/json' } });
        }
        return handler(req, res);
    };
}

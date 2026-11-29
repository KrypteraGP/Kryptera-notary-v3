"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.withMcpCustoms = withMcpCustoms;
const verify_customs_js_1 = require("../verify-customs.js");
function withMcpCustoms(jwks, opts, handler) {
    return async (req) => {
        const meta = req.params?._meta ?? {};
        const token = meta['x-kryptera-notary'] ?? meta['kryptera_notary'] ?? req.params?.arguments?._kryptera_notary;
        const res = await (0, verify_customs_js_1.verifyCustoms)(token, typeof jwks === 'function' ? await jwks() : jwks, opts);
        if (!res.ok) {
            const err = new Error(`KRYPTERA_CUSTOMS_DENIED:${res.error}`);
            err.code = res.error;
            throw err;
        }
        return handler(req, res);
    };
}

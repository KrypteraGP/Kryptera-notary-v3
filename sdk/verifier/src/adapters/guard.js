"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.guardAction = guardAction;
const verify_customs_js_1 = require("../verify-customs.js");
function guardAction(jwks, opts, fn) {
    const mode = opts.mode ?? 'enforce';
    return async (token, ...args) => {
        const res = await (0, verify_customs_js_1.verifyCustoms)(token, typeof jwks === 'function' ? await jwks() : jwks, opts);
        opts.onAudit?.(res);
        if (!res.ok && mode === 'enforce') {
            const err = new Error(`KRYPTERA_GUARD_BLOCKED:${res.error}`);
            err.code = res.error;
            throw err;
        }
        return fn(...args);
    };
}

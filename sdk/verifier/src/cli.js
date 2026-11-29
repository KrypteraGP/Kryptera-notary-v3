#!/usr/bin/env node
"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const node_fs_1 = require("node:fs");
const verify_customs_js_1 = require("./verify-customs.js");
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k) => { const i = args.indexOf(k); return i !== -1 && args[i + 1] ? args[i + 1] : undefined; };
async function loadJwks(src) {
    if (src.startsWith('http://') || src.startsWith('https://')) {
        const r = await fetch(src);
        if (!r.ok)
            throw new Error(`JWKS_HTTP_${r.status}`);
        return (await r.json());
    }
    return JSON.parse((0, node_fs_1.readFileSync)(src, 'utf8'));
}
(async () => {
    try {
        if (cmd === 'selfcheck') {
            console.log(JSON.stringify({ ok: true, vectors_passed: (0, verify_customs_js_1.selfCheck)(args[1] ?? 'spec/vectors-v3.json') }));
            process.exit(0);
        }
        const jwksArg = opt('--jwks');
        if (!jwksArg)
            throw new Error('Uso: kryptera-verify <token|chain|selfcheck> <input> --jwks <url|file>');
        const jwks = await loadJwks(jwksArg);
        if (cmd === 'token') {
            const res = await (0, verify_customs_js_1.verifyCustoms)(args[1], jwks, { expectedSidHash: opt('--sid-hash'), expectedActionHash: opt('--action-hash'), maxAgeMs: opt('--max-age-ms') ? Number(opt('--max-age-ms')) : undefined, allowRetired: args.includes('--allow-retired') });
            console.log(JSON.stringify(res));
            process.exit(res.ok ? 0 : 1);
        }
        if (cmd === 'chain') {
            if (!args[1])
                throw new Error('Falta archivo JSON de tokens');
            const raw = JSON.parse((0, node_fs_1.readFileSync)(args[1], 'utf8'));
            const tokens = Array.isArray(raw) ? raw : Array.isArray(raw.tokens) ? raw.tokens : Object.values(raw).flat();
            const res = (0, verify_customs_js_1.verifyChain)(tokens, jwks);
            console.log(JSON.stringify(res));
            process.exit(res.status === 'INVALIDA' ? 1 : 0);
        }
        throw new Error('Comando inválido. Usa: token | chain | selfcheck');
    }
    catch (e) {
        console.error(JSON.stringify({ ok: false, error: e?.message ?? String(e) }));
        process.exit(2);
    }
})();

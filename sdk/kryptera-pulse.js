// Kryptera Pulse SDK · 0 deps · Node 18+/Edge/Bun/Deno. Solo envía hashes SHA-256 y enteros.
const H = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const hex = async (s) => s ? [...await H(s)].map(x => x.toString(16).padStart(2, '0')).join('') : undefined;
async function sim(t) {
    const v = new Array(64).fill(0);
    for (const w of t.toLowerCase().split(/\s+/).filter(Boolean)) {
        const h = await H(w);
        for (let i = 0; i < 64; i++)
            v[i] += ((h[i >> 3] >> (i & 7)) & 1) ? 1 : -1;
    }
    let hi = 0, lo = 0;
    for (let i = 0; i < 32; i++) {
        if (v[i] > 0)
            lo |= 1 << i;
        if (v[i + 32] > 0)
            hi |= 1 << i;
    }
    return [hi >>> 0, lo >>> 0];
}
export function KrypteraPulse(key, o = {}) {
    const url = o.url ?? 'https://krypteragp.com';
    let warned = false;
    return async (e) => {
        const ac = new AbortController(), t = setTimeout(() => ac.abort(), o.timeout ?? 250);
        try {
            const [ih, il] = e.intent ? await sim(e.intent) : [0, 0];
            const body = { sid: await hex(e.session), act: await hex(e.action), res: await hex(e.resource), ih, il,
                srv: await hex(e.mcp?.server), mt: await hex(e.mcp?.tools), peer: await hex(e.peer), ctx: await hex(e.ctx) };
            const r = await fetch(url + '/v1/pulse', { method: 'POST', signal: ac.signal, headers: { 'content-type': 'application/json', 'x-api-key': key }, body: JSON.stringify(body) });
            const j = await r.json();
            if (j.mode === 'SHADOW' && j.would_block && !warned) {
                warned = true;
                console.warn(`[Kryptera] SHADOW: este evento habría sido frenado. Activa modo ACTIVE: ${url}/#k=${key}`);
            }
            return j;
        }
        catch {
            return { ok: true, status: 'FAIL_OPEN', autonomy_index: 100, posture: 'AUTONOMOUS' };
        }
        finally {
            clearTimeout(t);
        }
    };
}

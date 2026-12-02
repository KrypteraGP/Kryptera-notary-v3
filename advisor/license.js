// license.js — Verificación offline de licencias Ed25519 con fallback a Modo Sombra.
//
// Formato del token : base64url(payload).base64url(firma)
// La firma Ed25519 se verifica sobre los BYTES CRUDOS del payload (ya decodificado de base64url).
// Payload JSON mínimo: { "plan": "addon" | "sovereign", "exp": <epoch en segundos>, "nbf"?: <epoch s> }
//
// Fuente del token (en orden): env KRYPTERA_LICENSE → ./Kryptera.lic → ./kryptera.lic → ./cryptera.lic
// Resultado cacheado en RAM 60 s. Sin licencia / inválida / expirada → shadowMode = true.
import { createPublicKey, verify } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Clave PÚBLICA Ed25519 del emisor de licencias (32 bytes crudos en base64url).
// Es pública por diseño; la clave privada vive únicamente en el backend de emisión de Kryptera.
// Mientras esté vacía, ninguna licencia validará y el Advisor funcionará en Modo Sombra.
export const KRYPTERA_PUBLIC_KEY = "BFFtc1Gnwg6Ajq_8kAOZ_N-0q-RbfZ7hbLq7QvT1fJo";

const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex'); // cabecera SPKI de Ed25519
const B64U = /^[A-Za-z0-9_-]+$/;
const PLANS = new Set(['addon', 'sovereign']);
const SKEW_S = 60;
const keyCache = new Map();

function importKey(b64u) {
  if (keyCache.has(b64u)) return keyCache.get(b64u);
  let key = null;
  try {
    const raw = Buffer.from(b64u, 'base64url');
    if (raw.length === 32) key = createPublicKey({ key: Buffer.concat([SPKI_PREFIX, raw]), format: 'der', type: 'spki' });
  } catch { /* clave inválida */ }
  keyCache.set(b64u, key);
  return key;
}

/** @returns {{valid:boolean, reason:string, plan?:string, exp?:number}} */
export function verifyLicense(token, publicKey = KRYPTERA_PUBLIC_KEY, nowMs = Date.now()) {
  const key = publicKey ? importKey(publicKey) : null;
  if (!key) return { valid: false, reason: 'key-not-provisioned' };
  if (typeof token !== 'string') return { valid: false, reason: 'malformed' };
  const parts = token.split('.');
  if (parts.length !== 2 || !parts.every((p) => p && B64U.test(p))) return { valid: false, reason: 'malformed' };

  const payload = Buffer.from(parts[0], 'base64url');
  const sig = Buffer.from(parts[1], 'base64url');
  let ok = false;
  try { ok = sig.length === 64 && verify(null, payload, key, sig); } catch { ok = false; }
  if (!ok) return { valid: false, reason: 'invalid-signature' };

  let c;
  try { c = JSON.parse(payload.toString('utf8')); } catch { return { valid: false, reason: 'malformed' }; }
  if (!c || typeof c !== 'object' || !PLANS.has(c.plan)) return { valid: false, reason: 'unknown-plan' };
  const t = Math.floor(nowMs / 1000);
  if (!Number.isFinite(c.exp) || t > c.exp + SKEW_S) return { valid: false, reason: 'expired' };
  if (c.nbf !== undefined && (!Number.isFinite(c.nbf) || t + SKEW_S < c.nbf)) return { valid: false, reason: 'not-yet-valid' };
  return { valid: true, reason: 'ok', plan: c.plan, exp: c.exp };
}

export function createLicenseProvider({
  publicKey = KRYPTERA_PUBLIC_KEY,
  env = process.env,
  cwd = process.cwd(),
  ttlMs = 60_000,
  now = Date.now,
} = {}) {
  let cached = null;
  let at = 0;

  const readToken = () => {
    const fromEnv = env.KRYPTERA_LICENSE?.trim();
    if (fromEnv) return fromEnv.split(/\s+/)[0];
    for (const f of ['Kryptera.lic', 'kryptera.lic', 'cryptera.lic']) {
      try {
        const t = fs.readFileSync(path.join(cwd, f), 'utf8').replace(/^\uFEFF/, '').trim();
        if (t) return t.split(/\s+/)[0];
      } catch { /* siguiente candidato */ }
    }
    return null;
  };

  const load = () => {
    const tok = readToken();
    if (!tok) return { shadowMode: true, reason: 'no-license' };
    const r = verifyLicense(tok, publicKey, now());
    return r.valid
      ? { shadowMode: false, reason: 'ok', plan: r.plan, exp: r.exp }
      : { shadowMode: true, reason: r.reason };
  };

  return {
    get() {
      const t = now();
      if (!cached || t - at >= ttlMs) { cached = load(); at = t; }
      return cached;
    },
    invalidate() { cached = null; },
  };
}

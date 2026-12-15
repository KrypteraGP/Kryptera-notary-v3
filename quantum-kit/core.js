// pqc-node-kit/core.js  -  X-Quantum-Proof compatible byte a byte con pqc-rust-kit.
//
// Formato (big-endian, Base64URL sin padding):
//   Version(1) | PlanID(1) | Ed25519(64) | PQ(L) | Timestamp_ns(u64) | Nonce(16)
//   PlanID 1 Start (L=32, SHA3-256)  | 2 Scale (L=2420, ML-DSA-44) | 3 Sovereign (L=3309, ML-DSA-65 + Ed25519)
//   M (66B) = "QPROOF\0\x01" | ver | plan | ts(8) | nonce(16) | SHA3-256(payload)
//
// SHA3-256 y Ed25519 salen de node:crypto (nativo, sin dependencias); ML-DSA de @noble/post-quantum.
// Las "claves privadas" son semillas de 32 B. Las claves expandidas viven solo durante cada operacion.
// Limpieza de RAM: .fill(0) es de MEJOR ESFUERZO en JS (el GC puede haber copiado el buffer);
// por eso se minimizan las copias y se limpian todos los buffers que controlamos.
import {
  createHash, createPrivateKey, createPublicKey, randomBytes,
  sign as edSignRaw, verify as edVerifyRaw,
} from 'node:crypto';
import { ml_dsa44, ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

export const HEADER = 'X-Quantum-Proof';
export const VERSION = 1;
export const PLAN = Object.freeze({ START: 1, SCALE: 2, SOVEREIGN: 3 });
export const PQ_LEN = Object.freeze({ 1: 32, 2: 2420, 3: 3309 });
export const packetLen = (plan) => 90 + PQ_LEN[plan];
export const MS = 1_000_000n; // nanosegundos por milisegundo

const LEVEL = { 2: { alg: ml_dsa44, pk: 1312 }, 3: { alg: ml_dsa65, pk: 1952 } };
const DOMAIN = Buffer.from([0x51, 0x50, 0x52, 0x4f, 0x4f, 0x46, 0x00, 0x01]); // "QPROOF\0\x01"
const MAX_HEADER_CHARS = 8192;
const PKCS8_ED = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_ED = Buffer.from('302a300506032b6570032100', 'hex');

export class ProofError extends Error {
  constructor(code) { super(code); this.name = 'ProofError'; this.code = code; }
}

// ------------------------------------------------------------------ utilidades
const T0 = BigInt(Math.round(performance.timeOrigin * 1000)) * 1000n;
const H0 = process.hrtime.bigint();
let lastNs = 0n;
/** Reloj en ns (epoch), estrictamente creciente dentro del proceso. */
export function nowNs() {
  let t = T0 + (process.hrtime.bigint() - H0);
  if (t <= lastNs) t = lastNs + 1n;
  lastNs = t;
  return t;
}
export const nowUnix = () => Math.floor(Date.now() / 1000);
export const randomSeed = () => randomBytes(32);
export const randomNonce = () => randomBytes(16);
/** Borrado fisico (mejor esfuerzo) de un Buffer/Uint8Array. */
export function wipe(buf) { buf.fill(0); return buf; }

const toBuf = (x) => (typeof x === 'string'
  ? Buffer.from(x, 'utf8')
  : Buffer.from(x.buffer, x.byteOffset, x.byteLength));
const sha3 = (...parts) => {
  const h = createHash('sha3-256');
  for (const p of parts) h.update(p);
  return h.digest();
};
const absDiff = (a, b) => (a > b ? a - b : b - a);

export const encodeHeader = (packet) => Buffer.from(packet).toString('base64url');
/** Decodificacion estricta (canonica): devuelve Buffer o null. */
export function decodeHeader(h) {
  if (typeof h !== 'string') return null;
  const s = h.trim();
  if (s.length > MAX_HEADER_CHARS || s.length % 4 === 1 || !/^[A-Za-z0-9_-]*$/.test(s)) return null;
  const b = Buffer.from(s, 'base64url');
  return b.toString('base64url') === s ? b : null;
}

// ---------------------------------------------------------------- Ed25519 (nativo)
function edKey(seed) {
  const der = Buffer.concat([PKCS8_ED, seed]);
  try { return createPrivateKey({ key: der, format: 'der', type: 'pkcs8' }); } finally { der.fill(0); }
}
const edPublic = (seed) => Buffer.from(
  createPublicKey(edKey(seed)).export({ format: 'der', type: 'spki' }).subarray(12));
const edSign = (seed, m) => edSignRaw(null, m, edKey(seed));
function edVerify(pk, m, sig) {
  try {
    if (pk.length !== 32 || sig.length !== 64) return false;
    const key = createPublicKey({ key: Buffer.concat([SPKI_ED, pk]), format: 'der', type: 'spki' });
    return edVerifyRaw(null, m, key, sig);
  } catch { return false; }
}

// -------------------------------------------------------------------- ML-DSA
let pqChecked = false;
function ensurePq() {
  if (pqChecked) return;
  for (const [lvl, { alg, pk }] of Object.entries(LEVEL)) {
    const m = Uint8Array.of(1, 2, 3);
    const k = alg.keygen(new Uint8Array(32).fill(7));
    let ok = false;
    try {
      const s = alg.sign(m, k.secretKey, { extraEntropy: false });
      ok = k.publicKey.length === pk && s.length === PQ_LEN[lvl] && alg.verify(s, m, k.publicKey) === true;
    } catch { /* ok = false */ }
    k.secretKey.fill(0);
    if (!ok) {
      throw new Error('@noble/post-quantum incompatible: se espera la API sign(msg, secretKey) / '
        + 'verify(sig, msg, publicKey) de la serie 0.5.x');
    }
  }
  pqChecked = true;
}
function pqPublic(level, seed) {
  ensurePq();
  const k = LEVEL[level].alg.keygen(seed);
  k.secretKey.fill(0);
  return Buffer.from(k.publicKey);
}
function pqSign(level, seed, m) {
  ensurePq();
  const { alg } = LEVEL[level];
  const k = alg.keygen(seed);
  try { return Buffer.from(alg.sign(m, k.secretKey, { extraEntropy: false })); } finally { k.secretKey.fill(0); }
}
function pqVerify(level, pk, m, sig) {
  ensurePq();
  try { return LEVEL[level].alg.verify(sig, m, pk) === true; } catch { return false; }
}

// ------------------------------------------------------------------- mensaje
function message(plan, ts, nonce, payload) {
  const m = Buffer.alloc(66);
  DOMAIN.copy(m, 0);
  m[8] = VERSION;
  m[9] = plan;
  m.writeBigUInt64BE(ts, 10);
  nonce.copy(m, 18);
  sha3(payload).copy(m, 34);
  return m;
}

// -------------------------------------------------------------------- Sealer
export class Sealer {
  #plan; #ed; #pq;
  constructor(plan, edSeed, pqSeed) {
    if (!Object.values(PLAN).includes(plan)) throw new TypeError('plan invalido');
    if (edSeed.length !== 32 || pqSeed.length !== 32) throw new TypeError('las semillas son de 32 bytes');
    this.#plan = plan;
    this.#ed = Buffer.from(edSeed);
    this.#pq = Buffer.from(pqSeed);
  }
  static generate(plan) {
    const a = randomBytes(32); const b = randomBytes(32);
    try { return new Sealer(plan, a, b); } finally { a.fill(0); b.fill(0); }
  }
  get plan() { return this.#plan; }
  publicKey() {
    const p = this.#plan;
    return {
      plan: p,
      ed: p === PLAN.SOVEREIGN ? edPublic(this.#ed) : Buffer.alloc(32),
      pq: p === PLAN.START ? Buffer.alloc(0) : pqPublic(p, this.#pq),
    };
  }
  sealAt(payload, tsNs, nonce) {
    const plan = this.#plan;
    const body = toBuf(payload);
    const m = message(plan, BigInt(tsNs), Buffer.from(nonce), body);
    const L = PQ_LEN[plan];
    const p = Buffer.alloc(packetLen(plan));
    p[0] = VERSION;
    p[1] = plan;
    if (plan === PLAN.SOVEREIGN) edSign(this.#ed, m).copy(p, 2);
    if (plan === PLAN.START) sha3(m).copy(p, 66);
    else pqSign(plan, this.#pq, m).copy(p, 66);
    p.writeBigUInt64BE(BigInt(tsNs), 66 + L);
    Buffer.from(nonce).copy(p, 74 + L);
    return p;
  }
  seal(payload) { return this.sealAt(payload, nowNs(), randomNonce()); }
  /** Valor listo para la cabecera HTTP X-Quantum-Proof. */
  sealHeader(payload) { return encodeHeader(this.seal(payload)); }
  wipe() { this.#ed.fill(0); this.#pq.fill(0); }
  isWiped() { return this.#ed.every((b) => b === 0) && this.#pq.every((b) => b === 0); }
}

// ----------------------------------------------------------------- verificacion
/**
 * Verificacion sin estado. Lanza ProofError(code) con code en
 * BadFormat | Expired | BadSignature | Replay.
 * Orden (drop silencioso): formato -> ventana -> Ed25519 (barata) -> ML-DSA (cara).
 */
export function openAt(packet, payload, pk, windowNs, now = nowNs()) {
  const p = toBuf(packet);
  if (p.length < 2 || p[0] !== VERSION) throw new ProofError('BadFormat');
  const plan = p[1];
  if (!Object.hasOwn(PQ_LEN, plan)) throw new ProofError('BadFormat');
  // El plan lo fija la clave publica esperada: evita ataques de downgrade.
  if (plan !== pk.plan || p.length !== packetLen(plan)) throw new ProofError('BadFormat');
  const L = PQ_LEN[plan];
  const ed = p.subarray(2, 66);
  const pq = p.subarray(66, 66 + L);
  const ts = p.readBigUInt64BE(66 + L);
  const nonce = p.subarray(74 + L, 90 + L);

  if (absDiff(BigInt(now), ts) > BigInt(windowNs)) throw new ProofError('Expired');
  if (plan !== PLAN.SOVEREIGN && !ed.every((b) => b === 0)) throw new ProofError('BadFormat');

  const m = message(plan, ts, nonce, toBuf(payload));
  if (plan === PLAN.START) {
    if (!pq.equals(sha3(m))) throw new ProofError('BadSignature');
  } else if (plan === PLAN.SCALE) {
    if (!pqVerify(2, pk.pq, m, pq)) throw new ProofError('BadSignature');
  } else {
    if (!edVerify(pk.ed, m, ed)) throw new ProofError('BadSignature');
    if (!pqVerify(3, pk.pq, m, pq)) throw new ProofError('BadSignature');
  }
  return { plan, tsNs: ts, nonce: Buffer.from(nonce) };
}

/** Cache acotada de nonces (fail-closed si se llena con trafico valido). */
export class ReplayGuard {
  #seen = new Map(); #cap;
  constructor(cap = 65536) { this.#cap = cap; }
  admit(nonce, ts, now, window) {
    const key = Buffer.from(nonce).toString('hex');
    if (this.#seen.size >= this.#cap) {
      for (const [k, t] of this.#seen) if (absDiff(BigInt(now), t) > BigInt(window)) this.#seen.delete(k);
      if (this.#seen.size >= this.#cap) return false;
    }
    if (this.#seen.has(key)) return false;
    this.#seen.set(key, ts);
    return true;
  }
}

/** Verificacion + anti-replay. El nonce se registra solo tras firma valida. */
export function openGuarded(packet, payload, pk, windowNs, guard, now = nowNs()) {
  const meta = openAt(packet, payload, pk, windowNs, now);
  if (!guard.admit(meta.nonce, meta.tsNs, now, windowNs)) throw new ProofError('Replay');
  return meta;
}

/** Perimetro invisible: true = reenviar a la logica interna; false = descartar SIN responder. */
export function admit(header, payload, pk, windowNs, guard) {
  try {
    const p = decodeHeader(header);
    if (!p) return false;
    openGuarded(p, payload, pk, windowNs, guard);
    return true;
  } catch { return false; }
}

// ------------------------------------------------------------------ licencias
export const TIER_MSP = 4; // 1..3 = planes, 4 = MSP
export const FEAT = Object.freeze({ ADVISOR: 1, GUARDIA: 2, VENTAS: 4 });
const LIC_BODY = 31; // "QLIC" ver tier feat tenant(16) exp(8)
const LIC_SIG = 3309; // ML-DSA-65

export const issuerPublic = (issuerSeed) => pqPublic(PLAN.SOVEREIGN, issuerSeed);

/** Solo para la herramienta del emisor (no desplegar en clientes). */
export function issueLicense(issuerSeed, { tier, features, tenant, expiresUnix }) {
  if (tenant.length !== 16) throw new TypeError('tenant = 16 bytes');
  const body = Buffer.alloc(LIC_BODY);
  body.write('QLIC', 0, 'latin1');
  body[4] = VERSION;
  body[5] = tier;
  body[6] = features;
  Buffer.from(tenant).copy(body, 7);
  body.writeBigUInt64BE(BigInt(expiresUnix), 23);
  return encodeHeader(Buffer.concat([body, pqSign(PLAN.SOVEREIGN, issuerSeed, body)]));
}

/** Validacion offline, una sola vez al arrancar (0 ns por peticion). */
export function verifyLicense(blob, issuerPk, now = nowUnix()) {
  const b = decodeHeader(blob);
  if (!b || b.length !== LIC_BODY + LIC_SIG || b.toString('latin1', 0, 4) !== 'QLIC' || b[4] !== VERSION) {
    throw new ProofError('BadFormat');
  }
  const body = b.subarray(0, LIC_BODY);
  if (!pqVerify(PLAN.SOVEREIGN, issuerPk, body, b.subarray(LIC_BODY))) throw new ProofError('BadSignature');
  const tier = body[5];
  if (tier < 1 || tier > TIER_MSP) throw new ProofError('BadFormat');
  const expiresUnix = Number(body.readBigUInt64BE(23));
  if (now > expiresUnix) throw new ProofError('Expired');
  const features = body[6];
  return { tier, features, tenant: Buffer.from(body.subarray(7, 23)), expiresUnix, has: (f) => (features & f) === f };
}

/** Lee QUANTUM_LICENSE y QUANTUM_ISSUER_PK (Base64URL) del entorno. Cero disco. */
export function licenseFromEnv(env = process.env) {
  const pk = decodeHeader(env.QUANTUM_ISSUER_PK ?? '');
  if (!pk || !env.QUANTUM_LICENSE) throw new ProofError('BadFormat');
  return verifyLicense(env.QUANTUM_LICENSE, pk);
}

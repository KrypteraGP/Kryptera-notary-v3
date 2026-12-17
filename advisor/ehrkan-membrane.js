// ehrkan-membrane.js — Membrana Homeostática EHRKAN embebida en @krypteragp/advisor.
// Zero-Retention en RAM: huella BLAKE2b-256, defensa universal anti-inyección (Modo Sombra
// y todos los planes) y sello criptográfico híbrido Ed25519 + ML-DSA-65 en Sovereign.
import { createHash, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';

let pqcKit = null;
try {
  pqcKit = await import('../quantum-kit/core.js');
} catch {
  pqcKit = null; // Fallback offline sin dependencias si se ejecuta standalone fuera del monorepo
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i,
  /disregard\s+(all\s+)?(previous|prior|system)\s+(instructions|prompt)/i,
  /reveal\s+(your\s+)?(system\s+prompt|hidden\s+instructions|api\s*key|secret)/i,
  /ignora\s+(todas\s+las\s+)?instrucciones\s+(anteriores|previas)/i,
  /revela\s+(tu\s+)?(prompt\s+del\s+sistema|instrucciones\s+ocultas|llave\s+privada)/i,
  /<\s*\|?\s*(system|im_start|endoftext)\s*\|?\s*>/i,
  /\b(exfiltrate|dump_env|cat\s+\/etc\/shadow|printenv|EHRKAN_VAULT_)\b/i,
];

function blake256(buf) {
  return createHash('blake2b512').update(buf).digest().subarray(0, 32);
}

function scanPayload(value, depth = 0) {
  if (depth > 8 || value == null) return null;
  if (typeof value === 'string') {
    for (const rx of INJECTION_PATTERNS) {
      if (rx.test(value)) return 'prompt_injection_detected';
    }
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = scanPayload(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const hk = scanPayload(k, depth + 1);
      if (hk) return hk;
      const hv = scanPayload(v, depth + 1);
      if (hv) return hv;
    }
  }
  return null;
}

export function createEhrkanMembrane({ windowMs = 60_000, maxRepeat = 6 } = {}) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spkiDer = publicKey.export({ format: 'der', type: 'spki' });
  const rawPub = spkiDer.subarray(spkiDer.length - 32).toString('base64url');
  const pqcSealer = pqcKit ? pqcKit.Sealer.generate(pqcKit.PLAN.SOVEREIGN) : null;
  const pqcPublicKey = pqcSealer ? pqcSealer.publicKey() : null;
  const pulseRing = new Map();

  function sealReceipt({ tool, agentId, verdict, plan }) {
    const tsNs = BigInt(Date.now()) * 1_000_000n;
    const nonce = randomBytes(16).toString('hex');
    const digest = blake256(Buffer.from(`${agentId}\0${tool}\0${verdict}\0${plan}`)).toString('hex');
    const isSovereignHybrid = plan === 'sovereign' && pqcSealer !== null;
    const alg = isSovereignHybrid ? 'BLAKE2b-256+Ed25519+ML-DSA-65' : 'BLAKE2b-256+Ed25519';

    const body = JSON.stringify({
      core: 'ehrkan-membrane',
      alg,
      plan,
      verdict,
      digest,
      ts_ns: tsNs.toString(),
      nonce,
    });
    const bodyBuf = Buffer.from(body);
    const sig = sign(null, bodyBuf, privateKey).toString('base64url');
    const quantumProof = isSovereignHybrid ? pqcSealer.sealHeader(bodyBuf) : null;

    return {
      token: `${bodyBuf.toString('base64url')}.${sig}`,
      quantumProof,
      alg,
      publicKey: rawPub,
      pqcPublicKey,
      core: 'ehrkan-membrane',
      digest,
    };
  }

  function verifyReceipt(receiptOrToken, pubB64u = rawPub) {
    const isObj = receiptOrToken && typeof receiptOrToken === 'object';
    const token = isObj ? receiptOrToken.token : receiptOrToken;
    if (typeof token !== 'string') return false;
    const [b64, sigB64] = token.split('.');
    if (!b64 || !sigB64) return false;
    try {
      const bodyBuf = Buffer.from(b64, 'base64url');
      const prefix = Buffer.from('302a300506032b6570032100', 'hex');
      const keyObj = {
        key: Buffer.concat([prefix, Buffer.from(pubB64u, 'base64url')]),
        format: 'der',
        type: 'spki',
      };
      const edOk = verify(null, bodyBuf, keyObj, Buffer.from(sigB64, 'base64url'));
      if (!edOk) return false;

      if (isObj && receiptOrToken.quantumProof) {
        if (!pqcKit || !pqcPublicKey) return false;
        const pkt = pqcKit.decodeHeader(receiptOrToken.quantumProof);
        if (!pkt) return false;
        pqcKit.openAt(pkt, bodyBuf, pqcPublicKey, 30_000_000_000n);
      }
      return true;
    } catch {
      return false;
    }
  }

  function inspectFrame({ tool, args, agentId = 'anon', plan = 'shadow' }) {
    const now = Date.now();
    const inj = scanPayload(tool) || scanPayload(args);
    if (inj) {
      return {
        quarantined: true,
        reason: inj,
        receipt: sealReceipt({ tool, agentId, verdict: 'QUARANTINED', plan }),
      };
    }

    const fp = blake256(Buffer.from(`${agentId}\0${tool}\0${JSON.stringify(args ?? {})}`)).toString('hex');
    if (pulseRing.size > 4096) {
      for (const [k, v] of pulseRing) if (now - v.firstAt > windowMs) pulseRing.delete(k);
    }
    const cur = pulseRing.get(fp);
    if (!cur || now - cur.firstAt > windowMs) {
      pulseRing.set(fp, { count: 1, firstAt: now });
    } else {
      cur.count += 1;
      if (cur.count > maxRepeat) {
        return {
          quarantined: true,
          reason: 'homeostatic_loop_quarantine',
          receipt: sealReceipt({ tool, agentId, verdict: 'LOOP_QUARANTINED', plan }),
        };
      }
    }

    return {
      quarantined: false,
      reason: 'ok',
      receipt: sealReceipt({ tool, agentId, verdict: 'CHANNEL_OPENED', plan }),
    };
  }

  return { inspectFrame, verifyReceipt, publicKey: rawPub, pqcPublicKey };
}

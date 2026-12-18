// advisor.js — Orquestador de 3 capas (EHRKAN PQC + Kryptera Sandbox + Akore MG Cell).
//   · Capa 1 (Membrana EHRKAN): defensa anti-inyección en RAM y sello híbrido Ed25519 + ML-DSA-65.
//   · Capa 2 (Kryptera Sandbox): reglas deterministas de archivos, SQL, comandos y cascadas.
//   · Capa 3 (Akore MG Cell): cuarentena FROZEN_ALERT ante anomalías críticas repetidas y Fail-Closed opcional.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { createStore } from './state-store.js';
import { createLicenseProvider } from './license.js';
import { createSandbox } from './sandbox.js';
import { resolveLang } from './i18n.js';
import { createEhrkanMembrane } from './ehrkan-membrane.js';
import { createAkoreCell } from './akore-cell.js';

export const SITE = 'https://krypteragp.com';
const PENDING_MS = 120_000;      // ventana para confirmar tras un bloqueo
const PROMO_EVERY_MS = 300_000;  // el enlace comercial se muestra como máximo cada 5 min
const SEV = { critical: 3, high: 2, medium: 1 };

export function createLogger({ stream = process.stderr, quiet = false, lang = resolveLang() } = {}) {
  const es = lang === 'es';
  let lastPromo = 0;
  const w = (s) => { try { stream.write(`${s}\n`); } catch { /* stderr cerrado */ } };
  return {
    info: (m) => { if (!quiet) w(`[Kryptera Advisor] ${m}`); },
    warn: (m) => w(`[Kryptera Advisor] ⚠ ${m}`),
    shadow(tool, risks, v) {
      let s = es ? `[Kryptera Advisor · MODO SOMBRA] Habría detenido «${tool}»:` : `[Kryptera Advisor · SHADOW MODE] Would have blocked "${tool}":`;
      for (const r of risks) s += `\n   • ${r.code} (${r.severity}): ${r.detail}`;
      s += es ? `\n   Qué se rompería:\n${indent(v.what_breaks)}` : `\n   What would break:\n${indent(v.what_breaks)}`;
      const t = Date.now();
      if (t - lastPromo > PROMO_EVERY_MS) { lastPromo = t; s += es ? `\n   → Activa la protección activa: ${SITE}` : `\n   → Enable active protection: ${SITE}`; }
      w(s);
    },
  };
}

const indent = (t) => t.split('\n').map((l) => `     ${l}`).join('\n');
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (isPlain(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
const fingerprint = (agentId, tool, args) =>
  createHash('sha256').update(`${agentId}\0${tool}\0${stable(args)}`).digest('hex').slice(0, 32);

function summarize(risks) {
  const sorted = [...risks].sort((a, b) => SEV[b.severity] - SEV[a.severity]);
  const uniq = (arr) => [...new Set(arr)];
  return {
    risks: sorted,
    what_breaks: uniq(sorted.map((r) => `- ${r.what_breaks}`)).join('\n'),
    how_to_improve: uniq(sorted.map((r) => `- ${r.how_to_improve}`)).join('\n'),
  };
}

function blockMessage(tool, v, lang = resolveLang()) {
  if (lang !== 'es') return [`[Kryptera Advisor] Action blocked BEFORE execution: "${tool}".`, 'Detected risks:', ...v.risks.map((r) => `- ${r.code} (${r.severity}): ${r.detail}`), 'What would break:', v.what_breaks, 'How to improve:', v.how_to_improve, 'Fix the call. If after reviewing it the action is intentional, resend the exact same call adding "confirm": true (valid for 2 minutes).'].join('\n');
  return [
    `[Kryptera Advisor] Acción detenida ANTES de ejecutarse: «${tool}».`,
    'Riesgos detectados:',
    ...v.risks.map((r) => `- ${r.code} (${r.severity}): ${r.detail}`),
    'Qué se rompería:',
    v.what_breaks,
    'Cómo mejorarlo:',
    v.how_to_improve,
    'Corrige la llamada. Si tras revisarlo la acción es intencional, reenvía exactamente la misma llamada añadiendo "confirm": true (válido 2 minutos).',
  ].join('\n');
}

export function createAdvisor({ store, sandbox, license, membrane = createEhrkanMembrane(), cell = createAkoreCell(), lang = resolveLang(), log = createLogger({ quiet: true, lang }) }) {
  const stats = { inspected: 0, risky: 0, blocked: 0, bypassed: 0, quarantined: 0, frozen: 0 };

  async function inspect({ tool, args, agentId = 'anon' }) {
    stats.inspected++;
    const a = isPlain(args) ? args : {};
    let shadow = true;
    let planName = 'shadow';
    try {
      const lic = license.get();
      shadow = lic.shadowMode;
      planName = lic.plan ?? 'shadow';

      // Capa 3 (pre-check): si la celda Akore MG ya está congelada (FROZEN_ALERT), bloquear hasta liberación humana.
      const preCell = cell.evaluate({ agentId, tool, risks: [] });
      if (preCell.frozen) {
        stats.frozen++;
        stats.blocked++;
        const fmsg = lang === 'es'
          ? `[Akore MG · FROZEN_ALERT] Sesión congelada para revisión humana: ${preCell.reason}`
          : `[Akore MG · FROZEN_ALERT] Session frozen for human review: ${preCell.reason}`;
        return {
          proceed: false,
          shadow,
          frozen: true,
          cell: preCell,
          risks: [{ code: 'AKORE_FROZEN_ALERT', severity: 'critical', detail: preCell.reason, what_breaks: 'Ejecución bloqueada por cuarentena de kernel.', how_to_improve: 'Requiere revisión humana y liberación explícita de sesión.' }],
          message: fmsg,
          arguments: a,
        };
      }

      // Capa 1: Membrana Postcuántica EHRKAN en RAM.
      const mem = membrane.inspectFrame({ tool, args: a, agentId, plan: planName });
      if (mem.quarantined) {
        stats.quarantined++;
        stats.blocked++;
        const qRisk = [{ code: 'EHRKAN_MEMBRANE_QUARANTINE', severity: 'critical', detail: mem.reason, what_breaks: 'Integridad de sesión y aislamiento de instrucciones.', how_to_improve: 'Elimina inyecciones de prompt o bucles repetitivos.' }];
        const postCell = cell.evaluate({ agentId, tool, risks: qRisk });
        const msg = lang === 'es'
          ? `[Membrana EHRKAN] Llamada puesta en cuarentena (${mem.reason}) en «${tool}».`
          : `[EHRKAN Membrane] Call quarantined (${mem.reason}) on "${tool}".`;
        log.warn(msg);
        return {
          proceed: false,
          shadow,
          quarantined: true,
          frozen: postCell.frozen,
          reason: mem.reason,
          membrane: mem.receipt,
          cell: postCell,
          risks: qRisk,
          message: msg,
          arguments: a,
        };
      }

      // Bypass explícito: solo vale si esa misma llamada fue bloqueada antes por este Advisor.
      if (!shadow && a.confirm === true) {
        const { confirm: _c, ...rest } = a;
        const key = `pending:${fingerprint(agentId, tool, rest)}`;
        if (await store.get(key)) {
          await store.del(key);
          stats.bypassed++;
          return { proceed: true, shadow: false, bypassed: true, stripped: true, membrane: mem.receipt, cell: preCell, risks: [], arguments: rest };
        }
      }

      // Capa 2: Kryptera Sandbox & Radar.
      const found = await sandbox.inspect(tool, a, agentId);
      if (!found.length) return { proceed: true, shadow, membrane: mem.receipt, cell: preCell, risks: [], arguments: a };

      stats.risky++;
      const v = summarize(found);
      if (shadow) {
        log.shadow(tool, v.risks, v);
        return { proceed: true, shadow: true, membrane: mem.receipt, cell: preCell, ...v, arguments: a };
      }

      const postCell = cell.evaluate({ agentId, tool, risks: v.risks });
      const { confirm: _c, ...rest } = a;
      await store.set(`pending:${fingerprint(agentId, tool, rest)}`, '1', PENDING_MS);
      stats.blocked++;
      return { proceed: false, shadow: false, frozen: postCell.frozen, membrane: mem.receipt, cell: postCell, ...v, message: blockMessage(tool, v, lang), arguments: a };
    } catch (e) {
      if (cell.failClosed) {
        stats.blocked++;
        return { proceed: false, shadow, error: true, frozen: true, risks: [{ code: 'FAIL_CLOSED_ERROR', severity: 'critical', detail: e.message, what_breaks: 'Fallo interno en modo Fail-Closed.', how_to_improve: 'Revisa la integridad de configuración y vuelve a intentar.' }], message: `[Fail-Closed] ${e.message}`, arguments: a };
      }
      log.warn(lang === 'es' ? `error interno, se deja pasar la llamada (fail-open): ${e.message}` : `internal error, allowing call through (fail-open): ${e.message}`);
      return { proceed: true, shadow, risks: [], error: true, arguments: a };
    }
  }

  function summary() {
    const lic = license.get();
    return lic.shadowMode
      ? (lang === 'es' ? `Resumen (modo sombra): ${stats.inspected} llamadas inspeccionadas, ${stats.risky} habrían sido detenidas. Protección activa: ${SITE}` : `Summary (shadow mode): ${stats.inspected} calls inspected, ${stats.risky} would have been blocked. Active protection: ${SITE}`)
      : (lang === 'es' ? `Resumen (modo activo): ${stats.inspected} llamadas inspeccionadas, ${stats.blocked} detenidas, ${stats.bypassed} confirmadas, ${stats.quarantined} en cuarentena.` : `Summary (active mode): ${stats.inspected} calls inspected, ${stats.blocked} blocked, ${stats.bypassed} confirmed, ${stats.quarantined} quarantined.`);
  }

  return { inspect, summary, stats, membrane, cell };
}

/** Cableado por defecto a partir del entorno. */
export function bootstrap({ env = process.env, cwd = process.cwd(), log } = {}) {
  const lang = resolveLang(env);
  const lg = log ?? createLogger({ quiet: env.KRYPTERA_QUIET === '1', lang });
  const store = createStore({ env, log: lg });
  const license = createLicenseProvider({ env, cwd });
  const roots = (env.WORKSPACE_ROOT || cwd).split(path.delimiter).filter(Boolean);
  const sandbox = createSandbox({ store, roots, pathTools: env.KRYPTERA_PATH_TOOLS, lang });
  const advisor = createAdvisor({ store, sandbox, license, lang, log: lg });
  return { advisor, store, license, log: lg, roots };
}

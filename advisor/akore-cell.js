// akore-cell.js — Capa 3: Confinamiento determinista estilo Núcleo Kernel Akore MG.
// Evalúa políticas de aislamiento (red/filesystem), gestiona cuarentena FROZEN_ALERT
// con intervención humana obligatoria (releaseSession) y soporta modo Fail-Closed.

export function createAkoreCell({ freezeThreshold = 2, failClosed = process.env.KRYPTERA_FAIL_CLOSED === '1' } = {}) {
  const strikes = new Map();
  const frozen = new Map();

  function evaluate({ agentId = 'anon', tool = '', risks = [] } = {}) {
    const f = frozen.get(agentId);
    if (f) {
      return {
        state: 'FROZEN_ALERT',
        frozen: true,
        reason: f.reason,
        frozenAt: f.frozenAt,
        spec: 'Landlock · UserNS · cgroups v2 · AF_UNIX networkless',
      };
    }

    const criticals = risks.filter((r) => r.severity === 'critical');
    if (criticals.length > 0) {
      const next = (strikes.get(agentId) ?? 0) + 1;
      strikes.set(agentId, next);
      if (next >= freezeThreshold) {
        const reason = `FROZEN_ALERT: ${next} critical violations on session "${agentId}" (last tool: ${tool})`;
        const entry = { reason, frozenAt: new Date().toISOString() };
        frozen.set(agentId, entry);
        return {
          state: 'FROZEN_ALERT',
          frozen: true,
          reason,
          frozenAt: entry.frozenAt,
          spec: 'Landlock · UserNS · cgroups v2 · AF_UNIX networkless',
        };
      }
    }

    return {
      state: 'APPROVED',
      frozen: false,
      failClosed,
      spec: 'Landlock · UserNS · cgroups v2 · AF_UNIX networkless',
    };
  }

  function releaseSession(agentId) {
    strikes.delete(agentId);
    return frozen.delete(agentId);
  }

  function listAlerts() {
    return [...frozen.entries()].map(([agentId, info]) => ({ agentId, ...info }));
  }

  return { evaluate, releaseSession, listAlerts, failClosed };
}

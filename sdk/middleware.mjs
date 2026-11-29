// Kryptera Middleware · 0 deps · Compatible con LangGraph, A2A y Vercel AI SDK.
import { KrypteraPulse } from './kryptera-pulse.js';

export function createKrypteraGuard(key, opts = {}) {
  const pulse = KrypteraPulse(key, opts);
  const defaultSid = opts.session ?? `lg-${Date.now()}`;
  return function guard(name, fn, meta = {}) {
    return async (input, cfg = {}) => {
      const sid = cfg?.configurable?.thread_id ?? cfg?.session ?? meta.session ?? defaultSid;
      const r = await pulse({
        session: String(sid),
        action: name,
        resource: typeof input === 'string' ? input : JSON.stringify(input ?? {}),
        intent: meta.intent,
        peer: cfg?.peer ?? meta.peer,
        ctx: cfg?.ctx ?? meta.ctx
      });
      if (r.status === 'BLOCKED') throw new Error(`Kryptera Pulse blocked [${name}]: ${r.reason ?? 'policy'}`);
      return fn(input, cfg);
    };
  };
}

import { verifyCustoms, type CustomsOptions, type CustomsResult, type Jwks } from '../verify-customs.js';
export function guardAction<TArgs extends unknown[], TOut>(
  jwks: Jwks | (() => Promise<Jwks> | Jwks),
  opts: CustomsOptions & { mode?: 'enforce' | 'shadow'; onAudit?: (res: CustomsResult) => void },
  fn: (...args: TArgs) => Promise<TOut> | TOut,
) {
  const mode = opts.mode ?? 'enforce';
  return async (token: unknown, ...args: TArgs): Promise<TOut> => {
    const res = await verifyCustoms(token, typeof jwks === 'function' ? await jwks() : jwks, opts);
    opts.onAudit?.(res);
    if (!res.ok && mode === 'enforce') { const err = new Error(`KRYPTERA_GUARD_BLOCKED:${res.error}`); (err as any).code = res.error; throw err; }
    return fn(...args);
  };
}

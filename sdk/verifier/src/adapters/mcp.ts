import { verifyCustoms, type CustomsOptions, type CustomsResult, type Jwks } from '../verify-customs.js';
export type McpCallRequest = { params?: { name?: string; arguments?: Record<string, unknown>; _meta?: Record<string, unknown> } };
export function withMcpCustoms<TReq extends McpCallRequest, TRes>(
  jwks: Jwks | (() => Promise<Jwks> | Jwks),
  opts: CustomsOptions,
  handler: (req: TReq, auth: Extract<CustomsResult, { ok: true }>) => Promise<TRes> | TRes,
) {
  return async (req: TReq): Promise<TRes> => {
    const meta = req.params?._meta ?? {};
    const token = meta['x-kryptera-notary'] ?? meta['kryptera_notary'] ?? req.params?.arguments?._kryptera_notary;
    const res = await verifyCustoms(token, typeof jwks === 'function' ? await jwks() : jwks, opts);
    if (!res.ok) { const err = new Error(`KRYPTERA_CUSTOMS_DENIED:${res.error}`); (err as any).code = res.error; throw err; }
    return handler(req, res);
  };
}

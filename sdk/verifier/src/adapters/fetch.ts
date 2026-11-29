import { verifyCustoms, type CustomsOptions, type CustomsResult, type Jwks } from '../verify-customs.js';
export function withFetchCustoms(
  jwks: Jwks | (() => Promise<Jwks> | Jwks),
  opts: CustomsOptions & { headerName?: string; mode?: 'enforce' | 'shadow' },
  handler: (req: Request, auth: CustomsResult) => Promise<Response> | Response,
) {
  const hdr = opts.headerName ?? 'x-kryptera-notary';
  const mode = opts.mode ?? 'enforce';
  return async (req: Request): Promise<Response> => {
    const res = await verifyCustoms(req.headers.get(hdr), typeof jwks === 'function' ? await jwks() : jwks, opts);
    if (!res.ok && mode === 'enforce') {
      const status = res.error === 'ERR_EXPIRED' || res.error === 'ERR_INVALID_SIG' || res.error === 'ERR_MALFORMED' ? 401 : 403;
      return new Response(JSON.stringify({ ok: false, error: res.error }), { status, headers: { 'content-type': 'application/json' } });
    }
    return handler(req, res);
  };
}

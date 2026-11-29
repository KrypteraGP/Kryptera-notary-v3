# Kryptera Pulse Protocol (Notary v3)

Real-time cryptographic customs & notarization protocol (`< 5 ms`, Zero-Retention, Fail-Open, Ed25519 + JCS) for AI agent swarms.

## Quickstart (< 3 min)

1. **Get a free Sandbox API key:**
   ```bash
   curl -sX POST https://krypteragp.com
   ```
2. **MCP Transparent Proxy (0 deps):**
   ```bash
   KRYPTERA_API_KEY=kp_... node sdk/mcp-proxy.mjs npx -y @modelcontextprotocol/server-filesystem .
   ```
3. **LangGraph / A2A / Vercel AI Middleware (0 deps):**
   ```js
   import { createKrypteraGuard } from './sdk/middleware.mjs';
   const guard = createKrypteraGuard(process.env.KRYPTERA_API_KEY);
   const safeTool = guard('transfer', async (input) => executeTransfer(input));
   ```
4. **Go Sidecar (`kryptera-guard`, 2.8 MB):** see [`kryptera-guard/`](./kryptera-guard).
5. **Offline Receipt Verification (`@kryptera/customs-verifier`):**
   ```bash
   node sdk/verifier/dist/cli.js selfcheck spec/vectors-v3.json
   node sdk/verifier/dist/cli.js chain receipts/session.json --jwks https://krypteragp.com
   ```

## Open Specification & Anchors
- **Protocol Spec:** [`spec/RFC-001.md`](./spec/RFC-001.md) & [`spec/vectors-v3.json`](./spec/vectors-v3.json)
- **Public JWKS:** `https://krypteragp.com`
- **Merkle Anchor Script:** [`scripts/anchor.mjs`](./scripts/anchor.mjs)

Licensed under [MIT](./LICENSE) — OCTALUZ S.A.S. de C.V. (`krypteragp.com`).

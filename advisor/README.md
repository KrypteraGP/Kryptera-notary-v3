# @krypteragp/advisor — 3-Layer Local MCP Pre-Flight Firewall

Zero-dependency local MCP supervisor (`EN` / `ES` automatic) implementing the 3-layer **EHRKAN + Kryptera + Akore MG** architecture:

1. **Layer 1 (`ehrkan-membrane.js`):** In-RAM prompt-injection defense (ES/EN) + hybrid **Ed25519 + ML-DSA-65** receipt sealing.
2. **Layer 2 (`sandbox.js`):** Deterministic pre-flight checks against path traversal, destructive SQL (`DROP`/`DELETE` without `WHERE`), dangerous shell commands, and swarm cascades.
3. **Layer 3 (`akore-cell.js`):** Session isolation policy & `FROZEN_ALERT` quarantine after repeated critical violations (requires explicit human `releaseSession(agentId)`), plus optional `KRYPTERA_FAIL_CLOSED=1`.

## Quick Usage (Claude Desktop / Cursor / Windsurf)

```json
{
  "mcpServers": {
    "kryptera-advisor": {
      "command": "npx",
      "args": ["-y", "@krypteragp/advisor", "--wrap", "npx", "-y", "@modelcontextprotocol/server-filesystem", "."]
    }
  }
}
```

- **Free Shadow Mode:** Active by default with zero configuration.
- **Active Enforcement Mode:** Set `KRYPTERA_API_KEY` or place `cryptera.lic` (`https://krypteragp.com`).

# Kryptera Pulse Protocol (Notary v3)

🌐 [English](./README.md) | **Español**

[![Licencia: MIT](https://shields.io)](./LICENSE) [![Latencia](https://shields.io)]() [![Zero-Retention](https://shields.io)]()

**Frena bucles infinitos, colisiones de herramientas y *MCP drift* en tus enjambres de agentes de IA en `< 2 ms` — sin leer jamás tus prompts.**

Kryptera Pulse Protocol es una aduana criptográfica y capa de notarización en tiempo real (`Fail-Open · Ed25519 · SHA-256`). Solo existen hashes SHA-256 efímeros en RAM; cero prompts, cero PII y cero payloads tocan disco.

> 📦 **Paquete oficial en npm:** [`@krypteragp/advisor`](https://npmjs.com) — Ejecución directa: `npx -y @krypteragp/advisor --wrap <comando-mcp>`

## ⚡ Integración MCP en 1 Clic (`npx` — Cero Configuración)

Protege cualquier servidor MCP en **Claude Desktop**, **Cursor**, **Windsurf** o **Gemini CLI** sin clonar el repositorio ni crear cuenta previa. Kryptera auto-aprovisiona una llave Sandbox gratuita (`100,000 pulsos/mes`) al arrancar:

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": [
        "-y", "-p", "github:KrypteraGP/Kryptera-notary-v3",
        "kryptera-mcp",
        "npx", "-y", "@modelcontextprotocol/server-filesystem", "."
      ]
    }
  }
}
```


Ejecuta la demo en vivo de detección de bucles en 3 segundos (sin registro):
```bash
node demo.mjs
```

> ¿Ya tienes una llave? Agrega `"env": { "KRYPTERA_API_KEY": "kp_..." }` para usar tu cuota **Start**, **Scale** o **Sovereign (Notary v3)**.

## 🛡️ Kryptera Advisor — Firewall Local MCP de Pre-Vuelo (Modo Sombra Gratis)

Supervisor local MCP con cero dependencias (bilingüe automático `ES` / `EN`) que inspecciona cada llamada a herramientas antes de ejecutarse para frenar sobrescrituras destructivas, *path traversal*, borrados SQL y cascadas en enjambres (`100% offline`, sin enviar payloads a la nube).

```json
{
  "mcpServers": {
    "kryptera-advisor": {
      "command": "npx",
      "args": [
        "-y", "@krypteragp/advisor", "--wrap",
        "npx", "-y", "@modelcontextprotocol/server-filesystem", "."
      ]
    }
  }
}
```

- **Modo Sombra Gratis:** Funciona sin configuración previa ni cuenta.
- **Modo Activo (Bloqueo):** Coloca tu licencia firmada `Kryptera.lic` (Ed25519 — incluida en **Sovereign** o independiente en [krypteragp.com](https://krypteragp.com)) para bloquear acciones riesgosas antes de ejecutarse. Guía completa: [`advisor/README.md`](./advisor/README.md).

## Inicio Rápido (< 3 Minutos)

1. **Obtén tu API Key Sandbox Gratis (`100k pulsos/mes`, sin tarjeta):**
```bash
curl -sX POST https://api.://krypteragp.com/v1/trial-key
```
2. **Proxy Transparente para MCP (Cero Dependencias):**
```bash
KRYPTERA_API_KEY=kp_tu_llave node sdk/mcp-proxy.mjs npx -y @modelcontextprotocol/server-filesystem .
```
3. **Middleware para LangGraph / A2A / Vercel AI (Cero Dependencias):**
```js
import { createKrypteraGuard } from './sdk/middleware.mjs';
const guard = createKrypteraGuard(process.env.KRYPTERA_API_KEY);
const safeTool = guard('transfer', async (input) => executeTransfer(input));
```
4. **Sidecar en Go (`kryptera-guard`, 2.8 MB):** consulta [`kryptera-guard/`](./kryptera-guard).
5. **Verificación Offline de Recibos (`@kryptera/customs-verifier`):**
```bash
node sdk/verifier/src/cli.js selfcheck spec/vectors-v3.json
node sdk/verifier/src/cli.js chain receipts/session.json --jwks https://api.://krypteragp.com/.well-known/kryptera-jwks.json
```

## ¿Por qué Kryptera?
- **Zero-Retention por Diseño:** Solo existen hashes SHA-256 y enteros en RAM. Tus prompts nunca salen de tu infraestructura.
- **Latencia `< 2 ms`:** CAS atómico en Redis Lua (`< 2 ms` p50) con cabecera explícita `DEGRADED_FAIL_OPEN`.
- **Evidencia Regulatoria Offline:** `Ed25519` sobre JSON canónico `RFC 8785 (JCS)` (EU AI Act / ISO 42001 / LFPDPPP).

## Especificación Abierta y Anclajes de Confianza
- **Especificación del Protocolo:** [`spec/RFC-001.md`](./spec/RFC-001.md) y [`spec/vectors-v3.json`](./spec/vectors-v3.json)
- **JWKS Público:** `https://api.://krypteragp.com/.well-known/kryptera-jwks.json` | **Agent Trust:** `https://api.://krypteragp.com/.well-known/agent-trust.json`
- **Script de Anclaje Merkle:** [`scripts/anchor.mjs`](./scripts/anchor.mjs)

Licenciado bajo [MIT](./LICENSE) — **Kryptera GP Cloud** ([krypteragp.com](https://api.://krypteragp.com)).

# Kryptera GP Cloud — EHRKAN + Pulse + Akore MG (Notary v3)

[English](./README.md) | **Español**

**Blinda tus agentes de IA en < 2 ms desde la RAM hasta el kernel Linux.**

Arquitectura determinista Fail-Closed en tres capas para enjambres de agentes de IA (MCP, LangGraph, A2A):
1. **01 · Membrana Postcuántica EHRKAN:** Inspección zero-copy en RAM que frena prompt injections ES/EN en < 0.5 ms y sella cada llamada con criptografía híbrida **ML-DSA-65 (NIST FIPS 204) + Ed25519** sin tocar disco.
2. **02 · Motor Kryptera Pulse:** Radar anti-bucles **BLAKE3** que corta ciclos 3x, colisiones A2A y drift MCP en < 2 ms con recibos verificables offline vía **JWKS**.
3. **03 · Núcleo Kernel Akore MG:** Aislamiento estricto Fail-Closed con **Landlock, UserNS, cgroups v2 y bus AF_UNIX sin red** (`IPAddressDeny=any`). Congela sesiones anómalas (`FROZEN_ALERT`) para revisión humana obligatoria.

## Inicio Rápido (< 3 Minutos)

- **Llave Sandbox Gratuita (15 días · 200,000 pulsos):** `curl -sX POST https://krypteragp.com`
- **Firewall Local Pre-Vuelo (`@krypteragp/advisor`):** `npx -y @krypteragp/advisor --wrap npx -y @modelcontextprotocol/server-filesystem .`
- **Demo Anti-Bucles (3 segundos):** `node demo.mjs`
- **Verificación Offline de Recibos:** `node sdk/verifier/src/cli.js selfcheck spec/vectors-v3.json`

## Especificación Abierta y Anclas de Confianza

- **Especificación:** [spec/RFC-001.md](./spec/RFC-001.md) y [spec/vectors-v3.json](./spec/vectors-v3.json)
- **JWKS Público:** `https://krypteragp.com`
- **Guía de Advisor (3 Capas Locales):** [advisor/README.md](./advisor/README.md)

Licencia MIT — **Kryptera GP Cloud** ([krypteragp.com](https://krypteragp.com)).

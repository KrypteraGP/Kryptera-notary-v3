# Kryptera GP Cloud — EHRKAN + Pulse + Akore MG (Notary v3)

**English** | [Español](./README.es.md)

**Shield your AI agents in < 2 ms from volatile RAM down to the Linux kernel.**

Three-layer deterministic Fail-Closed stack for AI agent swarms (MCP, LangGraph, A2A):
1. **01 · EHRKAN PQC Membrane:** In-RAM zero-copy inspection halting ES/EN prompt injections in < 0.5 ms and sealing every call with hybrid post-quantum **ML-DSA-65 (NIST FIPS 204) + Ed25519** without touching disk.
2. **02 · Kryptera Pulse Engine:** **BLAKE3** anti-loop radar cutting 3x loops, A2A collisions, and MCP drift in < 2 ms with offline-verifiable **JWKS** receipts.
3. **03 · Akore MG Kernel Core:** Fail-Closed execution isolation via **Landlock, UserNS, cgroups v2, and networkless AF_UNIX** (`IPAddressDeny=any`). Freezes anomalous sessions (`FROZEN_ALERT`) for mandatory human review.

## Quickstart (< 3 Minutes)

- **Free Sandbox Key (15 days · 200,000 pulses):** `curl -sX POST https://krypteragp.com`
- **Local Pre-Flight Firewall (`@krypteragp/advisor`):** `npx -y @krypteragp/advisor --wrap npx -y @modelcontextprotocol/server-filesystem .`
- **3-Second Loop Demo:** `node demo.mjs`
- **Verify Receipts Offline:** `node sdk/verifier/src/cli.js selfcheck spec/vectors-v3.json`

## Open Specification & Trust Anchors

- **Protocol Spec:** [spec/RFC-001.md](./spec/RFC-001.md) & [spec/vectors-v3.json](./spec/vectors-v3.json)
- **Public JWKS:** `https://krypteragp.com`
- **Advisor Guide (3-Layer Local Firewall):** [advisor/README.md](./advisor/README.md)

Licensed under MIT — **Kryptera GP Cloud** ([krypteragp.com](https://krypteragp.com)).

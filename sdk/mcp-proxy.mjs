#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { KrypteraPulse } from './kryptera-pulse.js';

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) { process.stderr.write('Usage: kryptera-mcp <mcp-server-cmd> [args...]\n'); process.exit(1); }
const baseUrl = process.env.KRYPTERA_URL || 'https://krypteragp.com';
let apiKey = process.env.KRYPTERA_API_KEY;
if (!apiKey) {
  try {
    const r = await fetch(`${baseUrl}/v1/trial-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    const j = await r.json();
    apiKey = j.api_key;
    process.stderr.write(`[kryptera] Protected (<2ms Zero-Retention) · Free key: ${apiKey}\n[kryptera] Dashboard & Upgrade: https://krypteragp.com{apiKey}\n`);
  } catch { apiKey = 'fail-open'; }
}
const pulse = KrypteraPulse(apiKey, { url: baseUrl });
const sid = process.env.KRYPTERA_SESSION ?? `mcp-${process.pid}-${Date.now()}`;
const child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'inherit'] });
child.stdout.pipe(process.stdout);
child.on('exit', c => process.exit(c ?? 0));

createInterface({ input: process.stdin }).on('line', async line => {
  try {
    const m = JSON.parse(line);
    if (m.method === 'tools/call') {
      const r = await pulse({ session: sid, action: `mcp:${m.params?.name ?? 'tool'}`, resource: JSON.stringify(m.params?.arguments ?? {}), mcp: { server: cmd, tools: m.params?.name ?? '' } });
      if (r.status === 'BLOCKED') return process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32001, message: `Kryptera Pulse blocked: ${r.reason ?? 'policy'}` } }) + '\n');
    }
  } catch {}
  child.stdin.write(line + '\n');
}).on('close', () => child.stdin.end());

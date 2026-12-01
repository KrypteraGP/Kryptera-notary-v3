#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { KrypteraPulse } from './sdk/kryptera-pulse.js';

const BASE = process.env.KRYPTERA_URL || 'https://krypteragp.com';
const sha = s => createHash('sha256').update(s).digest('hex');

console.log('1. Provisioning free Zero-Retention Sandbox key...');
const { api_key } = await (await fetch(`${BASE}/v1/trial-key`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json();
console.log(`   Key: ${api_key} (100,000 pulses/mo)\n`);

const pulse = KrypteraPulse(api_key, { url: BASE });
const session = `demo-${Date.now()}`;

console.log('2. Simulating AI agent normal steps followed by an infinite loop...');
const actions = ['search_docs', 'read_schema', 'query_db', 'query_db', 'query_db', 'query_db'];
for (let i = 0; i < actions.length; i++) {
  const t0 = performance.now();
  const res = await pulse({ session, action: actions[i], resource: 'prod_db', agent: 'demo-agent-1' });
  const ms = (performance.now() - t0).toFixed(1);
  console.log(`   Step ${i + 1} [${actions[i].padEnd(12)}] -> status=${res.status} | loop=${res.loop} | mode=${res.mode} (${ms}ms)`);
}

console.log(`\n3. Inspect usage or upgrade to Start/Scale/Sovereign (Notary v3):\n   ${BASE}/#k=${api_key}\n`);

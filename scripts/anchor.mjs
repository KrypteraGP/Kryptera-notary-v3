#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');

function loadDotEnv() {
  const envPath = resolve('.env');
  if (!existsSync(envPath)) return;
  for (const raw of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const k = line.slice(0, eq).trim();
    let v = line.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (!process.env[k]) process.env[k] = v;
  }
}

loadDotEnv();

function merkleRoot(sortedLeavesHex) {
  if (sortedLeavesHex.length === 0) {
    return '0'.repeat(64);
  }
  let level = sortedLeavesHex.map((h) => Buffer.from(h, 'hex'));
  while (level.length > 1) {
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level.at(i);
      const right = i + 1 < level.length ? level.at(i + 1) : left;
      next.push(createHash('sha256').update(Buffer.concat([left, right])).digest());
    }
    level = next;
  }
  return level.at(0).toString('hex');
}

function fetchActiveChainLinksFromRedis() {
  const pass = process.env.REDIS_PASSWORD || '';
  const service = process.env.ANCHOR_REDIS_SERVICE || 'redis';
  const lua = [
    "local c='0'",
    "local out={}",
    "repeat",
    "  local r=redis.call('SCAN',c,'MATCH','ch3:*','COUNT',500)",
    "  c=r[1]",
    "  for _,k in ipairs(r[2]) do",
    "    local v=redis.call('GET',k)",
    "    if v then out[#out+1]=v end",
    "  end",
    "until c=='0'",
    "return out"
  ].join(' ');

  const composeArgs = ['compose', 'exec', '-T'];
  if (pass) {
    composeArgs.push('-e', `REDISCLI_AUTH=${pass}`);
  }
  composeArgs.push(service, 'redis-cli', '--raw', 'EVAL', lua, '0');

  const raw = execFileSync('docker', composeArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 10000,
  });

  const links = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(':');
    const link = parts.length >= 2 ? parts.at(1) : '';
    if (/^[0-9a-f]{64}$/.test(link)) {
      links.push(link);
    }
  }
  return links;
}

function main() {
  const links = fetchActiveChainLinksFromRedis();
  links.sort();

  const root = merkleRoot(links);
  const now = new Date();
  const dateUtc = now.toISOString().slice(0, 10);

  const record = {
    spec: 'kryptera-transparency-log-v1',
    issuer: 'OCTALUZ S.A.S. de C.V.',
    domain: 'krypteragp.com',
    date_utc: dateUtc,
    anchored_at: now.toISOString(),
    active_chains_count: links.length,
    merkle_root_sha256: root,
  };

  const payload = JSON.stringify(record, null, 2) + '\n';

  if (dryRun) {
    process.stdout.write(payload);
    return;
  }

  const repoDir = resolve(process.env.ANCHOR_REPO_DIR || './transparency-log');
  if (!existsSync(join(repoDir, '.git'))) {
    throw new Error(`ANCHOR_REPO_DIR no es un repositorio git inicializado: ${repoDir}`);
  }

  const anchorsDir = join(repoDir, 'anchors');
  mkdirSync(anchorsDir, { recursive: true });
  writeFileSync(join(anchorsDir, `${dateUtc}.json`), payload, 'utf8');
  writeFileSync(join(anchorsDir, 'latest.json'), payload, 'utf8');

  const git = (gitArgs) =>
    execFileSync('git', ['-C', repoDir, ...gitArgs], { stdio: 'pipe', encoding: 'utf8' });

  git(['add', `anchors/${dateUtc}.json`, 'anchors/latest.json']);
  const status = git(['status', '--porcelain']).trim();
  if (!status) {
    console.log(JSON.stringify({ ok: true, skipped: 'no_changes', date_utc: dateUtc, merkle_root_sha256: root }));
    return;
  }

  const commitArgs = ['commit', '-m', `anchor(${dateUtc}): merkle_root=${root} chains=${links.length}`];
  if (process.env.ANCHOR_GIT_SIGN === '1') {
    commitArgs.splice(1, 0, '-S');
  }
  git(commitArgs);

  if (process.env.ANCHOR_GIT_PUSH === '1') {
    git(['push', 'origin', 'HEAD']);
  }

  console.log(JSON.stringify({ ok: true, date_utc: dateUtc, merkle_root_sha256: root, active_chains_count: links.length }));
}

try {
  main();
} catch (err) {
  console.error(JSON.stringify({ ok: false, error: err.message }));
  process.exit(1);
}

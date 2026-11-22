#!/usr/bin/env node
// Scans the working tree for leaked credentials.
//
// Reports file path, line number and rule id only. Never prints the matched
// value. Exits 1 when a finding exists.
//
//   node scripts/check-secrets.mjs [--root <dir>] [--json]

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const SELF = path.resolve(process.argv[1] ?? '');
const argv = process.argv.slice(2);
const rootFlag = argv.indexOf('--root');
const ROOT = path.resolve(rootFlag === -1 ? process.cwd() : argv[rootFlag + 1]);
const AS_JSON = argv.includes('--json');

// SHA-256 of credentials that were exposed and have been rotated. Fingerprints
// only: a known-bad value must never be written back into a tracked file.
const COMPROMISED_FINGERPRINTS = new Set([
  '83fcd3f7129b081faeb043dc07262e63fea599da4be6869a7a1780f7084a15b4',
  'a44ca5d29f6dab4320ab986479fa985b2d584b11a7da934f7e80bb1449913a07',
  '69d57ea4df5dc21af52559f9b8417de8f65c8a843cab060d7d1c2fe9dd45af30',
  '69a06c479d1df7ea656ce8a314dc5a9410f1c6abe2498b6b6ee2079681d77abe',
]);

const SKIP_DIRS = new Set([
  '.git', 'node_modules', 'coverage', 'dist', 'out', 'build',
  '.runtime-mongodb', '.cache', '.venv', '__pycache__',
]);
const SKIP_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.pdf', '.zip', '.gz',
  '.xlsx', '.xls', '.csv', '.exe', '.dll', '.woff', '.woff2', '.ttf', '.eot',
  '.mp4', '.mov', '.wasm', '.node',
]);
const TEXT_EXT = new Set([
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.json', '.md', '.txt', '.yml',
  '.yaml', '.toml', '.cfg', '.ini', '.bat', '.cmd', '.ps1', '.sh', '.html',
  '.css', '.sql', '.env', '.example', '.gitignore', '.npmrc',
]);
const MAX_BYTES = 2 * 1024 * 1024;

const RULES = [
  { id: 'private-key', severity: 'critical', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { id: 'mongodb-credentials', severity: 'critical', re: /mongodb(\+srv)?:\/\/[^:\s/]+:[^@\s]+@/ },
  { id: 'jwt-literal', severity: 'critical', re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { id: 'aws-access-key', severity: 'critical', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: 'github-token', severity: 'critical', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { id: 'openai-key', severity: 'critical', re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { id: 'slack-token', severity: 'critical', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { id: 'hardcoded-password', severity: 'high', re: /\b(?:password|passwd|pwd)\b\s*[:=]\s*['"`]([^'"`\s${}]{6,})['"`]/i },
];

const isTestFile = (rel) =>
  /\.(?:test|spec)\.(?:js|jsx|mjs|cjs|ts|tsx)$/.test(rel) || rel.includes('src/test/fixtures/');

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      yield* walk(path.join(dir, entry.name));
    } else if (entry.isFile()) {
      yield path.join(dir, entry.name);
    }
  }
}

function isScannable(file) {
  if (path.resolve(file) === SELF) return false;
  const ext = path.extname(file).toLowerCase();
  if (SKIP_EXT.has(ext)) return false;
  if (ext === '.env') return true;
  const base = path.basename(file);
  if (base.startsWith('.env')) return true;
  if (base === 'Dockerfile' || base === 'Makefile' || base === '.gitignore') return true;
  return TEXT_EXT.has(ext);
}

function candidates(line) {
  const out = [];
  for (const re of [/'([^'\n]{4,})'/g, /"([^"\n]{4,})"/g, /`([^`\n]{4,})`/g]) {
    for (const m of line.matchAll(re)) out.push(m[1]);
  }
  const kv = line.match(/^\s*[A-Za-z_][A-Za-z0-9_]*\s*=\s*(.+?)\s*$/);
  if (kv) out.push(kv[1]);
  return out;
}

const findings = [];

for (const file of walk(ROOT)) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/');
  let stat;
  try { stat = fs.statSync(file); } catch { continue; }
  if (stat.size > MAX_BYTES) continue;
  if (!isScannable(file)) continue;

  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch { continue; }

  text.split(/\r?\n/).forEach((line, i) => {
    const lineNo = i + 1;
    for (const rule of RULES) {
      if (rule.id === 'hardcoded-password' && isTestFile(rel)) continue;
      if (rule.re.test(line)) {
        findings.push({ file: rel, line: lineNo, rule: rule.id, severity: rule.severity });
      }
    }
    for (const candidate of candidates(line)) {
      const digest = crypto.createHash('sha256').update(candidate, 'utf8').digest('hex');
      if (COMPROMISED_FINGERPRINTS.has(digest)) {
        findings.push({ file: rel, line: lineNo, rule: 'known-compromised-credential', severity: 'critical' });
      }
    }
  });
}

// A tracked .env file means a live secret is under version control.
try {
  const tracked = execFileSync('git', ['-C', ROOT, 'ls-files', '-z'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  for (const rel of tracked.split('\0').filter(Boolean)) {
    if (/(^|\/)\.env$|(^|\/)\.env\.(?!example$)/.test(rel)) {
      findings.push({ file: rel, line: 0, rule: 'tracked-env-file', severity: 'critical' });
    }
  }
} catch {
  // Not a git repository: git-aware rules are skipped.
}

if (AS_JSON) {
  console.log(JSON.stringify({ root: ROOT, findings }, null, 2));
} else if (findings.length === 0) {
  console.log(`check-secrets: no findings (scanned ${ROOT})`);
} else {
  console.log(`check-secrets: ${findings.length} finding(s)`);
  for (const f of findings) {
    console.log(`  ${f.severity.toUpperCase()}  ${f.file}:${f.line}  ${f.rule}`);
  }
}

process.exit(findings.length === 0 ? 0 : 1);

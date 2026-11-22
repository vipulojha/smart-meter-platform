import { describe, it, expect } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCANNER = fileURLToPath(new URL('./check-secrets.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('..', import.meta.url));

function runScanner(root) {
  try {
    const stdout = execFileSync('node', [SCANNER, '--root', root, '--json'], { encoding: 'utf8' });
    return { code: 0, result: JSON.parse(stdout) };
  } catch (err) {
    return { code: err.status ?? 1, result: JSON.parse(err.stdout || '{"findings":[]}') };
  }
}

function withTempDir(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-secrets-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('check-secrets', () => {
  it('reports a hardcoded password with the file path and line number', () => {
    withTempDir((dir) => {
      fs.writeFileSync(
        path.join(dir, 'app.js'),
        ["const config = {", "  password: 'S3cret-Value-9',", "};", ""].join('\n'),
      );
      const { code, result } = runScanner(dir);
      expect(code).toBe(1);
      const finding = result.findings.find((f) => f.rule === 'hardcoded-password');
      expect(finding).toBeDefined();
      expect(finding.file).toBe('app.js');
      expect(finding.line).toBe(2);
    });
  });

  it('passes a directory with no secrets', () => {
    withTempDir((dir) => {
      fs.writeFileSync(
        path.join(dir, 'app.js'),
        ["const password = process.env.APP_PASSWORD;", "const url = 'https://example.com';", ""].join('\n'),
      );
      const { code, result } = runScanner(dir);
      expect(result.findings).toEqual([]);
      expect(code).toBe(0);
    });
  });

  it('never prints the matched value', () => {
    withTempDir((dir) => {
      fs.writeFileSync(path.join(dir, 'app.js'), "const password = 'S3cret-Value-9';\n");
      const run = spawnSync('node', [SCANNER, '--root', dir], { encoding: 'utf8' });
      expect(run.status).toBe(1);
      expect(run.stdout).not.toContain('S3cret-Value-9');
      expect(run.stderr).not.toContain('S3cret-Value-9');
    });
  });

  it('keeps the repository itself free of findings', () => {
    const { code, result } = runScanner(REPO);
    expect(result.findings).toEqual([]);
    expect(code).toBe(0);
  });
});

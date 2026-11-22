// Developer tool: assembles the portable application folder for TESTING.
// It does not create a ZIP and must not be used to publish a release.
//
//   node portable/tools/stage-portable.mjs --out <empty folder> \
//     --node-zip <node-v26.13.1-win-x64.zip> --mongo-zip <mongodb-windows-x86_64-8.0.38.zip>
//
// Prerequisites: `npm ci` and `npm run build` in the repository root.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORTABLE = path.join(REPO, 'portable');
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');

function args() {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i += 2) out[list[i].replace(/^--/, '')] = list[i + 1];
  for (const key of ['out', 'node-zip', 'mongo-zip']) {
    if (!out[key]) throw new Error(`Missing --${key}`);
  }
  return out;
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function verifyArchive(file, expected, label) {
  const actual = sha256(file);
  if (actual !== expected) throw new Error(`${label} archive SHA-256 mismatch: ${actual}`);
}

function extract(zip, dest) {
  fs.mkdirSync(dest, { recursive: true });
  // tar.exe reads its arguments in the ANSI code page, so non-ASCII folder names would be mangled: it runs inside dest
  // with a relative archive path instead. shortcut: an archive on another drive still gets an absolute path.
  execFileSync(path.join(SYSTEM32, 'tar.exe'), ['-xf', path.relative(dest, zip)], { cwd: dest, stdio: 'inherit' });
  const [top] = fs.readdirSync(dest);
  return path.join(dest, top);
}

function copy(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

/** Server source: JavaScript only, without tests, fixtures, Python helpers or tool state. */
function copyServerSource(from, to) {
  const skipDirs = new Set(['test', 'uploads', '.mimosa', '__pycache__']);
  // seedAdmin.js stays: server.js imports it (packaged mode rejects ADMIN_SEED, so it never seeds).
  const skipFiles = new Set(['generateResetLink.js']);
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) copyServerSource(source, path.join(to, entry.name));
    } else if (entry.name.endsWith('.js') && !entry.name.endsWith('.test.js') && !skipFiles.has(entry.name)) {
      copy(source, path.join(to, entry.name));
    }
  }
}

/**
 * Installed package folders of a workspace's production dependency tree, relative to the repository
 * (node_modules\x, or <workspace>\node_modules\x when npm could not hoist it).
 */
function productionPackages(workspace) {
  // npm.cmd needs a shell on Windows; the arguments are fixed strings.
  const listing = execFileSync('npm', ['ls', '--omit=dev', '--workspace', workspace, '--parseable', '--all'], {
    cwd: REPO, encoding: 'utf8', shell: true,
  });
  // The first line is the repository root. npm masks UUID-like path segments as "***", so paths are cut
  // relative to that line rather than compared with the real repository path.
  const [root, ...dirs] = listing.split(/\r?\n/).filter(Boolean);
  const packages = dirs.map((dir) => dir.slice(root.length + 1)).filter((relative) => !relative.includes('@smart-meter-platform'));
  const outside = packages.find((relative) => !/^((client|server)[\\/])?node_modules[\\/]/.test(relative));
  if (outside) throw new Error(`Unexpected package location from npm ls: ${outside}`);
  return packages;
}

/** One text file with name, version, licence and full licence text of every package. */
function writeLicenseInventory(workspace, file) {
  const parts = [];
  const seen = new Set();
  for (const relative of productionPackages(workspace)) {
    const dir = path.join(REPO, relative);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    const id = `${pkg.name}@${pkg.version}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const licenseFile = fs.readdirSync(dir).find((name) => /^(licen[cs]e|copying|notice)/i.test(name));
    // Packages without a licence file: texts collected from upstream, with their source, in portable/licenses/upstream.
    const upstream = path.join(PORTABLE, 'licenses', 'upstream', `${id}.txt`);
    let text = licenseFile ? fs.readFileSync(path.join(dir, licenseFile), 'utf8').trim()
      : fs.existsSync(upstream) ? fs.readFileSync(upstream, 'utf8').trim()
        : '(no licence text in the package or upstream; only the licence field above is declared)';
    // victory-vendor bundles d3 modules, each with its own licence under lib-vendor/<module>/LICENSE.
    const vendorDir = path.join(dir, 'lib-vendor');
    for (const name of fs.existsSync(vendorDir) ? fs.readdirSync(vendorDir).sort() : []) {
      const file = path.join(vendorDir, name, 'LICENSE');
      if (fs.existsSync(file)) text += `\n\n--- bundled module ${name} (lib-vendor/${name}/LICENSE) ---\n${fs.readFileSync(file, 'utf8').trim()}`;
    }
    // Older packages use a "licenses" array; png-js declares neither (its LICENSE file is MIT).
    const raw = pkg.license ?? pkg.licenses;
    const declared = Array.isArray(raw) ? raw.map((entry) => entry.type ?? entry).join(' OR ') : raw?.type ?? raw;
    const license = typeof declared === 'string' ? declared : '(not declared in package.json; see the licence text below)';
    parts.push(`${'='.repeat(78)}\n${id}\nLicence: ${license}\n${'='.repeat(78)}\n${text}\n`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, parts.sort().join('\n'));
  return seen.size;
}

/** Production dependencies of the server workspace, copied from the npm-installed tree. */
function copyServerDependencies(dest) {
  let count = 0;
  for (const relative of productionPackages('server')) {
    const dir = path.join(REPO, relative);
    // Hoisted (node_modules\x) and server-local (server\node_modules\x) packages both belong in app\server\node_modules.
    const target = path.join(dest, relative.replace(/^(server[\\/])?node_modules[\\/]/, ''));
    if (fs.existsSync(target)) throw new Error(`Two installed versions map to ${target}; flattening would lose one.`);
    fs.mkdirSync(target, { recursive: true });
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue; // nested packages are listed separately
      fs.cpSync(path.join(dir, entry.name), path.join(target, entry.name), { recursive: true, dereference: true });
    }
    count += 1;
  }
  return count;
}

function main() {
  const options = args();
  const out = path.resolve(options.out);
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error(`Output folder is not empty: ${out}`);
  const sources = JSON.parse(fs.readFileSync(path.join(PORTABLE, 'config', 'runtime-sources.json'), 'utf8'));
  verifyArchive(options['node-zip'], sources.node.sha256, 'Node.js');
  verifyArchive(options['mongo-zip'], sources.mongodb.sha256, 'MongoDB');
  const clientDist = path.join(REPO, 'client', 'dist', 'index.html');
  if (!fs.existsSync(clientDist)) throw new Error('Run "npm run build" first.');

  const work = `${out}.extract`;
  fs.rmSync(work, { recursive: true, force: true });
  const nodeDir = extract(options['node-zip'], path.join(work, 'node'));
  const mongoDir = extract(options['mongo-zip'], path.join(work, 'mongodb'));

  // Runtimes: only the executables needed, plus their licence files.
  copy(path.join(nodeDir, 'node.exe'), path.join(out, 'runtime', 'node', 'node.exe'));
  copy(path.join(nodeDir, 'LICENSE'), path.join(out, 'runtime', 'node', 'LICENSE'));
  copy(path.join(mongoDir, 'bin', 'mongod.exe'), path.join(out, 'runtime', 'mongodb', 'bin', 'mongod.exe'));
  for (const name of fs.readdirSync(mongoDir)) {
    if (/^(LICENSE|MPL|THIRD-PARTY|README)/i.test(name)) copy(path.join(mongoDir, name), path.join(out, 'runtime', 'mongodb', name));
  }

  // Application.
  copy(path.join(REPO, 'server', 'package.json'), path.join(out, 'app', 'server', 'package.json'));
  copyServerSource(path.join(REPO, 'server', 'src'), path.join(out, 'app', 'server', 'src'));
  const packages = copyServerDependencies(path.join(out, 'app', 'server', 'node_modules'));
  if (packages === 0) throw new Error('No server production packages were found. Run "npm ci" in the repository root first.');
  copy(path.join(REPO, 'client', 'dist'), path.join(out, 'app', 'client', 'dist'));
  // server/src/services/reporting/exportPresentation.js imports this shared client module by relative path.
  copy(path.join(REPO, 'client', 'src', 'utils', 'dashboardPrioritizer.js'), path.join(out, 'app', 'client', 'src', 'utils', 'dashboardPrioritizer.js'));

  // Launcher scripts (tests excluded) and supervisor-facing files.
  for (const name of fs.readdirSync(path.join(PORTABLE, 'scripts'))) {
    if (/\.(mjs|cmd)$/.test(name) && !name.includes('.test.')) copy(path.join(PORTABLE, 'scripts', name), path.join(out, 'scripts', name));
  }
  for (const name of fs.readdirSync(PORTABLE)) {
    if (/\.(bat|txt)$/i.test(name)) copy(path.join(PORTABLE, name), path.join(out, name));
  }
  for (const name of ['PORTABLE-INSTALLATION.md', 'PORTABLE-USER-GUIDE.md', 'PORTABLE-BACKUP-RESTORE.md', 'PORTABLE-TROUBLESHOOTING.md']) {
    copy(path.join(REPO, 'docs', name), path.join(out, 'docs', name));
  }
  copy(path.join(PORTABLE, 'licenses'), path.join(out, 'licenses'));
  copy(path.join(REPO, 'client', 'src', 'assets', 'fonts', 'LICENSES'), path.join(out, 'licenses', 'fonts'));
  writeLicenseInventory('server', path.join(out, 'licenses', 'npm-server-licenses.txt'));
  writeLicenseInventory('client', path.join(out, 'licenses', 'npm-client-licenses.txt'));

  // Integrity manifest computed from the staged files themselves.
  const appVersion = fs.readFileSync(path.join(PORTABLE, 'VERSION.txt'), 'utf8').trim();
  const nodeHash = sha256(path.join(out, 'runtime', 'node', 'node.exe'));
  const manifest = {
    appVersion,
    node: { version: sources.node.version, sha256: nodeHash },
    mongod: { version: sources.mongodb.version, sha256: sha256(path.join(out, 'runtime', 'mongodb', 'bin', 'mongod.exe')) },
    stagedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.join(out, 'config'), { recursive: true });
  fs.writeFileSync(path.join(out, 'config', 'runtime-manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  fs.writeFileSync(path.join(out, 'runtime', 'node', 'node.exe.sha256'), `${nodeHash}\r\n`);
  fs.rmSync(work, { recursive: true, force: true });
  console.log(`Staged ${out} (app ${appVersion}, ${packages} server packages).`);
}

main();

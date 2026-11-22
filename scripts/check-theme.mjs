#!/usr/bin/env node
/**
 * Build-time theme verification.
 *
 * Compiles the production Tailwind stylesheet and checks that:
 *   - every theme token exists in both the light and the dark theme
 *   - every themed colour can be used with an opacity modifier
 *   - the utilities that used to be dropped now generate CSS
 *   - no utility from a plugin that is not installed is used
 *   - every semantic colour pair meets WCAG 2.2 AA in both themes
 *
 * Run with: npm run check:theme
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { findPaletteBlocks, parseThemeBlocks, toHex, contrastRatio, contrastOnTint } = await import(
  pathToFileURL(path.join(REPO, 'client/src/utils/themeChecks.js')).href
);
const {
  SEMANTIC_PAIRS, REQUIRED_TOKENS, REQUIRED_COLOUR_KEYS, FORBIDDEN_UTILITIES,
  SUPPORTED_SHADOWS, REQUIRED_GENERATED_UTILITIES,
} = await import(pathToFileURL(path.join(REPO, 'client/src/utils/themeContract.js')).href);

/**
 * Reads the two theme blocks out of the stylesheet. The light block is the
 * default one, the dark block is the data-theme selector.
 */
function readThemeTokens(css) {
  const blocks = parseThemeBlocks(css);
  const light = new Map();
  const dark = new Map();
  for (const [selector, variables] of blocks) {
    if (!variables.has('--surface')) continue;
    const target = selector.includes('dark') ? dark : light;
    for (const [name, value] of variables) target.set(name, value);
  }
  return { light, dark };
}

const failures = [];
const fail = (message) => failures.push(message);

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'theme-check-'));
try {
  // The content globs in the Tailwind config are relative to the client
  // directory, so the stylesheet has to be compiled from there.
  execFileSync(process.execPath, [
    '../node_modules/tailwindcss/lib/cli.js',
    '-c', 'tailwind.config.js',
    '-i', 'src/index.css',
    '-o', path.join(outDir, 'out.css'),
  ], { cwd: path.join(REPO, 'client'), stdio: 'pipe' });

  const css = fs.readFileSync(path.join(outDir, 'out.css'), 'utf8');
  const source = fs.readFileSync(path.join(REPO, 'client/src/index.css'), 'utf8');
  const config = fs.readFileSync(path.join(REPO, 'client/tailwind.config.js'), 'utf8');

  // --- 1. The theme tokens exist in both themes ------------------------------
  const tokenBlocks = readThemeTokens(source);

  for (const token of REQUIRED_TOKENS) {
    for (const theme of ['light', 'dark']) {
      if (!tokenBlocks[theme]?.has(token)) fail(`${theme} theme is missing the token ${token}`);
    }
  }

  const lightNames = [...(tokenBlocks.light?.keys() ?? [])];
  const darkNames = [...(tokenBlocks.dark?.keys() ?? [])];
  for (const name of lightNames) {
    if (!darkNames.includes(name)) fail(`the dark theme is missing ${name}`);
  }
  for (const name of darkNames) {
    if (!lightNames.includes(name)) fail(`the light theme is missing ${name}`);
  }

  // --- 2. Every themed colour supports an opacity modifier -------------------
  const colourBlock = config.match(/colors:\s*\{([\s\S]*?)\n      \},/)?.[1] ?? '';
  const colourEntries = [...colourBlock.matchAll(/'([^']+)':\s*'([^']+)'|([a-z-]+):\s*'([^']+)'/g)]
    .map((match) => [match[1] ?? match[3], match[2] ?? match[4]]);
  for (const [name, value] of colourEntries) {
    if (!value.includes('<alpha-value>')) {
      fail(`the colour ${name} is defined as ${value}; an opacity modifier would be dropped`);
    }
  }
  for (const key of REQUIRED_COLOUR_KEYS) {
    if (!colourEntries.some(([name]) => name === key)) fail(`the colour ${key} is not mapped into Tailwind`);
  }

  // --- 3. The utilities that used to be dropped now generate CSS -------------
  // Tailwind escapes these characters in a class selector.
  const ESCAPED = {
    '/': '\\/', ':': '\\:', '.': '\\.', '[': '\\[', ']': '\\]', '(': '\\(', ')': '\\)',
    '%': '\\%', '#': '\\#', ',': '\\,', '&': '\\&', '!': '\\!', '>': '\\>', '<': '\\<',
    '=': '\\=', '@': '\\@',
  };
  const escapeClass = (name) => name.split('').map((character) => ESCAPED[character] ?? character).join('');

  for (const utility of REQUIRED_GENERATED_UTILITIES) {
    if (utility === 'page-enter') {
      if (!source.includes('.page-enter')) fail('the page-enter animation is not defined');
      continue;
    }
    if (!css.includes(`.${escapeClass(utility)}`)) fail(`the utility ${utility} does not generate CSS`);
  }

  // --- 4. No utility from an uninstalled plugin is used ----------------------
  const sourceFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.jsx$/.test(entry.name)) sourceFiles.push(full);
    }
  };
  walk(path.join(REPO, 'client/src'));

  for (const file of sourceFiles) {
    const text = fs.readFileSync(file, 'utf8');
    const relative = path.relative(REPO, file);
    for (const forbidden of FORBIDDEN_UTILITIES) {
      const pattern = new RegExp(`(?<![\\w-])${forbidden.replace(/[-[\]{}()*+?.\\^$|]/g, '\\$&')}(?![\\w-])`);
      if (pattern.test(text)) fail(`${relative} uses ${forbidden}, which comes from a plugin that is not installed`);
    }
    for (const match of text.matchAll(/(?<![\\w-])shadow-([a-z0-9-]+)(?![\\w-])/g)) {
      if (!SUPPORTED_SHADOWS.includes(match[1])) {
        fail(`${relative} uses shadow-${match[1]}, which is not a supported shadow`);
      }
    }
  }

  // --- 5. Semantic colour pairs meet WCAG 2.2 AA ----------------------------
  const { light, dark } = findPaletteBlocks(css);
  const resolved = {
    light: {
      daisyui: (name) => toHex(light.get(name)),
      token: (name) => toHex(tokenBlocks.light?.get(name)),
    },
    dark: {
      daisyui: (name) => toHex(dark.get(name)),
      token: (name) => toHex(tokenBlocks.dark?.get(name)),
    },
  };

  const pageOf = {
    light: toHex(light.get('--b1')) ?? '#ffffff',
    dark: toHex(dark.get('--b1')) ?? '#090e1b',
  };

  console.log('=== SEMANTIC CONTRAST ===');
  for (const pair of SEMANTIC_PAIRS) {
    for (const theme of ['light', 'dark']) {
      const fg = resolved[theme][pair.source](pair.fg);
      const bg = resolved[theme][pair.source](pair.bg);
      if (!fg || !bg) {
        fail(`${pair.id}: the ${theme} theme does not publish ${pair.fg} or ${pair.bg}`);
        continue;
      }
      const ratio = pair.alpha === undefined
        ? contrastRatio(fg, bg)
        : contrastOnTint(fg, bg, pair.alpha, pageOf[theme]);
      const ok = ratio !== null && ratio >= pair.min;
      console.log(`  ${theme.padEnd(6)} ${pair.id.padEnd(28)} ${ratio === null ? 'n/a' : `${ratio.toFixed(3)}:1`} (needs ${pair.min}:1) ${ok ? 'PASS' : 'FAIL'}`);
      if (!ok) fail(`${pair.id} in the ${theme} theme is ${ratio === null ? 'unresolved' : `${ratio.toFixed(3)}:1`}, below ${pair.min}:1`);
    }
  }

  console.log(`\n=== SUMMARY ===`);
  console.log(`  colour entries checked : ${colourEntries.length}`);
  console.log(`  tokens per theme       : ${lightNames.length}`);
  console.log(`  semantic pairs checked : ${SEMANTIC_PAIRS.length * 2}`);
  console.log(`  utilities checked     : ${REQUIRED_GENERATED_UTILITIES.length}`);
  if (failures.length) {
    console.log(`\n${failures.length} problem(s):`);
    for (const message of failures) console.log(`  FAIL ${message}`);
    process.exitCode = 1;
  } else {
    console.log('\n  all theme checks passed');
  }
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

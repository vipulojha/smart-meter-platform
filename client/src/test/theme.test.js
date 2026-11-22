// @vitest-environment node
/**
 * Theme verification.
 *
 * The same contract the build-time check enforces, expressed as a test so a
 * theme regression fails the suite rather than only the build. The build-time
 * check additionally compiles the stylesheet and confirms the utilities are
 * emitted; this test works from the source of truth and is fast.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import config from '../../tailwind.config.js';
import { contrastRatio, contrastOnTint, parseThemeBlocks, toHex } from '../utils/themeChecks.js';
import {
  DAISYUI_TOKEN_NAMES,
  FORBIDDEN_UTILITIES,
  REQUIRED_COLOUR_KEYS,
  REQUIRED_TOKENS,
  SEMANTIC_PAIRS,
  SUPPORTED_SHADOWS,
} from '../utils/themeContract.js';

const CLIENT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const css = fs.readFileSync(path.join(CLIENT, 'src/index.css'), 'utf8');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.jsx$/.test(entry.name)) out.push(full);
  }
  return out;
}

const sourceFiles = walk(path.join(CLIENT, 'src'));

function readThemeTokens() {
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

const tokens = readThemeTokens();
const daisyThemes = config.daisyui.themes;
// The theme list is ordered: the first entry is the light theme, the second the
// dark one.
const daisyIndex = { light: 0, dark: 1 };

function daisyValue(theme, variable) {
  const key = DAISYUI_TOKEN_NAMES[variable];
  // Each entry is keyed by the theme name, e.g. { light: { primary: '#004ac6' } }.
  const themeEntry = daisyThemes[daisyIndex[theme]];
  const values = themeEntry?.[theme] ?? themeEntry;
  return key ? values?.[key] : undefined;
}

describe('theme tokens', () => {
  it('publishes every required token in both the light and the dark theme', () => {
    for (const token of REQUIRED_TOKENS) {
      expect(tokens.light.has(token), `light theme is missing ${token}`).toBe(true);
      expect(tokens.dark.has(token), `dark theme is missing ${token}`).toBe(true);
    }
  });

  it('keeps the two themes in step', () => {
    expect([...tokens.light.keys()].sort()).toEqual([...tokens.dark.keys()].sort());
  });

  it('states the colour of every token as an RGB triplet, so an opacity modifier works', () => {
    for (const [name, value] of tokens.light) {
      if (name.startsWith('--shadow-')) continue;
      expect(value, `${name} should be an RGB triplet`).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
    }
  });
});

describe('tailwind colour map', () => {
  const colours = config.theme.extend.colors;

  it('maps every themed colour so it can carry an opacity modifier', () => {
    for (const [name, value] of Object.entries(colours)) {
      expect(typeof value).toBe('string');
      expect(value, `${name} must use the alpha placeholder`).toContain('<alpha-value>');
    }
  });

  it('maps every colour the application relies on', () => {
    for (const key of REQUIRED_COLOUR_KEYS) {
      expect(colours, `${key} is not mapped into Tailwind`).toHaveProperty(key);
    }
  });

  it('defines the subtle elevation scale the application uses', () => {
    expect(config.theme.extend.boxShadow.xs).toBe('var(--shadow-sm)');
    expect(config.theme.extend.boxShadow['2xs']).toBe('var(--shadow-2xs)');
  });
});

describe('source utilities', () => {
  it('uses no utility from a plugin that is not installed', () => {
    for (const file of sourceFiles) {
      const text = fs.readFileSync(file, 'utf8');
      for (const utility of FORBIDDEN_UTILITIES) {
        const pattern = new RegExp(`(?<![\\w-])${utility.replace(/[-[\]{}()*+?.\\^$|]/g, '\\$&')}(?![\\w-])`);
        expect(pattern.test(text), `${path.relative(CLIENT, file)} uses ${utility}`).toBe(false);
      }
    }
  });

  it('uses only shadow names the theme supports', () => {
    for (const file of sourceFiles) {
      const text = fs.readFileSync(file, 'utf8');
      for (const match of text.matchAll(/(?<![\\w-])shadow-([a-z0-9-]+)(?![\\w-])/g)) {
        expect(SUPPORTED_SHADOWS, `${path.relative(CLIENT, file)} uses shadow-${match[1]}`).toContain(match[1]);
      }
    }
  });

  it('paints a banner with the semantic colour, not the content colour', () => {
    for (const file of sourceFiles) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text, `${path.relative(CLIENT, file)} uses a content colour as its own foreground`).not.toMatch(/text-(error|success|warning)-content dark:text-/);
    }
  });
});

describe('semantic contrast', () => {
  const pageOf = { light: '#ffffff', dark: '#090e1b' };

  for (const pair of SEMANTIC_PAIRS) {
    for (const theme of ['light', 'dark']) {
      it(`${pair.id} is readable in the ${theme} theme`, () => {
        const resolve = pair.source === 'daisyui'
          ? (name) => toHex(daisyValue(theme, name))
          : (name) => toHex(tokens[theme].get(name));
        const foreground = resolve(pair.fg);
        const background = resolve(pair.bg);
        expect(foreground, `${pair.fg} is not published in the ${theme} theme`).toBeTruthy();
        expect(background, `${pair.bg} is not published in the ${theme} theme`).toBeTruthy();

        const ratio = pair.alpha === undefined
          ? contrastRatio(foreground, background)
          : contrastOnTint(foreground, background, pair.alpha, pageOf[theme]);
        expect(ratio, `${pair.id} (${theme}) is ${ratio?.toFixed(2)}:1`).not.toBeNull();
        expect(ratio, `${pair.id} (${theme}) is ${ratio?.toFixed(2)}:1, needs ${pair.min}:1`).toBeGreaterThanOrEqual(pair.min);
      });
    }
  }
});

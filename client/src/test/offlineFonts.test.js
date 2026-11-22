// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';

const CLIENT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FONTS_DIR = path.join(CLIENT_ROOT, 'src', 'assets', 'fonts');
const read = (file) => fs.readFileSync(file, 'utf8');

describe('offline fonts and icons', () => {
  test('the page loads no stylesheet or font from the network', () => {
    const html = read(path.join(CLIENT_ROOT, 'index.html'));
    expect(html).not.toMatch(/fonts\.googleapis\.com|fonts\.gstatic\.com/);
    expect(html).not.toMatch(/<link[^>]+href="https?:/);
    expect(read(path.join(CLIENT_ROOT, 'src', 'main.jsx'))).toContain("import './assets/fonts/fonts.css';");
  });

  test('every @font-face source is a bundled woff2 file', () => {
    const css = read(path.join(FONTS_DIR, 'fonts.css'));
    expect(css).not.toMatch(/https?:\/\//);
    const urls = [...css.matchAll(/url\(([^)]+)\)/g)].map((match) => match[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of new Set(urls)) {
      const file = path.join(FONTS_DIR, url);
      expect(fs.existsSync(file), url).toBe(true);
      expect(fs.readFileSync(file).subarray(0, 4).toString('latin1'), url).toBe('wOF2');
    }
  });

  test('Inter, JetBrains Mono and Material Symbols are all declared, and icons render as ligatures', () => {
    const css = read(path.join(FONTS_DIR, 'fonts.css'));
    for (const family of ['Inter', 'JetBrains Mono', 'Material Symbols Outlined']) {
      expect(css).toContain(`font-family: '${family}'`);
    }
    expect(css).toMatch(/\.material-symbols-outlined \{[^}]*-webkit-font-feature-settings: 'liga'/);
  });

  test('the font licenses ship with the files', () => {
    const licenses = fs.readdirSync(path.join(FONTS_DIR, 'LICENSES'));
    expect(licenses).toEqual(expect.arrayContaining(['Inter-OFL.txt', 'JetBrainsMono-OFL.txt', 'MaterialSymbols-Apache-2.0.txt']));
    expect(read(path.join(FONTS_DIR, 'LICENSES', 'Inter-OFL.txt'))).toContain('SIL Open Font License, Version 1.1');
    expect(read(path.join(FONTS_DIR, 'LICENSES', 'MaterialSymbols-Apache-2.0.txt'))).toContain('Apache License');
  });
});

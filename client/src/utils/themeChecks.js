/**
 * Theme verification helpers.
 *
 * Pure functions shared by the build-time theme check and the theme test. They
 * parse the compiled stylesheet, resolve every colour to sRGB, and measure
 * WCAG 2.2 contrast ratios, so a theme change can be checked without a
 * browser and without guessing.
 */

/** Converts a hex colour to an sRGB triple. */
export function hexToRgb(hex) {
  const value = String(hex).trim().replace('#', '');
  const full = value.length === 3 ? value.split('').map((c) => c + c).join('') : value;
  if (full.length !== 6 || !/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((index) => parseInt(full.slice(index, index + 2), 16));
}

/** Converts an sRGB triple to a hex colour. */
export function rgbToHex(rgb) {
  return `#${rgb.map((channel) => Math.max(0, Math.min(255, Math.round(channel))).toString(16).padStart(2, '0')).join('')}`;
}

function gammaToLinear(value) {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function linearToGamma(value) {
  const s = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(1, s)) * 255;
}

/**
 * Converts an OKLCH colour to sRGB.
 *
 * DaisyUI publishes its theme as OKLCH triples, so this is how a published
 * theme value becomes a measurable colour.
 */
export function oklchToRgb(lightness, chroma, hue) {
  const h = (hue * Math.PI) / 180;
  const a = chroma * Math.cos(h);
  const b = chroma * Math.sin(h);

  const l_ = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = lightness - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;

  return [
    linearToGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Resolves any published colour value to a hex colour. */
export function toHex(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (text.startsWith('#')) return text.toLowerCase();
  if (text.startsWith('rgb')) {
    const parts = text.match(/[\d.]+/g);
    if (!parts || parts.length < 3) return null;
    return rgbToHex(parts.slice(0, 3).map(Number));
  }
  // A space separated RGB triplet, the form the theme tokens use.
  const triplet = text.match(/^(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})$/);
  if (triplet) return rgbToHex(triplet.slice(1).map(Number));
  const oklch = text.match(/^([\d.]+%?)\s+([\d.]+)\s+([\d.]+)$/);
  if (oklch) {
    const lightness = Number(oklch[1].replace('%', '')) / (oklch[1].includes('%') ? 100 : 1);
    return rgbToHex(oklchToRgb(lightness, Number(oklch[2]), Number(oklch[3])));
  }
  return null;
}

/** The WCAG relative luminance of a hex colour. */
export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const [r, g, b] = rgb.map(gammaToLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The WCAG contrast ratio between two hex colours. */
export function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  if (a === null || b === null) return null;
  const [high, low] = a > b ? [a, b] : [b, a];
  return (high + 0.05) / (low + 0.05);
}

/** Composites a translucent foreground over an opaque background. */
export function blend(foreground, background, alpha) {
  const fg = hexToRgb(foreground);
  const bg = hexToRgb(background);
  if (!fg || !bg) return null;
  return rgbToHex(fg.map((channel, index) => channel * alpha + bg[index] * (1 - alpha)));
}

/**
 * The contrast ratio of a foreground colour against a translucent background
 * tint, which is how the alert banners are painted.
 */
export function contrastOnTint(foreground, tintColour, alpha, pageBackground) {
  const background = blend(tintColour, pageBackground, alpha);
  if (!background) return null;
  return contrastRatio(foreground, background);
}

/**
 * Reads every CSS custom property out of a stylesheet, grouped by the theme
 * block it belongs to.
 */
export function parseThemeBlocks(css) {
  const blocks = new Map();
  const blockPattern = /([^{}]+)\{([^{}]*)\}/g;
  for (const match of css.matchAll(blockPattern)) {
    const selector = match[1].trim().split('\n').pop().trim();
    const body = match[2];
    if (!body.includes('--')) continue;
    const variables = new Map();
    for (const variable of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
      variables.set(variable[1], variable[2].trim());
    }
    if (!variables.size) continue;
    blocks.set(selector, variables);
  }
  return blocks;
}

/** The theme blocks that carry the DaisyUI palette variables. */
export function findPaletteBlocks(css) {
  const blocks = parseThemeBlocks(css);
  const light = new Map();
  const dark = new Map();
  for (const [selector, variables] of blocks) {
    if (!variables.has('--p')) continue;
    const isDark = selector.includes('dark');
    const target = isDark ? dark : light;
    for (const [name, value] of variables) if (!target.has(name)) target.set(name, value);
  }
  return { light, dark };
}

/** WCAG 2.2 AA thresholds. */
export const CONTRAST = {
  normalText: 4.5,
  largeText: 3,
  nonText: 3,
};

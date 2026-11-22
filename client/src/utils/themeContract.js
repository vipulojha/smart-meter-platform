/**
 * The DaisyUI theme tokens, mapped from the published CSS variable name to the
 * theme key it comes from.
 */
export const DAISYUI_TOKEN_NAMES = {
  '--p': 'primary', '--pc': 'primary-content',
  '--s': 'secondary', '--sc': 'secondary-content',
  '--a': 'accent', '--ac': 'accent-content',
  '--n': 'neutral', '--nc': 'neutral-content',
  '--b1': 'base-100', '--b2': 'base-200', '--b3': 'base-300', '--bc': 'base-content',
  '--in': 'info', '--inc': 'info-content',
  '--su': 'success', '--suc': 'success-content',
  '--wa': 'warning', '--wac': 'warning-content',
  '--er': 'error', '--erc': 'error-content',
};

/**
 * Semantic colour pairs that must stay readable.
 *
 * Each pair names the foreground, the surface it sits on, and the opacity of
 * that surface. The thresholds are WCAG 2.2 AA: 4.5:1 for normal text and 3:1
 * for large text and meaningful boundaries.
 */
export const SEMANTIC_PAIRS = [
  // The alert banners paint a 10% tint and use the semantic colour as text.
  { id: 'error-banner', source: 'daisyui', fg: '--er', bg: '--er', alpha: 0.1, min: 4.5 },
  { id: 'success-banner', source: 'daisyui', fg: '--su', bg: '--su', alpha: 0.1, min: 4.5 },
  { id: 'warning-banner', source: 'daisyui', fg: '--wa', bg: '--wa', alpha: 0.1, min: 4.5 },
  // Solid surfaces take the matching content colour.
  { id: 'primary-button-label', source: 'daisyui', fg: '--pc', bg: '--p', min: 4.5 },
  { id: 'error-button-label', source: 'daisyui', fg: '--erc', bg: '--er', min: 4.5 },
  { id: 'success-chip-label', source: 'daisyui', fg: '--suc', bg: '--su', min: 4.5 },
  { id: 'primary-container-label', source: 'daisyui', fg: '--pc', bg: '--p', min: 4.5 },
  // The custom theme tokens on their own surfaces.
  { id: 'body-text', source: 'token', fg: '--on-surface', bg: '--surface', min: 4.5 },
  { id: 'secondary-text', source: 'token', fg: '--on-surface-variant', bg: '--surface', min: 4.5 },
  { id: 'outline-text', source: 'token', fg: '--outline', bg: '--surface', min: 4.5 },
  { id: 'accent-link', source: 'token', fg: '--accent', bg: '--surface', min: 4.5 },
  { id: 'accent-hover-link', source: 'token', fg: '--accent-hover', bg: '--surface', min: 4.5 },
  { id: 'error-text', source: 'token', fg: '--error', bg: '--surface', min: 4.5 },
  { id: 'success-text', source: 'token', fg: '--success', bg: '--surface', min: 4.5 },
  { id: 'warning-text', source: 'token', fg: '--warning', bg: '--surface', min: 4.5 },
  { id: 'on-primary-container', source: 'token', fg: '--on-primary-container', bg: '--primary-container', min: 4.5 },
  { id: 'on-secondary-container', source: 'token', fg: '--on-secondary-container', bg: '--secondary-container', min: 4.5 },
  { id: 'on-tertiary-container', source: 'token', fg: '--on-tertiary-container', bg: '--tertiary-container', min: 4.5 },
  { id: 'on-error-container', source: 'token', fg: '--on-error-container', bg: '--error-container', min: 4.5 },
  // A decorative card boundary. It must be visible against the card surface,
  // but it is not a control boundary, so the non-text threshold does not apply.
  { id: 'card-border (decorative)', source: 'token', fg: '--outline-variant', bg: '--surface-container-lowest', min: 1.5 },
];

/**
 * The theme tokens that must exist in both the light and the dark theme.
 */
export const REQUIRED_TOKENS = [
  '--background', '--foreground', '--surface', '--surface-dim', '--surface-bright',
  '--surface-container-lowest', '--surface-container-low', '--surface-container',
  '--surface-container-high', '--surface-container-highest',
  '--on-surface', '--on-surface-variant', '--outline', '--outline-variant',
  '--primary', '--primary-container', '--on-primary', '--on-primary-container',
  '--secondary', '--secondary-container', '--on-secondary-container',
  '--tertiary', '--tertiary-container', '--on-tertiary-container', '--tertiary-fixed',
  '--error', '--error-container', '--on-error', '--on-error-container',
  '--accent', '--accent-hover', '--accent-subdued',
  '--success', '--warning', '--info',
  '--shadow-2xs', '--shadow-sm', '--shadow-md', '--shadow-lg',
];

/**
 * The Tailwind colour map keys that must exist, so every themed surface and
 * foreground can be used with an opacity modifier.
 */
export const REQUIRED_COLOUR_KEYS = [
  'surface', 'surface-dim', 'surface-bright',
  'surface-container-lowest', 'surface-container-low', 'surface-container',
  'surface-container-high', 'surface-container-highest',
  'on-surface', 'on-surface-variant', 'outline', 'outline-variant',
  'primary-container', 'on-primary', 'on-primary-container',
  'secondary-container', 'on-secondary-container',
  'tertiary', 'tertiary-container', 'on-tertiary-container', 'tertiary-fixed',
  'error-container', 'on-error-container',
  'accent-hover',
];

/**
 * Utilities that must not be used, because they come from a plugin that is not
 * installed and would silently produce no CSS.
 */
export const FORBIDDEN_UTILITIES = ['animate-in', 'fade-in', 'zoom-in-95', 'slide-in-from-top', 'duration-1000'];

/**
 * The shadow names the project supports. The first group is Tailwind's own
 * scale, the second is the project's two step subtle elevation scale.
 */
export const SUPPORTED_SHADOWS = ['sm', 'md', 'lg', 'xl', '2xl', 'inner', 'none', 'xs', '2xs'];

/** Utilities that must generate CSS, because they were silently dropped before. */
export const REQUIRED_GENERATED_UTILITIES = [
  'border-outline-variant/30',
  'border-outline-variant/20',
  'border-outline-variant/40',
  'bg-surface-container-low/40',
  'bg-surface-container-low/50',
  'text-on-surface-variant/60',
  'divide-outline-variant/20',
  'bg-surface/95',
  'bg-surface-container-lowest/90',
  'bg-outline-variant/40',
  'bg-secondary-container/70',
  'text-accent-hover',
  'shadow-xs',
  'shadow-2xs',
  'page-enter',
];

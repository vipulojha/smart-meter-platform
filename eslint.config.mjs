// Lints the portable launcher (portable/**/*.mjs). The client and server keep their own configs,
// which ESLint picks first because their lint scripts run inside those folders.
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';

export default [
  {
    ignores: ['client/**', 'server/**', 'node_modules/**', '**/runtime/**', '**/*.partial/**'],
  },
  {
    ...js.configs.recommended,
    files: ['portable/**/*.mjs'],
  },
  {
    files: ['portable/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        process: 'readonly',
        console: 'readonly',
        Buffer: 'readonly',
        URL: 'readonly',
        fetch: 'readonly',
        AbortSignal: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
        setInterval: 'readonly',
        clearInterval: 'readonly',
      },
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  prettier,
];

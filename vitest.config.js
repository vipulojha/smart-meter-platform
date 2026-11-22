import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom'],
  },
  test: {
    globals: true,
    environment: 'node',
    setupFiles: ['./client/src/test/setup.js'],
    include: ['server/src/**/*.test.js', 'client/src/**/*.test.{js,jsx}', 'scripts/**/*.test.js', 'portable/**/*.test.mjs'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      exclude: ['coverage/**', 'dist/**', 'node_modules/**'],
    },
  },
});

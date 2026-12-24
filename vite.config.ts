import { defineConfig } from 'vite';

// GitHub Pages serves this repo under https://yezun.de/pixelpet/ (same origin as the shared account page).
export default defineConfig({
  base: '/pixelpet/',
  // (css: a test reads the colours in tokens.css)
  test: { environment: 'node', css: true },
} as Parameters<typeof defineConfig>[0]);

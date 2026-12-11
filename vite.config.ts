import { defineConfig } from 'vite';

// GitHub Pages serves this repo under https://yezun.de/pixelpet/ (same origin as the shared account page).
export default defineConfig({
  base: '/pixelpet/',
  test: { environment: 'node' },
} as Parameters<typeof defineConfig>[0]);

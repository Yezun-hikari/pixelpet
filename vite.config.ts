import { defineConfig } from 'vite';

// GitHub Pages serves this repo under https://yezun.de/tamagotchi/ (same origin as the shared account page).
export default defineConfig({
  base: '/tamagotchi/',
  test: { environment: 'node' },
} as Parameters<typeof defineConfig>[0]);

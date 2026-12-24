import { expect, test } from 'vitest';
import html from '../../index.html?raw';
import manifestText from '../../public/manifest.webmanifest?raw';
import tokens from '../styles/tokens.css?raw';
import { colorHex } from './colorhex.ts';

test('computed colours become #rrggbb', () => {
  expect(colorHex('rgb(125, 196, 184)')).toBe('#7dc4b8');
  expect(colorHex('color(srgb 0.5 0 1.0001)')).toBe('#8000ff');
  expect(colorHex('color(srgb 1e-7 0.2 0.4 / 0.5)')).toBe('#003366');
  expect(colorHex('oklch(0.5 0.1 20)')).toBeNull();
});

test('index.html knows the wall of every shell', () => {
  const walls = Object.fromEntries([...tokens.matchAll(/\[data-shell='(\w+)'\] \{[^}]*--wall: (#\w+);/g)].map((m) => [m[1], m[2]]));
  const early = /var walls = \{([^}]*)\}/.exec(html)![1];
  expect(Object.keys(walls)).toHaveLength(7);
  expect(Object.fromEntries([...early.matchAll(/(\w+): '(#\w+)'/g)].map((m) => [m[1], m[2]]))).toEqual(walls);
});

test('the navigation bar of the installed app has the colour of the tab bar at night', () => {
  const night = /:root:where\(\[data-time='night'\]\) \{[^}]*--wood-dark: (#\w+);/.exec(tokens)![1];
  const manifest = JSON.parse(manifestText);
  expect(manifest.theme_color).toBe(night);
  expect(manifest.background_color).toBe(manifest.theme_color);
});

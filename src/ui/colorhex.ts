/** A computed CSS colour – rgb(…) or, where colours were mixed, color(srgb …) – as #rrggbb; null for anything else. */
export function colorHex(css: string): string | null {
  const m = /^(rgba?\(|color\(srgb )([^)]+)\)$/.exec(css.trim());
  if (!m) return null;
  const n = (m[2].match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).slice(0, 3).map(Number);
  if (n.length < 3 || n.some(Number.isNaN)) return null;
  const scale = m[1].startsWith('rgb') ? 1 : 255;
  return '#' + n.map((v) => Math.round(Math.min(255, Math.max(0, v * scale))).toString(16).padStart(2, '0')).join('');
}

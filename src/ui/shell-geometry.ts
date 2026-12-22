/**
 * Geometry of the handheld in one coordinate system (SVG user units, viewBox VIEW).
 * The outline and every part on the face (icons, LCD bezel, keys) are placed here,
 * so the whole device scales as one unit and nothing can stick out of the shell.
 */
import { H, W } from '../art/lcd.ts';

export const VIEW = { x: 0, y: -6, w: 100, h: 142 };

/** The outline: a pebble with full shoulders and nearly straight flanks, a little wider below. */
export const EGG_PATH = 'M50 7.5C69 7.5 81.5 15 88.5 38C93.5 55 97 71 97 87C97 116 78.5 134.5 50 134.5C21.5 134.5 3 116 3 87C3 71 6.5 55 11.5 38C18.5 15 31 7.5 50 7.5Z';
/** The parting line where front and back shell meet, a little inside the outline. */
export const SEAM_PATH = 'M50 10.3C67.6 10.3 79.2 17.3 85.9 39C90.8 55.7 94.2 71.3 94.2 87C94.2 114.2 76.9 131.7 50 131.7C23.1 131.7 5.8 114.2 5.8 87C5.8 71.3 9.2 55.7 14.1 39C20.8 17.3 32.4 10.3 50 10.3Z';

/** The ball chain: from the ring on the lug up and out of the picture (centre of every ball). */
export const CHAIN: [number, number][] = Array.from({ length: 60 }, (_, i) => {
  const t = i * 2.45;
  return [50 - Math.sin(t / 17) * 5 * Math.min(1, t / 14), -4.6 - t];
});

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** LCD: the screen keeps the art's aspect ratio (W:H). */
const LCD_W = 58;
const LCD_H = (LCD_W * H) / W;
const BEZEL_PAD = 3.6;
export const BEZEL: Box = { x: 50 - LCD_W / 2 - BEZEL_PAD, y: 41.3, w: LCD_W + 2 * BEZEL_PAD, h: LCD_H + 2 * BEZEL_PAD };
export const LCD: Box = { x: BEZEL.x + BEZEL_PAD, y: BEZEL.y + BEZEL_PAD, w: LCD_W, h: LCD_H };

export const WORDMARK: Box = { x: 32, y: 19, w: 36, h: 7 };
/**
 * Icon rows: the boxes are the touch areas (transparent, at least 17 × 17 units: ≥ 44 px from a 259 px wide device on,
 * e.g. landscape 640×360); their corners may reach past the egg's curve. The printed icons sit in the middle of their
 * columns; the extra units at the top of each row are padding (style.css), so the icons keep their height on the shell.
 */
export const ICONS_TOP: Box = { x: 16, y: 25, w: 68, h: 17 };
export const ICONS_BOTTOM: Box = { x: 9, y: BEZEL.y + BEZEL.h - 1.5, w: 82, h: 17 };

/** Keys: centre and radius. B sits a little lower (thumb arc). */
const KEY_Y = BEZEL.y + BEZEL.h + 24.5;
export const KEYS: Record<'a' | 'b' | 'c', { cx: number; cy: number; r: number }> = {
  a: { cx: 30, cy: KEY_Y, r: 8.2 },
  b: { cx: 50, cy: KEY_Y + 3.5, r: 8.2 },
  c: { cx: 70, cy: KEY_Y, r: 8.2 },
};

/** Touch area of each key (radius): bigger than the visible cap, neighbours just don't overlap. */
export const KEY_HIT = 10;

/** CSS for an absolutely positioned box in % of the device (which has the viewBox's aspect ratio). */
export function place(el: HTMLElement, b: Box): void {
  el.style.left = `${((b.x - VIEW.x) / VIEW.w) * 100}%`;
  el.style.top = `${((b.y - VIEW.y) / VIEW.h) * 100}%`;
  el.style.width = `${(b.w / VIEW.w) * 100}%`;
  el.style.height = `${(b.h / VIEW.h) * 100}%`;
}

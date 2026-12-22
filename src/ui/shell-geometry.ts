/**
 * Geometry of the handheld in one coordinate system (SVG user units, viewBox VIEW).
 * The egg outline and every part on the face (icons, LCD bezel, keys) are placed here,
 * so the whole device scales as one unit and nothing can stick out of the shell.
 * Half-width of the egg at height y (for reference): y 30 → 33.7, y 42 → 39.5, y 82 → 47, y 104 → 43.5, y 122 → 31.5.
 */
import { H, W } from '../art/lcd.ts';

export const VIEW = { x: 0, y: -6, w: 100, h: 142 };

/** The egg: narrow top, widest at y≈84, flat-ish bottom. */
export const EGG_PATH = 'M50 8C80 8 97 46 97 84C97 114 76 134 50 134C24 134 3 114 3 84C3 46 20 8 50 8Z';
/** The coloured face plate: follows the egg and ends in a flat arch above the keys. */
export const PLATE_PATH = 'M50 12.6C70 12.6 84.5 31 89.5 56C92.8 73 93.4 89 92 103.2C78 109 64 110.6 50 110.6S22 109 8 103.2C6.6 89 7.2 73 10.5 56C15.5 31 30 12.6 50 12.6Z';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** LCD: the screen keeps the art's aspect ratio (W:H). */
const LCD_W = 58;
const LCD_H = (LCD_W * H) / W;
const BEZEL_PAD = 4;
export const BEZEL: Box = { x: 50 - LCD_W / 2 - BEZEL_PAD, y: 42, w: LCD_W + 2 * BEZEL_PAD, h: LCD_H + 2 * BEZEL_PAD };
export const LCD: Box = { x: BEZEL.x + BEZEL_PAD, y: BEZEL.y + BEZEL_PAD, w: LCD_W, h: LCD_H };

export const WORDMARK: Box = { x: 35.5, y: 16.8, w: 29, h: 8 };
/**
 * Icon rows: the boxes are the touch areas (transparent, at least 17 × 17 units: ≥ 44 px from a 259 px wide device on,
 * e.g. landscape 640×360); their corners may reach past the egg's curve. The printed icons sit in the middle of their
 * columns; the extra units at the top of each row are padding (style.css), so the icons keep their height on the shell.
 */
export const ICONS_TOP: Box = { x: 16, y: 25, w: 68, h: 17 };
export const ICONS_BOTTOM: Box = { x: 12, y: BEZEL.y + BEZEL.h - 2.5, w: 76, h: 17 };

/** Keys: centre and radius. B sits a little lower (thumb arc). */
const KEY_Y = BEZEL.y + BEZEL.h + 23.5;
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

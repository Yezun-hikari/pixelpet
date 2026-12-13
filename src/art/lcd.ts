/**
 * A small monochrome LCD: 64×48 pixels, like a real handheld. Every pixel has three states:
 * 0 = off (a faint "ghost" pixel is still visible), 1 = on, 2 = half tone (shading, backgrounds).
 * On pixels cast a soft shadow onto the backplate, which gives the screen depth.
 */
import { FONT_H, fontGlyph, glyph, type Sprite } from './sprites.ts';

export const W = 64;
export const H = 48;

export type Font = 'big' | 'small';

export interface DrawOpts {
  flip?: boolean;
  /** Value for '#' pixels: 1 = on (default), 2 = half tone, 0 = clear. */
  value?: number;
  /** Draw everything ('#' and '+') as this value (e.g. a ghostly half-tone silhouette). */
  all?: number;
}

/** Colours of the screen. Read from CSS custom properties on the canvas, with these defaults. */
const DEFAULTS = {
  bg: '#b9c79c',
  on: '#23301f',
  half: 'rgba(35,48,31,0.40)',
  ghost: 'rgba(35,48,31,0.045)',
  shadow: 'rgba(35,48,31,0.16)',
};

/** Pixel size of a character in the font (without the 1 px gap). */
export function textWidth(s: string, font: Font = 'big'): number {
  let w = 0;
  for (const ch of s) w += (font === 'big' ? fontGlyph(ch) : glyph(ch))[0].length + 1;
  return Math.max(0, w - 1);
}

export class Lcd {
  /** Size in LCD pixels (the device screen is W×H; portraits use smaller ones). */
  readonly w: number;
  readonly h: number;
  readonly buf: Uint8Array;
  private readonly ctx: CanvasRenderingContext2D;
  private scale: number;
  private readonly canvas: HTMLCanvasElement;
  private colors = DEFAULTS;
  private colorsAt = -1e9;

  constructor(canvas: HTMLCanvasElement, scale = 6, w = W, h = H) {
    this.canvas = canvas;
    this.scale = scale;
    this.w = w;
    this.h = h;
    this.buf = new Uint8Array(w * h);
    canvas.width = w * scale;
    canvas.height = h * scale;
    this.ctx = canvas.getContext('2d')!;
  }

  clear(v = 0): void {
    this.buf.fill(v);
  }

  get(x: number, y: number): number {
    x = Math.round(x);
    y = Math.round(y);
    return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.buf[y * this.w + x];
  }

  px(x: number, y: number, v = 1): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    this.buf[y * this.w + x] = v;
  }

  /**
   * Draws a sprite: '#' = on, '+' = half tone, 'o' = clear (opaque inside of a figure), '.' = transparent.
   */
  sprite(s: Sprite, x: number, y: number, o: DrawOpts = {}): void {
    const v = o.value ?? 1;
    x = Math.round(x);
    y = Math.round(y);
    for (let r = 0; r < s.length; r++) {
      const row = s[r];
      for (let c = 0; c < row.length; c++) {
        const ch = row[c];
        if (ch === '.' || ch === ' ') continue;
        const val = o.all !== undefined ? (ch === 'o' ? -1 : o.all) : ch === '#' ? v : ch === '+' ? 2 : ch === 'o' ? 0 : -1;
        if (val < 0) continue;
        this.px(o.flip ? x + row.length - 1 - c : x + c, y + r, val);
      }
    }
  }

  /** Text in the 5×7 font (`big`, default) or the 3×5 font (`small`). Returns the width in pixels. */
  text(s: string, x: number, y: number, v = 1, font: Font = 'big'): number {
    let cx = Math.round(x);
    for (const ch of s) {
      const g = font === 'big' ? fontGlyph(ch) : glyph(ch);
      this.sprite(g, cx, y, { value: v });
      cx += g[0].length + 1;
    }
    return Math.max(0, cx - Math.round(x) - 1);
  }

  textCenter(s: string, y: number, v = 1, font: Font = 'big'): void {
    this.text(s, Math.floor((this.w - textWidth(s, font)) / 2), y, v, font);
  }

  rect(x: number, y: number, w: number, h: number, v = 1, fill = false): void {
    for (let i = 0; i < w; i++)
      for (let j = 0; j < h; j++) if (fill || i === 0 || j === 0 || i === w - 1 || j === h - 1) this.px(x + i, y + j, v);
  }

  /** A filled rectangle with cut corners (buttons, bars, bubbles). */
  round(x: number, y: number, w: number, h: number, v = 1, fill = true): void {
    for (let i = 0; i < w; i++)
      for (let j = 0; j < h; j++) {
        const corner = (i === 0 || i === w - 1) && (j === 0 || j === h - 1);
        if (corner) continue;
        if (fill || i === 0 || j === 0 || i === w - 1 || j === h - 1) this.px(x + i, y + j, v);
      }
  }

  line(x0: number, y0: number, x1: number, y1: number, v = 1): void {
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0),
      dy = -Math.abs(y1 - y0),
      sx = x0 < x1 ? 1 : -1,
      sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.px(x0, y0, v);
      if (x0 === x1 && y0 === y1) return;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y0 += sy;
      }
    }
  }

  /** Inverts a rectangle (selection bars): on ↔ off, half tone stays. */
  invert(x: number, y: number, w: number, h: number): void {
    for (let i = x; i < x + w; i++)
      for (let j = y; j < y + h; j++) {
        if (i < 0 || j < 0 || i >= this.w || j >= this.h) continue;
        const k = j * this.w + i;
        this.buf[k] = this.buf[k] === 1 ? 0 : this.buf[k] === 0 ? 1 : 2;
      }
  }

  private readColors(): typeof DEFAULTS {
    const now = Date.now();
    if (now - this.colorsAt < 1000) return this.colors;
    this.colorsAt = now;
    if (typeof getComputedStyle !== 'function') return this.colors;
    const css = getComputedStyle(this.canvas);
    const get = (k: string, d: string) => css.getPropertyValue(k).trim() || d;
    this.colors = {
      bg: get('--lcd-bg', DEFAULTS.bg),
      on: get('--lcd-on', DEFAULTS.on),
      half: get('--lcd-half', DEFAULTS.half),
      ghost: get('--lcd-off', DEFAULTS.ghost),
      shadow: get('--lcd-shadow', DEFAULTS.shadow),
    };
    return this.colors;
  }

  /**
   * Keeps the canvas resolution at a whole multiple of the LCD that matches its size on screen, so the pixel grid
   * stays crisp at any size and device pixel ratio (no uneven gaps from scaling).
   */
  private fitScale(): void {
    const el = this.canvas as HTMLCanvasElement & { clientWidth?: number };
    const cw = el.clientWidth ?? 0;
    if (!cw || typeof window === 'undefined') return;
    const p = (cw * (window.devicePixelRatio || 1)) / this.w;
    // small screens at an uneven size (friend cards on PC): nearest-neighbour would make some pixels a whole device
    // pixel wider and the 1px grid gaps would eat half of every pixel, so draw ~3× finer and let the browser smooth it down
    const smooth = p < 6 && Math.abs(p - Math.round(p)) > 0.05;
    this.canvas.style.imageRendering = smooth ? 'auto' : '';
    const want = Math.max(2, Math.min(24, smooth ? Math.ceil(p * 3) : Math.round(p)));
    if (want === this.scale) return;
    this.scale = want;
    this.canvas.width = this.w * want;
    this.canvas.height = this.h * want;
  }

  /**
   * Paints the buffer as a flat picture: solid pixels without grid gaps, shadows or ghost cells, at the fixed scale
   * the canvas was created with. For pictures on cards (shop, wardrobe, lists) where the LCD grid would look like gaps.
   */
  flushFlat(): void {
    const { ctx, scale, buf } = this;
    const c = this.readColors();
    ctx.globalAlpha = 1;
    ctx.fillStyle = c.bg;
    ctx.fillRect(0, 0, this.w * scale, this.h * scale);
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const v = buf[y * this.w + x];
        if (!v) continue;
        // flat cards have no grid to carry the half tone, so it is drawn a little stronger than on the screen
        ctx.fillStyle = c.on;
        ctx.globalAlpha = v === 1 ? 1 : 0.58;
        ctx.fillRect(x * scale, y * scale, scale, scale);
      }
    ctx.globalAlpha = 1;
  }

  /** Paints the buffer. `dark` = lights off: dark screen, the pixels glow faintly. */
  flush(dark = false): void {
    this.fitScale();
    const { ctx, scale, buf } = this;
    const c = this.readColors();
    const gap = Math.max(1, Math.round(scale / 7));
    const cell = scale - gap;
    const sh = Math.max(1, Math.round(scale / 5));
    ctx.globalAlpha = 1;
    ctx.fillStyle = dark ? c.on : c.bg;
    ctx.fillRect(0, 0, this.w * scale, this.h * scale);
    if (dark) {
      // lights off: everything is dim, the pixels are just visible
      for (let y = 0; y < this.h; y++)
        for (let x = 0; x < this.w; x++) {
          const v = buf[y * this.w + x];
          ctx.fillStyle = c.bg;
          ctx.globalAlpha = v === 1 ? 0.55 : v === 2 ? 0.22 : 0.035;
          ctx.fillRect(x * scale, y * scale, cell, cell);
        }
      ctx.globalAlpha = 1;
      return;
    }
    // soft reflection: slightly lighter at the top
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, 0, this.w * scale, Math.round((this.h * scale) / 3));
    // off pixels (ghosts) and shadows of on pixels
    ctx.fillStyle = c.ghost;
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) if (!buf[y * this.w + x]) ctx.fillRect(x * scale, y * scale, cell, cell);
    ctx.fillStyle = c.shadow;
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) if (buf[y * this.w + x] === 1) ctx.fillRect(x * scale + sh, y * scale + sh, cell, cell);
    for (let y = 0; y < this.h; y++)
      for (let x = 0; x < this.w; x++) {
        const v = buf[y * this.w + x];
        if (!v) continue;
        ctx.fillStyle = v === 1 ? c.on : c.half;
        ctx.fillRect(x * scale, y * scale, cell, cell);
      }
  }
}

/**
 * Renders a sprite into a small standalone canvas (icons, lexicon, friends).
 * '#' uses `color`, '+' the same colour at reduced opacity, 'o' the background (if given).
 */
export function spriteCanvas(s: Sprite, scale = 4, opts: { color?: string; bg?: string } = {}): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const w = Math.max(...s.map((r) => r.length));
  c.width = w * scale;
  c.height = s.length * scale;
  const ctx = c.getContext('2d')!;
  if (opts.bg) {
    ctx.fillStyle = opts.bg;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  ctx.fillStyle = opts.color ?? '#23301f';
  for (let y = 0; y < s.length; y++)
    for (let x = 0; x < s[y].length; x++) {
      const ch = s[y][x];
      if (ch !== '#' && ch !== '+') continue;
      ctx.globalAlpha = ch === '+' ? 0.4 : 1;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  ctx.globalAlpha = 1;
  c.className = 'pix';
  return c;
}

/** Line height of the big font including spacing. */
export const LINE = FONT_H + 2;

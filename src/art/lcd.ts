/** A tiny monochrome LCD: 48×32 pixels with visible pixel grid and faint "off" pixels, like a real handheld. */
import { glyph, type Sprite } from './sprites.ts';

export const W = 48;
export const H = 32;

export interface DrawOpts {
  flip?: boolean;
  /** 1 = on, 2 = faint (background), 0 = clear */
  value?: number;
}

export class Lcd {
  readonly buf = new Uint8Array(W * H);
  private readonly ctx: CanvasRenderingContext2D;
  private readonly scale: number;

  constructor(private readonly canvas: HTMLCanvasElement, scale = 8) {
    this.scale = scale;
    canvas.width = W * scale;
    canvas.height = H * scale;
    this.ctx = canvas.getContext('2d')!;
  }

  clear(v = 0): void {
    this.buf.fill(v);
  }

  px(x: number, y: number, v = 1): void {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    this.buf[y * W + x] = v;
  }

  sprite(s: Sprite, x: number, y: number, o: DrawOpts = {}): void {
    const v = o.value ?? 1;
    for (let r = 0; r < s.length; r++) {
      const row = s[r];
      for (let c = 0; c < row.length; c++) {
        if (row[c] !== '#') continue;
        this.px(o.flip ? x + row.length - 1 - c : x + c, y + r, v);
      }
    }
  }

  /** Text in the 3×5 font, 4 px per character. Returns the width. */
  text(s: string, x: number, y: number, v = 1): number {
    let cx = x;
    for (const ch of s) {
      this.sprite(glyph(ch), cx, y, { value: v });
      cx += 4;
    }
    return cx - x - 1;
  }

  textCenter(s: string, y: number, v = 1): void {
    this.text(s, Math.floor((W - (s.length * 4 - 1)) / 2), y, v);
  }

  rect(x: number, y: number, w: number, h: number, v = 1, fill = false): void {
    for (let i = 0; i < w; i++)
      for (let j = 0; j < h; j++) if (fill || i === 0 || j === 0 || i === w - 1 || j === h - 1) this.px(x + i, y + j, v);
  }

  /** Paints the buffer. `dark` inverts the screen (lights off). */
  flush(dark = false): void {
    const { ctx, scale } = this;
    const css = getComputedStyle(this.canvas);
    const bg = css.getPropertyValue('--lcd-bg').trim() || '#b9c79c';
    const on = css.getPropertyValue('--lcd-on').trim() || '#23301f';
    const ghost = css.getPropertyValue('--lcd-ghost').trim() || 'rgba(35,48,31,0.07)';
    const faint = css.getPropertyValue('--lcd-faint').trim() || 'rgba(35,48,31,0.28)';
    ctx.fillStyle = dark ? on : bg;
    ctx.fillRect(0, 0, W * scale, H * scale);
    const gap = Math.max(1, Math.round(scale / 8));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = this.buf[y * W + x];
        if (dark) ctx.fillStyle = v === 1 ? bg : v === 2 ? 'rgba(185,199,156,0.25)' : 'rgba(255,255,255,0.03)';
        else ctx.fillStyle = v === 1 ? on : v === 2 ? faint : ghost;
        ctx.fillRect(x * scale, y * scale, scale - gap, scale - gap);
      }
    }
  }
}

/** Renders a sprite into a small standalone canvas (icons, lexicon, friends). */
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
    for (let x = 0; x < s[y].length; x++) if (s[y][x] === '#') ctx.fillRect(x * scale, y * scale, scale, scale);
  c.className = 'pix';
  return c;
}

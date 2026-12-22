/**
 * Pets and things outside the LCD: the same pixel art as on the screen, but printed on the page as solid figures –
 * dark outline, light body, one mid tone, nothing around them. One LCD pixel is `--px` CSS pixels (style.css), so
 * figures next to each other always share one scale.
 */
import { H, Lcd, W } from '../art/lcd.ts';
import { drawBackground, drawPet, GROUND, petBounds, type Look } from '../art/scene.ts';
import { FOOD, PETS, silhouette, TOY, type Sprite } from '../art/sprites.ts';
import type { FormId } from '../game/types.ts';
import { h } from './dom.ts';

const INK = '#1a211a';
const BODY = '#f3f5e4';
const HALF = '#a3b088';
/** Not drawn on (Lcd values: 0 clear, 1 on, 2 half tone). */
const FREE = 3;

/** Figures are drawn for the scheme of the moment; views redraw when it changes (panel.ts). */
export const darkPage = matchMedia('(prefers-color-scheme: dark)');

function print(px: Lcd): HTMLCanvasElement {
  const { w, h: rows, buf } = px;
  // what the drawing left free is the page – unless it is closed in by the outline: then it is the body
  const seen = new Uint8Array(w * rows);
  const todo: number[] = [];
  const visit = (x: number, y: number) => {
    const i = y * w + x;
    if (x < 0 || y < 0 || x >= w || y >= rows || seen[i] || buf[i] !== FREE) return;
    seen[i] = 1;
    todo.push(i);
  };
  for (let x = 0; x < w; x++) for (const y of [0, rows - 1]) visit(x, y);
  for (let y = 0; y < rows; y++) for (const x of [0, w - 1]) visit(x, y);
  for (let i = todo.pop(); i !== undefined; i = todo.pop()) {
    const x = i % w;
    const y = (i - x) / w;
    visit(x - 1, y);
    visit(x + 1, y);
    visit(x, y - 1);
    visit(x, y + 1);
  }
  const c = h('canvas', { class: 'fig', width: w, height: rows, 'aria-hidden': 'true', style: `--w:${w};--h:${rows}` });
  const ctx = c.getContext('2d')!;
  // on a dark page a dark line only shows where it borders a light part: loose strokes (steam, legs) turn light
  const dark = darkPage.matches;
  const loose = (i: number) => {
    const x = i % w;
    const y = (i - x) / w;
    for (let v = Math.max(0, y - 1); v <= Math.min(rows - 1, y + 1); v++)
      for (let u = Math.max(0, x - 1); u <= Math.min(w - 1, x + 1); u++) if (buf[v * w + u] !== 1 && !seen[v * w + u]) return false;
    return true;
  };
  for (let i = 0; i < buf.length; i++) {
    if (seen[i]) continue;
    ctx.fillStyle = buf[i] === 1 ? (dark && loose(i) ? HALF : INK) : buf[i] === 2 ? HALF : BODY;
    ctx.fillRect(i % w, Math.floor(i / w), 1, 1);
  }
  return c;
}

const blank = (w: number, rows: number): Lcd => {
  const px = new Lcd(document.createElement('canvas'), 1, w, rows);
  px.clear(FREE);
  return px;
};

function printSprite(s: Sprite): HTMLCanvasElement {
  const px = blank(Math.max(...s.map((r) => r.length)), s.length);
  px.sprite(s, 0, 0);
  return print(px);
}

/** A pet with its hat (the background is left out). */
export function petFigure(look: Look): HTMLCanvasElement {
  const form: FormId = PETS[look.form] ? look.form : 'egg';
  const l = { ...look, form };
  const b = petBounds(l);
  const px = blank(b.w, b.h);
  drawPet(px, l, -b.x, -b.y, 'idle0', false);
  return print(px);
}

/** A form that is not found yet: only its shadow on the page. */
export function shadowFigure(form: FormId): HTMLCanvasElement {
  const c = printSprite(silhouette(PETS[form]));
  c.classList.add('unknown');
  return c;
}

/** Food or a toy. */
export function itemFigure(id: string): HTMLCanvasElement | null {
  const s = FOOD[id] ?? TOY[id];
  return s ? printSprite(s) : null;
}

/** A background with the pet in front of it, printed on the page in the ink of the text. */
export function sceneFigure(look: Look): HTMLElement {
  const back = new Lcd(document.createElement('canvas'), 1);
  back.clear();
  if (look.bg) drawBackground(back, look.bg, 0);
  // a stencil the page's ink shows through (so it follows the colour scheme); drawn large, stencils are smoothed
  const S = 8;
  const stencil = h('canvas', { width: W * S, height: H * S });
  const ctx = stencil.getContext('2d')!;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (back.buf[y * W + x]) ctx.fillRect(x * S, y * S, S, S);
  const url = `url(${stencil.toDataURL()})`;
  const pet = petFigure(look);
  const w = Number(pet.width);
  pet.style.left = `calc(${Math.round((W - w) / 2)} * var(--px) * 1px)`;
  pet.style.bottom = `calc(${H - GROUND - 1} * var(--px) * 1px)`;
  return h('span', { class: 'scene', 'aria-hidden': 'true' }, h('span', { class: 'scene-back', style: `-webkit-mask-image:${url};mask-image:${url}` }), pet);
}

/**
 * The printed matter of the card: the Pixelpet lettering, the euro hole and the characters as two-colour print.
 * Everything is SVG coloured by CSS, so a new shell colour or the night edition recolours it in place.
 */
import { Lcd } from '../art/lcd.ts';
import { drawPet, petBounds, type Look } from '../art/scene.ts';
import type { Sprite } from '../art/sprites.ts';

const NS = 'http://www.w3.org/2000/svg';

export function svgEl(tag: string, attrs: Record<string, string | number>, ...kids: SVGElement[]): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}

/** The letters, drawn on an x-height of 60 (baseline 60, ascender −26, descender 84); the counters are pixels. */
const P = 'M0 0H29C47 0 57 11 57 30S47 60 31 60H26V84H0ZM26 23H37V35H26Z';
const E = 'M29 0C47 0 57 12 57 30V38H26V44H55C51 55 42 60 29 60C11 60 0 48 0 30S11 0 29 0ZM24 15H36V26H24Z';
const GLYPHS: [d: string, width: number][] = [
  [P, 57],
  ['M0 0H26V60H0ZM0 -26H26V-7H0Z', 26],
  ['M0 0H25L30.5 12L36 0H61L46 30L61 60H36L30.5 48L25 60H0L15 30Z', 61],
  [E, 57],
  ['M0 -26H26V60H0Z', 26],
  [P, 57],
  [E, 57],
  ['M7 -19H33V0H44V18H33V35C33 39 35 41 39 41H44V60H29C14 60 7 52 7 38V18H0V0H7Z', 44],
];
const GAP = 3.5;

/** The Pixelpet lettering in one colour (currentColor). */
export function wordmark(): SVGElement {
  let x = 0;
  const kids = GLYPHS.map(([d, w]) => {
    const p = svgEl('path', { d, transform: `translate(${x} 0)` });
    x += w + GAP;
    return p;
  });
  return svgEl('svg', { class: 'wordmark-svg', viewBox: `0 -26 ${x - GAP} 110`, fill: 'currentColor', 'fill-rule': 'evenodd', 'aria-hidden': 'true', focusable: 'false' }, ...kids);
}

/** The euro hole the card hangs from: punched, with the cut edge of the board lit from the top left. */
export function euroHole(): SVGElement {
  const d = 'M6 12H20.5C22.5 12 23.6 11 24.4 9.2C26 5.6 29.7 3 34 3S42 5.6 43.6 9.2C44.4 11 45.5 12 47.5 12H62A6 6 0 0 1 62 24H6A6 6 0 0 1 6 12Z';
  return svgEl('svg', { class: 'hole', viewBox: '-1 1 70 25', 'aria-hidden': 'true', focusable: 'false' }, svgEl('path', { d, class: 'hole-edge', transform: 'translate(.9 1.1)' }), svgEl('path', { d, class: 'hole-in' }));
}

/** An untouched cell of the buffer (the art itself only writes 0, 1 and 2). */
const BLANK = 3;

/** Turns a buffer into a figure: outline, half tone and the filled body, each one path (coloured in style.css). */
function figure(lcd: Lcd): SVGElement {
  const { w, h: rows, buf } = lcd;
  const outside = new Uint8Array(w * rows);
  const todo: number[] = [];
  const visit = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= w || y >= rows) return;
    const i = y * w + x;
    if (outside[i] || buf[i] !== BLANK) return;
    outside[i] = 1;
    todo.push(i);
  };
  for (let x = 0; x < w; x++) visit(x, 0), visit(x, rows - 1);
  for (let y = 0; y < rows; y++) visit(0, y), visit(w - 1, y);
  while (todo.length) {
    const i = todo.pop()!;
    const x = i % w;
    const y = (i - x) / w;
    visit(x - 1, y), visit(x + 1, y), visit(x, y - 1), visit(x, y + 1);
  }
  const runs = (on: (i: number) => boolean) => {
    let d = '';
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < w; x++) {
        if (!on(y * w + x)) continue;
        const from = x;
        while (x < w && on(y * w + x)) x++;
        d += `M${from} ${y}h${x - from}v1h${from - x}z`;
      }
    return d;
  };
  const svg = svgEl(
    'svg',
    { class: 'fig', viewBox: `0 0 ${w} ${rows}`, 'shape-rendering': 'crispEdges', 'aria-hidden': 'true', focusable: 'false' },
    svgEl('path', { class: 'fig-body', d: runs((i) => !outside[i]) }),
    svgEl('path', { class: 'fig-half', d: runs((i) => buf[i] === 2) }),
    svgEl('path', { class: 'fig-line', d: runs((i) => buf[i] === 1) }),
  );
  // the size in LCD pixels: CSS picks how big one of them is printed (--px)
  svg.style.setProperty('--w', String(w));
  svg.style.setProperty('--h', String(rows));
  return svg;
}

/** A pet as a printed character (with its hat and cane). */
export function petFigure(look: Look): SVGElement {
  const b = petBounds(look, 'idle0');
  const lcd = new Lcd(document.createElement('canvas'), 1, b.w, b.h);
  lcd.clear(BLANK);
  drawPet(lcd, look, -b.x, -b.y, 'idle0', false);
  return figure(lcd);
}

/** Food and toys, printed the same way. */
export function spriteFigure(s: Sprite): SVGElement {
  const lcd = new Lcd(document.createElement('canvas'), 1, Math.max(...s.map((r) => r.length)), s.length);
  lcd.clear(BLANK);
  lcd.sprite(s, 0, 0);
  return figure(lcd);
}

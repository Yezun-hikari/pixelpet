/**
 * The pixel sprites as coloured pictures: pets as die-cut stickers, goods on the shelves, posters of the
 * backgrounds, and the motifs of the achievement patches. The shapes are the LCD's own sprites (src/art), only
 * coloured in: '#' = line, '+' = shade, 'o' = fill. Everything is drawn at a whole-number scale.
 */
import { H, Lcd, W } from '../art/lcd.ts';
import { drawBackground, type Look } from '../art/scene.ts';
import { CANE, FOOD, HALO, HATS, PETS, petFrame, SHELL_BOTTOM, silhouette, solid, stamp, STAR, TOY, type Sprite } from '../art/sprites.ts';
import type { FormId } from '../game/types.ts';

interface Tint {
  fill: string;
  shade: string;
  line?: string;
  /** Other colours for a band of rows: from row, to row (exclusive), fill, shade, line. */
  bands?: [from: number, to: number, fill: string, shade: string, line?: string][];
}
const LINE = '#33233a';

const PET_TINT: Record<FormId, Tint> = {
  egg: { fill: '#fff4d9', shade: '#f08a5d' },
  pip: { fill: '#ffd94f', shade: '#ef9a2e' },
  kiko: { fill: '#fbe3b8', shade: '#df8f45' },
  mopsi: { fill: '#ecd3b0', shade: '#8a5b45' },
  flitz: { fill: '#f58a4c', shade: '#c74a2d' },
  grummel: { fill: '#b8a3e0', shade: '#7d5fb5' },
  stella: { fill: '#ffc4d3', shade: '#ee7a9b', bands: [[0, 6, '#ffd94f', '#f9c62f']] },
  pino: { fill: '#ffffff', shade: '#4a69a8', line: '#1f2a4a', bands: [[8, 11, '#ffffff', '#f5b335']] },
  blubb: { fill: '#97e0d3', shade: '#ef7f79' },
  knurz: { fill: '#c5d978', shade: '#7a9c3a' },
  schlumpi: { fill: '#d5c3d8', shade: '#94759f' },
  sprinti: { fill: '#cfe6f7', shade: '#5b9ad6' },
  mampf: { fill: '#e9b57d', shade: '#a5663a' },
};

const ITEM_TINT: Record<string, Tint> = {
  apfel: { fill: '#ea4a40', shade: '#b52a35', bands: [[0, 2, '#7cc04b', '#5aa337']] },
  eis: { fill: '#f0c071', shade: '#c98a3c', bands: [[0, 5, '#ffa3bb', '#e8668c']] },
  suppe: { fill: '#4f94d0', shade: '#f2953b', bands: [[0, 4, '#ffffff', '#ffffff', '#8d8699']] },
  kuchen: { fill: '#fff1da', shade: '#e8627f', bands: [[0, 3, '#ffc93d', '#ffc93d', '#d9791f']] },
  sushi: { fill: '#ffffff', shade: '#f5764c' },
  ball: { fill: '#ffffff', shade: '#e5463d' },
  kreisel: { fill: '#f9c93c', shade: '#3f86cd' },
  trampolin: { fill: '#e8edf2', shade: '#3f86cd' },
  teddy: { fill: '#dca265', shade: '#965f33' },
  schleife: { fill: '#f0506b', shade: '#f0506b' },
  blume: { fill: '#f7a8c0', shade: '#f286a8' },
  muetze: { fill: '#3f86cd', shade: '#f9c93c' },
  zylinder: { fill: '#565a78', shade: '#d8433f' },
  krone: { fill: '#ffd94f', shade: '#f5b92e' },
  diadem: { fill: '#d5f0f5', shade: '#6cc4da' },
};

/** Backgrounds as printed posters: paper, half tone, ink. */
const POSTER: Record<string, [string, string, string]> = {
  punkte: ['#f9c9d4', '#e7647f', '#7d2440'],
  sterne: ['#2b3767', '#f6d765', '#ffffff'],
  wiese: ['#bfe3ee', '#4d9c58', '#1f5b3a'],
  wellen: ['#fbe3a4', '#3d8fc2', '#1c4f7d'],
  schloss: ['#d9cdf0', '#8267bd', '#3d2a70'],
};

type Cell = string | null;

function paint(s: Sprite, t: Tint): Cell[][] {
  return solid(s).map((row, y) => {
    const b = t.bands?.find(([a, z]) => y >= a && y < z);
    const [fill, shade, line] = b ? [b[2], b[3], b[4] ?? t.line ?? LINE] : [t.fill, t.shade, t.line ?? LINE];
    return [...row].map((c) => (c === '#' ? line : c === '+' ? shade : c === 'o' ? fill : null));
  });
}

/** Lays `top` over `base` at (x, y), growing the picture where it sticks out. */
function over(base: Cell[][], top: Cell[][], x: number, y: number): Cell[][] {
  const w = base[0].length;
  const l = Math.max(0, -x);
  const u = Math.max(0, -y);
  const nw = Math.max(w, x + top[0].length) + l;
  const nh = Math.max(base.length, y + top.length) + u;
  const out: Cell[][] = Array.from({ length: nh }, () => Array<Cell>(nw).fill(null));
  base.forEach((r, j) => r.forEach((c, i) => c && (out[j + u][i + l] = c)));
  top.forEach((r, j) => r.forEach((c, i) => c && (out[j + y + u][i + x + l] = c)));
  return out;
}

/** `name`: what is drawn (`data-pic`; the same name and size: the same picture). `cut`: a paper edge of that many pixels around the figure (a die-cut sticker). */
function toCanvas(name: string, cells: Cell[][], scale: number, cut = 0, paper = '#ffffff'): HTMLCanvasElement {
  const w = cells[0].length + 2 * cut;
  const ht = cells.length + 2 * cut;
  const dpr = Math.min(3, Math.max(1, Math.ceil(window.devicePixelRatio || 1)));
  const c = document.createElement('canvas');
  const k = scale * dpr;
  c.width = w * k;
  c.height = ht * k;
  c.style.width = `${w * scale}px`;
  c.style.height = `${ht * scale}px`;
  c.className = 'pix';
  c.dataset.pic = `${name} ${k}`;
  c.setAttribute('aria-hidden', 'true');
  const ctx = c.getContext('2d')!;
  if (cut) {
    ctx.fillStyle = paper;
    // a round-ish edge: no pixels at the far corners of the brush
    cells.forEach((r, y) =>
      r.forEach((v, x) => {
        if (!v) return;
        ctx.fillRect(x * k, (y + cut - 0.5) * k, (2 * cut + 1) * k, 2 * k);
        ctx.fillRect((x + cut - 0.5) * k, y * k, 2 * k, (2 * cut + 1) * k);
        ctx.fillRect((x + 0.5) * k, (y + 0.5) * k, 2 * cut * k, 2 * cut * k);
      }),
    );
  }
  cells.forEach((r, y) =>
    r.forEach((v, x) => {
      if (!v) return;
      ctx.fillStyle = v;
      ctx.fillRect((x + cut) * k, (y + cut) * k, k, k);
    }),
  );
  return c;
}

function petCells(look: Look): Cell[][] {
  const form: FormId = PETS[look.form] ? look.form : 'egg';
  const hat = look.hat && HATS[look.hat] && form !== 'egg' ? look.hat : null;
  const f = petFrame(form, 'idle0', look.senior, !!hat);
  // (the hat moves the ears out of the way: coloured bands belong to the bare head)
  const tint = PET_TINT[form];
  let cells = paint(f.sprite, hat && form === 'stella' ? { ...tint, bands: undefined } : tint);
  if (look.senior && form !== 'egg') cells = over(cells, paint(CANE, { fill: '#a5663a', shade: '#a5663a', line: '#7a4526' }), cells[0].length - 1, cells.length - CANE.length);
  if (hat) {
    const s = HATS[hat];
    cells = over(cells, paint(s, ITEM_TINT[hat]), f.hat[0] - (s[0].length >> 1), f.hat[1] - s.length + 1);
  }
  return cells;
}

/** A pet in colour, as a die-cut sticker (`cut` = 1) or bare (0). */
export function petSticker(look: Look, scale = 4, cut = 1): HTMLCanvasElement {
  return toCanvas(`${look.form} ${look.hat ?? ''} ${look.senior ? 'senior' : ''}`, petCells(look), scale, cut);
}

/** A form nobody has seen yet: only its shape, printed on the page (the colour comes from CSS). */
export function petShape(form: FormId, scale = 4): HTMLCanvasElement {
  const c = toCanvas(
    `${form} shape`,
    silhouette(PETS[form]).map((r) => [...r].map((ch) => (ch === '.' ? null : '#000000'))),
    scale,
    1,
    'transparent',
  );
  c.classList.add('silhouette');
  return c;
}

/** Food, toys and hats in colour. */
export function goods(id: string, scale = 5): HTMLCanvasElement | null {
  const s = FOOD[id] ?? TOY[id] ?? HATS[id];
  if (!s) return null;
  // empty rows above and below would lift the goods off their board
  const rows = s.filter((r, i) => /[^.]/.test(r) || (s.slice(0, i).some((q) => /[^.]/.test(q)) && s.slice(i).some((q) => /[^.]/.test(q))));
  const cutTop = s.findIndex((r) => /[^.]/.test(r));
  const t = ITEM_TINT[id] ?? { fill: '#ffffff', shade: '#b9b3c4' };
  return toCanvas(id, paint(rows, { ...t, bands: t.bands?.map(([a, z, ...c]) => [a - cutTop, z - cutTop, ...c]) }), scale);
}

/** A background as a poster. */
export function poster(id: string, scale = 2): HTMLCanvasElement {
  const lcd = new Lcd(document.createElement('canvas'), 1);
  lcd.clear();
  drawBackground(lcd, id, 0);
  const [paper, half, ink] = POSTER[id] ?? ['#dfe6ea', '#7f93a3', '#33233a'];
  const cells: Cell[][] = Array.from({ length: H }, (_, y) => Array.from({ length: W }, (_, x) => [paper, ink, half][lcd.get(x, y)]));
  return toCanvas(id, cells, scale);
}

// ---------- drawings for places that are still empty ----------

const EMPTY = {
  hook: { art: ['......##......', '.....#..#.....', '........#.....', '.......#......', '......##......', '....##oo##....', '..##oo##oo##..', '##oo##..##oo##', '#oo########oo#', '##############'], fill: '#f3c48d', shade: '#cd8f57' },
  poster: { art: ['++..........++', '++##########++', '.#oooooooooo#.', '.#oo++oooooo#.', '.#oo++oo+ooo#.', '.#ooooo+++oo#.', '.#ooo++++++o#.', '.#oooooooooo#.', '.############.'], fill: '#ffffff', shade: '#e0b84a' },
  box: { art: ['..##......##..', '.#oo#....#oo#.', '#oooo####oooo#', '##############', '.#oooo++oooo#.', '.#oooo++oooo#.', '.#oooooooooo#.', '.#oooooooooo#.', '.############.'], fill: '#e0a66b', shade: '#fff2c4' },
  pencil: { art: ['..........##..', '.........#++#.', '........#oo++#', '.......#oooo#.', '......#oooo#..', '.....#oooo#...', '....#oooo#....', '...#+ooo#.....', '..#+++o#......', '..##++#.......', '..###.........'], fill: '#f9c93c', shade: '#ee7a6a' },
  photo: { art: ['##############', '#oooooooooooo#', '#o++++++++++o#', '#o++o++++o++o#', '#o++oooooo++o#', '#o++o#oo#o++o#', '#o++oooooo++o#', '#o+++oooo+++o#', '#oooooooooooo#', '#oooooooooooo#', '##############'], fill: '#ffffff', shade: '#a9d9ee' },
} satisfies Record<string, { art: Sprite; fill: string; shade: string }>;
export type EmptyMotif = keyof typeof EMPTY;

export function emptyMotif(id: EmptyMotif, scale = 5): HTMLCanvasElement {
  const { art: s, fill, shade } = EMPTY[id];
  return toCanvas(id, paint(s, { fill, shade }), scale);
}

// ---------- patches ----------

const BOOK: Sprite = ['.####.####.', '#oooo#oooo#', '#o++o#o++o#', '#oooo#oooo#', '#o++o#o++o#', '#oooo#oooo#', '#o++o#o++o#', '#oooo#oooo#', '#####.#####'];
const BROOM: Sprite = ['.........##', '........##.', '.......##..', '......##...', '..####.....', '.#+++##....', '#++++++#...', '#+#+#++#...', '#+#+#+#....', '.#.#.##....'];
const PAD: Sprite = ['..##.....##..', '.#oo#####oo#.', '#oo#ooooo++o#', '#o###ooo+o++#', '#oo#ooooo++o#', '#ooooooooooo#', '#oo#######oo#', '.##.......##.'];
const PIG: Sprite = ['.....##......', '...######....', '..#oo##oo##..', '.#oooooooo##.', '##oooooooo#o#', '#ooooooooooo#', '#oooooooooo##', '.#++++++++#..', '..##+++##+#..', '...##..##.#..'];
const HOUSE: Sprite = ['.....#.....', '....#+#....', '...#+++#...', '..#+++++#..', '.#+++++++#.', '###########', '.#oo#o###..', '.#oooo#+#..', '.#o##o#+#..', '.#o##o#+#..', '.########..'];
const GIFT: Sprite = ['..##...##..', '.#++#.#++#.', '..#++#++#..', '###########', '#oooo+oooo#', '###########', '.#ooo+ooo#.', '.#ooo+ooo#.', '.#ooo+ooo#.', '.#########.'];
const WEEK: Sprite = ['.#..#..#..#.', '############', '#++++++++++#', '############', '#oo#####ooo#', '#ooooo##ooo#', '#oooo##oooo#', '#ooo##ooooo#', '#ooo##ooooo#', '############'];
const RINGS: Sprite = ['..#..........', '.#o#.........', '..#...####...', '.####.#..##..', '##..####..##.', '#....#.#...#.', '#....#.#...#.', '##..####..##.', '.####..####..'];
const HEART: Sprite = ['.##...##.', '#++#.#++#', '#+++#+++#', '#+++++++#', '.#+++++#.', '..#+++#..', '...#+#...', '....#....'];
const GLASSES: Sprite = ['.####...####.', '#oooo###oooo#', '#oo+o#.#oo+o#', '#oooo#.#oooo#', '.####...####.'];

type Shape = 'round' | 'hexagon' | 'shield' | 'flower' | 'square' | 'star' | 'pennant' | 'egg';
const SHAPE: Record<Shape, string> = {
  round: 'M50 4a46 46 0 1 1 0 92a46 46 0 1 1 0-92z',
  hexagon: 'M50 3 91 26.5v47L50 97 9 73.500v-47z',
  shield: 'M50 4c13 6 27 8 40 8v36c0 24-16 40-40 48C26 88 10 72 10 48V12c13 0 27-2 40-8z',
  flower: 'M50 4c9 0 15 6 17 12c7-2 15 0 20 6c5 7 4 15 1 20c5 4 8 9 8 15c0 9-7 15-14 16c0 8-5 15-13 17c-7 2-13-1-19-5c-6 4-12 7-19 5c-8-2-13-9-13-17C11 72 4 66 4 57c0-6 3-11 8-15c-3-5-4-13 1-20c5-6 13-8 20-6C35 10 41 4 50 4z',
  square: 'M22 7h56a15 15 0 0 1 15 15v56a15 15 0 0 1-15 15H22A15 15 0 0 1 7 78V22A15 15 0 0 1 22 7z',
  star: 'M50 2 62 17l18-6 3 19 17 8-9 17 9 16-17 9-3 18-19-4-11 14-12-14-18 4-4-18-16-9 8-16-8-17 16-8 4-19 18 6z',
  pennant: 'M8 8h84v58L50 96 8 66z',
  egg: 'M50 3c25 0 41 31 41 56c0 23-17 38-41 38S9 82 9 59C9 34 25 3 50 3z',
};

interface Patch {
  shape: Shape;
  /** Twill edge and field. */
  edge: string;
  field: string;
  motif: () => Cell[][];
  scale?: number;
}
const pet = (form: FormId, hat: string | null = null, senior = false) => () => petCells({ form, hat, bg: null, senior });
const art = (s: Sprite, fill: string, shade: string, line?: string) => () => paint(s, { fill, shade, line });

const PATCH: Record<string, Patch> = {
  schluepfen: {
    shape: 'egg',
    edge: '#f4b52e',
    field: '#4f94d0',
    motif: () => over(over(paint(SHELL_BOTTOM, PET_TINT.egg), paint(stamp(PETS.pip.slice(0, 8), [], 0, 0), PET_TINT.pip), 0, -6), paint(SHELL_BOTTOM, PET_TINT.egg), 0, 6),
    scale: 4,
  },
  kind: { shape: 'round', edge: '#d8433f', field: '#8fd1c0', motif: pet('kiko'), scale: 4 },
  teen: { shape: 'pennant', edge: '#2b3767', field: '#f9c93c', motif: pet('flitz') },
  erwachsen: { shape: 'shield', edge: '#f4b52e', field: '#7cc8e8', motif: pet('pino') },
  senior: { shape: 'square', edge: '#7a4526', field: '#a9c98a', motif: art(GLASSES, '#ffffff', '#9fd0ea'), scale: 5 },
  sterne: { shape: 'round', edge: '#f6d765', field: '#2f3a78', motif: () => over(over(pet('blubb')(), paint(HALO, { fill: '#2f3a78', shade: '#f6d765', line: '#f6d765' }), 7, -4), paint(STAR, { fill: '#fff', shade: '#fff', line: '#f6d765' }), 19, -2) },
  perfekt: { shape: 'star', edge: '#e8627f', field: '#fff1da', motif: pet('stella') },
  gen3: { shape: 'hexagon', edge: '#33796b', field: '#f7a8c0', motif: () => over(over(paint(PETS.egg, { fill: '#fff4d9', shade: '#4f94d0' }), paint(PETS.egg, { fill: '#fff4d9', shade: '#7cc04b' }), 14, 0), paint(PETS.egg, PET_TINT.egg), 7, 4), scale: 2 },
  lexikon6: { shape: 'square', edge: '#33796b', field: '#f9c93c', motif: art(BOOK, '#ffffff', '#4f94d0'), scale: 5 },
  lexikon13: { shape: 'star', edge: '#f4b52e', field: '#7d5fb5', motif: art(BOOK, '#ffffff', '#ea4a40'), scale: 4 },
  putz100: { shape: 'round', edge: '#3f86cd', field: '#ffffff', motif: art(BROOM, '#f9c93c', '#f9c93c'), scale: 5 },
  spiel50: { shape: 'hexagon', edge: '#33233a', field: '#ef7f5a', motif: art(PAD, '#e8edf2', '#7d5fb5'), scale: 4 },
  reich: { shape: 'round', edge: '#f4b52e', field: '#9ad6a4', motif: art(PIG, '#ffb3c4', '#ee7a9b'), scale: 5 },
  freund: { shape: 'flower', edge: '#ea4a40', field: '#fff1da', motif: () => over(paint(PETS.pip, PET_TINT.pip), paint(PETS.pip, { fill: '#a9d8f5', shade: '#4f94d0' }), 12, 0), scale: 3 },
  besuch: { shape: 'shield', edge: '#7d5fb5', field: '#a9d8f5', motif: art(HOUSE, '#fff1da', '#ea4a40'), scale: 5 },
  geschenk: { shape: 'square', edge: '#ea4a40', field: '#8fd1c0', motif: art(GIFT, '#ffffff', '#ea4a40'), scale: 5 },
  treue7: { shape: 'pennant', edge: '#ea4a40', field: '#ffffff', motif: art(WEEK, '#fff1da', '#ea4a40'), scale: 5 },
  hochzeit: { shape: 'flower', edge: '#f4b52e', field: '#ffd3dd', motif: art(RINGS, '#a9d8f5', '#f5b92e', '#b8790f'), scale: 5 },
  bestefreunde: { shape: 'hexagon', edge: '#e8627f', field: '#ffd94f', motif: art(HEART, '#ea4a40', '#ea4a40'), scale: 6 },
};

const NS = 'http://www.w3.org/2000/svg';

/** An embroidered patch with its own shape and motif; not earned yet: only the seam it will be sewn to. `zoom`: size of the motif (the cloth follows in CSS). */
export function patch(id: string, earned: boolean, zoom = 1): HTMLElement {
  const p = PATCH[id] ?? { shape: 'round', edge: '#f4b52e', field: '#8fd1c0', motif: art(HEART, '#ea4a40', '#ea4a40'), scale: 5 };
  const el = document.createElement('span');
  el.className = earned ? 'patch' : 'patch open';
  el.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 104');
  const add = (attrs: Record<string, string>) => {
    const e = document.createElementNS(NS, 'path');
    e.setAttribute('d', SHAPE[p.shape]);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    svg.append(e);
  };
  if (earned) {
    add({ class: 'patch-shadow', transform: 'translate(3 4)' });
    add({ fill: p.edge });
    add({ fill: p.field, transform: 'translate(7.500 7.500) scale(.85)' });
    add({ class: 'patch-seam', transform: 'translate(3.500 3.500) scale(.93)' });
  } else add({ class: 'patch-open' });
  el.append(svg);
  el.append(toCanvas(id, p.motif(), (p.scale ?? 3) * zoom));
  return el;
}

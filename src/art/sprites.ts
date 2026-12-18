/**
 * Original pixel art for Pixelpet, drawn for this game.
 *
 * Sprites are string rows:  '#' = on   '+' = half tone   'o' = clear (opaque inside)   '.' = transparent
 *
 * A creature is a body (outline + shading, the face area left empty) plus a face that is assembled from
 * shared parts: an eye style and a mouth style with one glyph per expression. `petSprite(form, frame)` builds
 * every animation frame from that, so a new expression only has to be drawn once per eye/mouth style.
 */
import type { FormId } from '../game/types.ts';
export { BIG_FONT, FONT_H, fontGlyph, glyph, SMALL_FONT } from './font.ts';

export type Sprite = string[];

// ---------- helpers ----------

export const mirror = (s: Sprite): Sprite => s.map((r) => [...r].reverse().join(''));
const pad = (s: Sprite, w: number): Sprite => s.map((r) => r.padEnd(w, '.'));

/** Fills the inside of an outline with 'o' (so backgrounds do not shine through the figure). */
export function solid(s: Sprite): Sprite {
  const h = s.length;
  const w = Math.max(...s.map((r) => r.length));
  const g = pad(s, w).map((r) => [...r]);
  const out = g.map((r) => r.map(() => false));
  const stack: [number, number][] = [];
  for (let x = 0; x < w; x++) stack.push([x, 0], [x, h - 1]);
  for (let y = 0; y < h; y++) stack.push([0, y], [w - 1, y]);
  while (stack.length) {
    const [x, y] = stack.pop()!;
    if (x < 0 || y < 0 || x >= w || y >= h || out[y][x] || g[y][x] !== '.') continue;
    out[y][x] = true;
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return g.map((r, y) => r.map((c, x) => (c === '.' && !out[y][x] ? 'o' : c)).join(''));
}

/** Draws `part` onto `base` at (x, y). '.' is transparent; with `flip` the part is mirrored. */
export function stamp(base: Sprite, part: Sprite, x: number, y: number, flip = false): Sprite {
  const g = base.map((r) => [...r]);
  const p = flip ? mirror(part) : part;
  p.forEach((row, r) => {
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.') continue;
      const yy = y + r,
        xx = x + c;
      if (yy < 0 || yy >= g.length || xx < 0 || xx >= g[yy].length) continue;
      g[yy][xx] = ch;
    }
  });
  return g.map((r) => r.join(''));
}

// ---------- faces ----------

export type EyeState = 'open' | 'blink' | 'happy' | 'sleep' | 'sad' | 'sick' | 'angry';
export type MouthState = 'smile' | 'open' | 'chew' | 'frown' | 'wavy' | 'flat';

/** Eye glyphs for the LEFT eye; the right eye is mirrored. All states of a style have the same box. */
export const EYES: Record<string, Record<EyeState, Sprite> & { brow: Sprite }> = {
  // 2×2 bead (babies)
  dot: {
    open: ['##.', '##.'],
    blink: ['...', '##.'],
    happy: ['.#.', '#.#'],
    sleep: ['...', '##.'],
    sad: ['.#.', '##.'],
    sick: ['++.', '##.'],
    angry: ['#..', '##.'],
    brow: ['++.'],
  },
  // 2×3 oval with a highlight
  bead: {
    open: ['.#.', '##.', '##.'],
    blink: ['...', '...', '##.'],
    happy: ['...', '.#.', '#.#'],
    sleep: ['...', '...', '##.'],
    sad: ['...', '.#.', '##.'],
    sick: ['...', '++.', '##.'],
    angry: ['...', '#..', '##.'],
    brow: ['+++'],
  },
  // 4×4 round eye with a highlight (adults)
  big: {
    open: ['.##.', '#.##', '####', '.##.'],
    blink: ['....', '....', '####', '....'],
    happy: ['....', '.##.', '#..#', '....'],
    sleep: ['....', '....', '#..#', '.##.'],
    sad: ['....', '..##', '.###', '.##.'],
    sick: ['....', '####', '++++', '.++.'],
    angry: ['....', '##..', '####', '.##.'],
    brow: ['.+++'],
  },
  // half-closed, sleepy lids (neglected forms)
  droop: {
    open: ['....', '####', '#.##', '.##.'],
    blink: ['....', '....', '####', '....'],
    happy: ['....', '.##.', '#..#', '....'],
    sleep: ['....', '....', '#..#', '.##.'],
    sad: ['....', '..##', '.#.#', '..#.'],
    sick: ['....', '####', '++++', '.++.'],
    angry: ['....', '##..', '####', '.##.'],
    brow: ['.+++'],
  },
  // heavy upper lid (melancholic)
  lid: {
    open: ['###', '##.', '##.'],
    blink: ['...', '...', '##.'],
    happy: ['...', '.#.', '#.#'],
    sleep: ['...', '...', '##.'],
    sad: ['..#', '.#.', '##.'],
    sick: ['###', '++.', '##.'],
    angry: ['#..', '.##', '##.'],
    brow: ['+++'],
  },
  // narrow, mean eyes under a heavy brow
  mean: {
    open: ['##..', '..##', '.###', '.##.'],
    blink: ['##..', '..##', '....', '.##.'],
    happy: ['##..', '..##', '.##.', '#..#'],
    sleep: ['##..', '..##', '....', '####'],
    sad: ['..##', '##..', '.##.', '.##.'],
    sick: ['##..', '..##', '++++', '.++.'],
    angry: ['#...', '.###', '.###', '.##.'],
    brow: ['++++', '.+++'],
  },
};

/** Mouth glyphs; all states of a style have the same box. */
export const MOUTHS: Record<string, Record<MouthState, Sprite>> = {
  small: {
    smile: ['#..#', '.##.', '....'],
    open: ['.##.', '#++#', '.##.'],
    chew: ['....', '####', '....'],
    frown: ['....', '.##.', '#..#'],
    wavy: ['....', '.#.#', '#.#.'],
    flat: ['....', '.##.', '....'],
  },
  cat: {
    smile: ['#.#.#', '.#.#.', '.....'],
    open: ['.###.', '#+++#', '.###.'],
    chew: ['.....', '.###.', '.....'],
    frown: ['.....', '.###.', '#...#'],
    wavy: ['.....', '.#.#.', '#.#.#'],
    flat: ['.....', '.###.', '.....'],
  },
  snout: {
    smile: ['.###.', '#.#.#', '.#.#.'],
    open: ['.###.', '.#+#.', '.###.'],
    chew: ['.###.', '.###.', '.....'],
    frown: ['.###.', '..#..', '.#.#.'],
    wavy: ['.###.', '.#.#.', '#.#.#'],
    flat: ['.###.', '..#..', '.###.'],
  },
  beak: {
    smile: ['#####', '.#+#.', '..#..', '.....'],
    open: ['#####', '.....', '.###.', '..#..'],
    chew: ['.....', '#####', '.#+#.', '..#..'],
    frown: ['.....', '..#..', '.#+#.', '#####'],
    wavy: ['#####', '#.#.#', '.#.#.', '.....'],
    flat: ['#####', '.#+#.', '..#..', '.....'],
  },
  grin: {
    smile: ['#.....#', '.#####.', '.......'],
    open: ['.#####.', '#+++++#', '.#####.'],
    chew: ['.......', '.#####.', '.......'],
    frown: ['.......', '.#####.', '#.....#'],
    wavy: ['.......', '.#.#.#.', '#.#.#.#'],
    flat: ['.......', '.#####.', '.......'],
  },
  wide: {
    smile: ['#......#', '.#....#.', '..####..', '........'],
    open: ['.######.', '#++++++#', '#++++++#', '.######.'],
    chew: ['........', '.######.', '........', '........'],
    frown: ['........', '..####..', '.#....#.', '#......#'],
    wavy: ['........', '.#.##.#.', '#.#..#.#', '........'],
    flat: ['........', '.######.', '........', '........'],
  },
  fangs: {
    smile: ['#....#', '.####.', '.#..#.'],
    open: ['.####.', '#++++#', '.#..#.'],
    chew: ['......', '######', '.#..#.'],
    frown: ['.#..#.', '.####.', '#....#'],
    wavy: ['......', '#.##.#', '.#..#.'],
    flat: ['......', '######', '.#...#'],
  },
};

// ---------- creatures ----------

export type FrameName =
  | 'idle0'
  | 'idle1'
  | 'blink'
  | 'eat0'
  | 'eat1'
  | 'happy'
  | 'sad'
  | 'refuse'
  | 'sleep0'
  | 'sleep1'
  | 'sick0'
  | 'sick1'
  /** ducking low (minigame Hüpfen): rows of the body taken out, eyes squeezed shut */
  | 'duck'
  // egg only (other forms show their idle pose)
  | 'wobble'
  | 'crack1'
  | 'crack2';

export const FRAMES: FrameName[] = ['idle0', 'idle1', 'blink', 'eat0', 'eat1', 'happy', 'sad', 'refuse', 'sleep0', 'sleep1', 'sick0', 'sick1', 'duck', 'wobble', 'crack1', 'crack2'];

interface Face {
  eye: keyof typeof EYES;
  mouth: keyof typeof MOUTHS;
  /** top-left of the left eye box, and x of the right eye box */
  ex: number;
  ey: number;
  rx: number;
  /** top-left of the mouth box */
  mx: number;
  my: number;
  /** blush (half tone) under the eyes */
  cheeks?: [number, number][];
  /** mouth when idle (default 'smile') */
  idleMouth?: MouthState;
  /** permanent brows (grumpy forms), drawn above the eyes */
  brows?: Sprite;
}

export interface FormArt {
  body: Sprite;
  face: Face | null;
  /** where a hat sits: centre column and the row of the top of the head (with `bald` applied) */
  hat: [number, number];
  /** replaces the top rows while a hat is worn (ears, tufts or antennas disappear under the hat) */
  bald?: Sprite;
  /** row removed for the breathing / squash frame (rows above move down by one) */
  squash: number;
  /** optional body for the happy frame (e.g. arms up) */
  cheer?: Sprite;
}

export const ART: Record<FormId, FormArt> = {
  egg: {
    body: [
      '....####....',
      '...#....#...',
      '..#......#..',
      '.#..++....#.',
      '.#.++++...#.',
      '#...++.....#',
      '#..........#',
      '#......++..#',
      '#.....++++.#',
      '#.+....++..#',
      '#++........#',
      '.#++.....+#.',
      '.#+++...++#.',
      '..##++++##..',
      '....####....',
    ],
    face: null,
    hat: [6, 0],
    squash: 6,
  },
  pip: {
    body: [
      '......#.....',
      '.....#......',
      '...######...',
      '..#......#..',
      '.#........#.',
      '.#........#.',
      '#..........#',
      '#..........#',
      '#+........+#',
      '.#++....++#.',
      '..########..',
    ],
    face: { eye: 'dot', mouth: 'small', ex: 3, ey: 5, rx: 6, mx: 4, my: 7, cheeks: [[1, 7], [9, 7]] },
    hat: [6, 2],
    bald: ['............', '............'],
    squash: 6,
  },
  kiko: {
    body: [
      '..##.........##..',
      '..#+#.......#+#..',
      '..#++#.....#++#..',
      '..#+++#####+++#..',
      '.#.............#.',
      '.#.............#.',
      '.#.............#.',
      '.#.............#.',
      '.#.............#.',
      '##.............##',
      '#+#...........#+#',
      '.##+.........+##.',
      '...#+++...+++#...',
      '...###########...',
      '...##.......##...',
      '..###.......###..',
    ],
    face: { eye: 'bead', mouth: 'cat', ex: 5, ey: 6, rx: 9, mx: 6, my: 9, cheeks: [[3, 9], [12, 9]] },
    hat: [8, 3],
    bald: ['.................', '.................', '.................', '..#############..'],
    squash: 5,
  },
  mopsi: {
    body: [
      '....#########....',
      '..##.........##..',
      '.#.............#.',
      '#+++.........+++#',
      '#+++#.......#+++#',
      '#+++#.......#+++#',
      '#++#.........#++#',
      '.##...........##.',
      '..#...........#..',
      '..#...........#..',
      '..#+.........+#..',
      '...#++.....++#...',
      '....#########....',
      '....##.....##....',
    ],
    face: { eye: 'lid', mouth: 'snout', ex: 5, ey: 3, rx: 9, mx: 6, my: 7, cheeks: [[4, 7], [11, 7]] },
    hat: [8, 0],
    squash: 8,
  },
  flitz: {
    body: [
      '.........#......#...',
      '........#+#....#+#..',
      '........#++####++#..',
      '.......#..........#.',
      '.......#..........#.',
      '......#............#',
      '......#............#',
      '......#............#',
      '.......#..........#.',
      '........##......##..',
      '..##.....#......#...',
      '.#++#...#........#..',
      '#+++#...#........#..',
      '#+++#...#........#..',
      '#++#....#........#..',
      '.#++#...#+......+#..',
      '..#++####++....++#..',
      '...##+++##########..',
      '.....###.##....##...',
      '.........##....##...',
    ],
    face: { eye: 'bead', mouth: 'cat', ex: 9, ey: 4, rx: 13, mx: 11, my: 7, cheeks: [[7, 7], [16, 7]] },
    hat: [13, 2],
    bald: ['....................', '....................', '........##########..'],
    squash: 12,
  },
  grummel: {
    body: [
      '........##........',
      '.......#++#.......',
      '....####++####....',
      '..##..........##..',
      '.#..............#.',
      '.#..............#.',
      '.#..............#.',
      '.#..............#.',
      '.#..............#.',
      '##..............##',
      '#.#............#.#',
      '#.#............#.#',
      '##+#..........#+##',
      '..#++........++#..',
      '..#+++++..+++++#..',
      '..##############..',
      '..###........###..',
    ],
    face: { eye: 'mean', mouth: 'fangs', ex: 3, ey: 5, rx: 11, mx: 6, my: 9, idleMouth: 'flat' },
    hat: [9, 2],
    bald: ['..................', '..................', '....##########....'],
    squash: 10,
  },
  stella: {
    body: [
      '..........#..........',
      '.........#+#.........',
      '......####+####......',
      '.......#+++++#.......',
      '........#+++#........',
      '.......#+#.#+#.......',
      '.....####...####.....',
      '...##...........##...',
      '..#...............#..',
      '.#.................#.',
      '.#.................#.',
      '#...................#',
      '#...................#',
      '#...................#',
      '#...................#',
      '.#.................#.',
      '.#+...............+#.',
      '..#++...........++#..',
      '...##+++.....+++##...',
      '.....###########.....',
      '......#.......#......',
      '.....##.......##.....',
      '....#+#.......#+#....',
      '.....##+++++++##.....',
      '......###...###......',
    ],
    face: { eye: 'big', mouth: 'cat', ex: 4, ey: 10, rx: 13, mx: 8, my: 14, cheeks: [[2, 14], [17, 14]] },
    hat: [10, 6],
    bald: [...Array(6).fill('.'.repeat(21)), '.....###########.....'],
    squash: 12,
  },
  pino: {
    body: [
      '......#########......',
      '....##+++++++++##....',
      '...#+++++++++++++#...',
      '..#++++.......++++#..',
      '..#++...........++#..',
      '.#++.............++#.',
      '.#+...............+#.',
      '.#+...............+#.',
      '.#++.............++#.',
      '#.#+.............+#.#',
      '#+#+.............+#+#',
      '#+#+.............+#+#',
      '#+#+.............+#+#',
      '.##++...........++##.',
      '..#++...........++#..',
      '...#++.........++#...',
      '....#############....',
      '...####.......####...',
    ],
    face: { eye: 'bead', mouth: 'beak', ex: 6, ey: 4, rx: 12, mx: 8, my: 8, cheeks: [[4, 8], [15, 8]] },
    hat: [10, 0],
    squash: 10,
  },
  blubb: {
    body: [
      '.......#######.......',
      '.##..##.......##..##.',
      '#++##...........##++#',
      '.##.#...........#.##.',
      '#++#.............#++#',
      '.###.............###.',
      '#++#.............#++#',
      '.##.#...........#.##.',
      '....#...........#....',
      '...#.............#...',
      '...#.............#...',
      '..#...............#..',
      '.##+.............+##.',
      '#+#+.............+#+#',
      '.##+.............+##.',
      '..#++...........++#..',
      '...##+++++++++++##...',
      '....###.......###....',
    ],
    face: { eye: 'bead', mouth: 'grin', ex: 6, ey: 4, rx: 12, mx: 7, my: 8, cheeks: [[5, 7], [14, 7]] },
    hat: [10, 0],
    squash: 9,
  },
  knurz: {
    body: [
      '...#....#...#....#...',
      '..#+#..#+#.#+#..#+#..',
      '.#+++##+++#+++##+++#.',
      '.#+++++++++++++++++#.',
      '#+++...........+++++#',
      '#++...............++#',
      '#+.................+#',
      '#...................#',
      '#...................#',
      '#..+................#',
      '#.+++...............#',
      '#..+.............+..#',
      '.#..............+++#.',
      '.#+..............+.#.',
      '..#++...........++#..',
      '...##++.......++##...',
      '..#..###########..#..',
      '..##+#.........#+##..',
      '...###.........###...',
    ],
    face: { eye: 'mean', mouth: 'fangs', ex: 4, ey: 5, rx: 13, mx: 7, my: 10, idleMouth: 'flat' },
    hat: [10, 2],
    bald: ['.....................', '.....................', '..#################..'],
    squash: 7,
  },
  schlumpi: {
    body: [
      '.......######.........',
      '.....##......##.......',
      '....#..........#......',
      '...#............#.....',
      '...#.............#....',
      '..#..............#....',
      '..#...............#...',
      '..#...............#...',
      '.#.................#..',
      '.#.................#..',
      '.#+.................#.',
      '#++.................+#',
      '#+++..............+++#',
      '.#+#+++...+++#++++#+#.',
      '..#.#++###++#.##+#.#..',
      '.......#..#...........',
    ],
    face: { eye: 'droop', mouth: 'small', ex: 4, ey: 4, rx: 11, mx: 8, my: 8, idleMouth: 'flat' },
    hat: [9, 0],
    squash: 8,
  },
  sprinti: {
    body: [
      '.....##.....##......',
      '....#++#...#++#.....',
      '....#++#...#++#.....',
      '....#++#...#++#.....',
      '....#++#...#++#.....',
      '....#+#.....#+#.....',
      '...##########.##....',
      '..#.............#...',
      '.#+++++++++++++++#.#',
      '.#+++++++++++++++##+',
      '.#...............#.#',
      '.#...............#..',
      '.#...............#..',
      '.#...............#..',
      '..#.............#...',
      '...##.........##....',
      '.....#########......',
      '....#.........#.....',
      '...#+#.......#+#....',
      '...##.........##....',
      '.....#+++++++#......',
      '......#.....#.......',
      '....###+...+###.....',
      '....####...####.....',
    ],
    face: { eye: 'big', mouth: 'small', ex: 3, ey: 10, rx: 10, mx: 7, my: 13, cheeks: [[2, 13], [14, 13]] },
    hat: [9, 6],
    bald: [...Array(6).fill('.'.repeat(20)), '...#############....'],
    squash: 11,
  },
  mampf: {
    body: [
      '..##................##..',
      '.#++#....######....#++#.',
      '.#+++#.##......##.#+++#.',
      '..#++##..........##++#..',
      '...##..............##...',
      '...#................#...',
      '..#..................#..',
      '.#....................#.',
      '.#....................#.',
      '#......................#',
      '#......................#',
      '#.#..................#.#',
      '#.#..................#.#',
      '#..#................#..#',
      '#+....................+#',
      '.#+..................+#.',
      '.#++................++#.',
      '..#++..............++#..',
      '...##+++........+++##...',
      '.....##############.....',
      '.....###........###.....',
    ],
    face: { eye: 'dot', mouth: 'wide', ex: 8, ey: 6, rx: 13, mx: 8, my: 9, cheeks: [[5, 9], [17, 9]] },
    hat: [12, 1],
    squash: 11,
  },
};

// ---------- assembling frames ----------

const SQUASHED: FrameName[] = ['idle1', 'eat1', 'sleep0', 'sick1'];

const FACE_OF: Record<FrameName, [EyeState, MouthState | 'idle', boolean]> = {
  idle0: ['open', 'idle', true],
  idle1: ['open', 'idle', true],
  blink: ['blink', 'idle', true],
  eat0: ['happy', 'open', true],
  eat1: ['happy', 'chew', true],
  happy: ['happy', 'open', true],
  sad: ['sad', 'frown', false],
  refuse: ['angry', 'frown', false],
  sleep0: ['sleep', 'flat', false],
  sleep1: ['sleep', 'flat', false],
  sick0: ['sick', 'wavy', false],
  sick1: ['sick', 'wavy', false],
  duck: ['blink', 'flat', false],
  wobble: ['open', 'idle', true],
  crack1: ['open', 'idle', true],
  crack2: ['open', 'idle', true],
};

const EGG_CRACK1: Sprite = ['......', '...#..', '..#.#.', '.#....'];
const EGG_CRACK2: Sprite = ['......#...', '.....#.#..', '#...#...#.', '.#.#.....#', '..#.......'];

export interface PetFrame {
  sprite: Sprite;
  /** centre column and top row of the head (for hats) */
  hat: [number, number];
}

const frameCache = new Map<string, PetFrame>();

/** First and last row of a glyph that hold pixels. */
function inkRows(g: Sprite): [number, number] {
  let a = -1;
  let b = -1;
  g.forEach((r, i) => {
    if (/[^.]/.test(r)) {
      if (a < 0) a = i;
      b = i;
    }
  });
  return [a, b];
}

/** How many rows the duck frame takes out of a body `h` rows high: about a third, at least 4. */
export const duckDrop = (h: number): number => Math.max(4, Math.round(h * 0.3));

/**
 * The duck frame: the creature pressed flat. Rows of the body are taken out (rows that repeat their neighbour first,
 * then rows where the outline changes least, lower rows first: it crouches), the rows above move down and the outline
 * is drawn again around the new shape, so it stays closed. The eyes are squeezed shut, the mouth pressed flat; their
 * rows, a row of air around the eyes and the reading glasses of seniors stay. The frame keeps the size of the body
 * (empty rows on top), so it stands on the same ground line.
 */
function duckFrame(form: FormId, senior: boolean, hatted: boolean): PetFrame {
  const art = ART[form];
  const f = art.face!;
  const w = Math.max(...art.body.map((r) => r.length));
  let s = pad(art.body, w);
  if (hatted && art.bald) s = [...pad(art.bald, w), ...s.slice(art.bald.length)];
  const h = s.length;
  const inside = solid(s).map((r) => [...r].map((c) => c !== '.'));
  const eyes = EYES[f.eye];
  const eye = eyes[FACE_OF.duck[0]];
  const eh = eyes.open.length;
  const ms = MOUTHS[f.mouth];
  // the pressed mouth: the flatter of 'flat' and 'chew'
  const span = (g: Sprite) => inkRows(g)[1] - inkRows(g)[0];
  const mouth = span(ms.chew) < span(ms.flat) ? ms.chew : ms.flat;
  const [e0, e1] = inkRows(eye);
  const [m0, m1] = inkRows(mouth);
  // rows that stay together: a row of air, the eyes (with glasses), a row of air, the mouth
  const keep = new Set<number>();
  const eyeEnd = senior ? f.ey + eh : f.ey + e1;
  for (let y = f.ey + e0 - 1; y <= eyeEnd; y++) keep.add(y);
  if (eyeEnd + 1 < f.my + m0) keep.add(eyeEnd + 1);
  for (let y = f.my + m0; y <= f.my + m1; y++) keep.add(y);
  // the feet stay; with a hat only rows below the hat line go (the hat moves down with the head)
  const top = hatted ? art.hat[1] + 1 : Math.max(1, inside.findIndex((r) => r.some(Boolean)) + 1);
  const ext = (r: boolean[]): [number, number] | null => {
    const a = r.indexOf(true);
    return a < 0 ? null : [a, r.lastIndexOf(true)];
  };
  let rows = s.map((_, orig) => orig);
  const want = duckDrop(h);
  while (h - rows.length < want) {
    let best = -1;
    let bestCost = Infinity;
    for (let i = 0; i < rows.length; i++) {
      const y = rows[i];
      if (y < top || y === h - 1 || keep.has(y)) continue;
      const prev = i > 0 ? inside[rows[i - 1]] : null;
      const next = i + 1 < rows.length ? inside[rows[i + 1]] : null;
      const same = (o: boolean[] | null) => !!o && o.every((v, x) => v === inside[y][x]);
      let cost: number;
      if (same(prev) || same(next)) cost = s[y] === s[rows[i - 1]] || s[y] === s[rows[i + 1]] ? 0 : 0.5;
      else {
        const a = prev && ext(prev);
        const b = next && ext(next);
        const jump = a && b ? Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) : 4;
        cost = jump <= 1 ? 1 : 2 + jump;
      }
      // lower rows first: it crouches
      cost -= y * 0.001;
      if (cost < bestCost) {
        bestCost = cost;
        best = i;
      }
    }
    if (best < 0) break;
    rows = rows.filter((_, i) => i !== best);
  }
  // the new shape, its outline drawn again; inside it the body's own shading and lines
  const lost = h - rows.length;
  const m = [...Array.from({ length: lost }, () => Array<boolean>(w).fill(false)), ...rows.map((y) => inside[y])];
  const src = [...Array.from({ length: lost }, () => '.'.repeat(w)), ...rows.map((y) => s[y])];
  const edge = (g: boolean[][], x: number, y: number) => {
    const on = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < w && yy < h && g[yy][xx];
    return !on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1);
  };
  // pixels on the edge of the body before keep what they were; only newly bared ones get the outline
  const wasEdge = [...Array.from({ length: lost }, () => Array<boolean>(w).fill(false)), ...rows.map((y) => inside[y].map((v, x) => v && edge(inside, x, y)))];
  s = m.map((r, y) =>
    r
      .map((v, x) => {
        if (!v) return '.';
        const c = src[y][x];
        if (edge(m, x, y) && !wasEdge[y][x]) return '#';
        return c === '#' || c === '+' ? c : '.';
      })
      .join(''),
  );
  // where a row of the body is now: every row taken out below it moves it down by one
  const removed = [...Array(h).keys()].filter((y) => !rows.includes(y));
  const pos = (y: number) => y + removed.filter((r) => r > y).length;
  const eyeTop = pos(f.ey + e0) - e0;
  s = stamp(s, eye, f.ex, eyeTop);
  s = stamp(s, eye, f.rx, eyeTop, true);
  s = stamp(s, mouth, f.mx, pos(f.my + m0) - m0);
  if (senior) {
    const ew = eyes.open[0].length;
    const gy = eyeTop + eh - 1;
    const rim: Sprite = ['#' + '.'.repeat(ew) + '#', '.' + '#'.repeat(ew) + '.'];
    s = stamp(s, rim, f.ex - 1, gy);
    s = stamp(s, rim, f.rx - 1, gy);
    const bx0 = f.ex + ew + 1;
    const bx1 = f.rx - 2;
    if (bx1 >= bx0) s = stamp(s, ['#'.repeat(bx1 - bx0 + 1)], bx0, gy);
  }
  // the hat sits on the head line, which moved down with the rows taken out below it
  return { sprite: solid(s), hat: [art.hat[0], pos(art.hat[1])] };
}

/**
 * One animation frame of a creature. Seniors wear round glasses. With `hatted`, ears / tufts on top of the head are
 * replaced by the form's bald top, so a hat sits cleanly on the head.
 */
export function petFrame(form: FormId, frame: FrameName, senior = false, hatted = false): PetFrame {
  const key = `${form}/${frame}/${senior ? 1 : 0}/${hatted ? 1 : 0}`;
  const hit = frameCache.get(key);
  if (hit) return hit;
  if (frame === 'duck' && form !== 'egg') {
    const d = duckFrame(form, senior, hatted);
    frameCache.set(key, d);
    return d;
  }
  const art = ART[form];
  const w = Math.max(...art.body.map((r) => r.length));
  let s = pad(frame === 'happy' && art.cheer ? art.cheer : art.body, w);
  if (hatted && art.bald) s = [...pad(art.bald, w), ...s.slice(art.bald.length)];
  let dy = 0;
  if (form === 'egg') {
    if (frame === 'wobble') s = s.map((r, y) => (y < 7 ? (r.slice(1) + '.') : r));
    if (frame === 'crack1' || frame === 'crack2') s = stamp(s, EGG_CRACK1, 4, 2);
    if (frame === 'crack2') s = stamp(s, EGG_CRACK2, 1, 6);
  } else if (SQUASHED.includes(frame)) {
    s = ['.'.repeat(w), ...s.slice(0, art.squash), ...s.slice(art.squash + 1)];
    dy = 1;
  }
  const f = art.face;
  if (f && form !== 'egg') {
    const [eyeState, mouthState, cheeks] = FACE_OF[frame];
    const eyes = EYES[f.eye];
    // parts above the removed row move down with it
    const at = (y: number) => y + (dy && y < art.squash ? 1 : 0);
    s = stamp(s, eyes[eyeState], f.ex, at(f.ey));
    s = stamp(s, eyes[eyeState], f.rx, at(f.ey), true);
    const brow = f.brows;
    if (brow) {
      // mean eyes carry their brow in the glyph: grey it instead of adding one above
      const by = at(f.ey) + (f.eye === 'mean' ? 0 : -2);
      // on a half-tone area (headband, hair) a grey brow would vanish: draw it dark there
      const onto = (b: Sprite, x: number) => b.map((r, j) => [...r].map((c, i) => (c === '+' && s[by + j]?.[x + i] === '+' ? '#' : c)).join(''));
      const rxb = f.rx + eyes.open[0].length - brow[0].length;
      s = stamp(s, onto(brow, f.ex), f.ex, by);
      s = stamp(s, onto(mirror(brow), rxb), rxb, by);
    }
    const m = MOUTHS[f.mouth][mouthState === 'idle' ? (f.idleMouth ?? 'smile') : mouthState];
    s = stamp(s, m, f.mx, at(f.my));
    if (cheeks) for (const [cx, cy] of f.cheeks ?? []) s = stamp(s, ['++'], cx, at(cy));
    if (senior) {
      // half-moon reading glasses under the eyes, joined by a bridge, and grey brows above
      const ew = eyes.open[0].length;
      const eh = eyes.open.length;
      const gy = at(f.ey) + eh - 1;
      const rim: Sprite = ['#' + '.'.repeat(ew) + '#', '.' + '#'.repeat(ew) + '.'];
      s = stamp(s, rim, f.ex - 1, gy);
      s = stamp(s, rim, f.rx - 1, gy);
      const bx0 = f.ex + ew + 1;
      const bx1 = f.rx - 2;
      if (bx1 >= bx0) s = stamp(s, ['#'.repeat(bx1 - bx0 + 1)], bx0, gy);
      if (f.eye !== 'mean') {
        const by = at(f.ey) - 2;
        const b = eyes.brow;
        const rxb = f.rx + ew - b[0].length;
        if (by >= 0) {
          s = stamp(s, b, f.ex, by);
          s = stamp(s, mirror(b), rxb, by);
        }
      }
    }
  }
  const out = { sprite: solid(s), hat: [art.hat[0], art.hat[1] + (dy && art.hat[1] < art.squash ? 1 : 0)] as [number, number] };
  frameCache.set(key, out);
  return out;
}

/** Shortcut: the sprite of one frame. */
export function petSprite(form: FormId, frame: FrameName = 'idle0', senior = false): Sprite {
  return petFrame(form, frame, senior).sprite;
}

/** A black silhouette (lexicon: forms not discovered yet). */
export function silhouette(s: Sprite): Sprite {
  return s.map((r) => r.replace(/[#+o]/g, '+'));
}

/** Still image of every creature (lexicon, history, friends): the idle pose. */
export const PETS = Object.fromEntries((Object.keys(ART) as FormId[]).map((f) => [f, petSprite(f)])) as Record<FormId, Sprite>;

// ---------- hats (the bottom row rests on the head) ----------

export const HATS: Record<string, Sprite> = {
  schleife: [
    '###.....###',
    '#++##.##++#',
    '#+++###+++#',
    '#++##.##++#',
    '###.....###',
  ],
  blume: [
    '..##.##..',
    '.#++#++#.',
    '##+#+#+##',
    '#++#.#++#',
    '##+#+#+##',
    '.#++#++#.',
    '..##.##..',
  ],
  muetze: [
    '....###....',
    '....#+#....',
    '...#####...',
    '..#.....#..',
    '.#..+.+..#.',
    '#..+...+..#',
    '###########',
    '#+#+#+#+#+#',
    '###########',
  ],
  zylinder: [
    '..#######..',
    '..#.....#..',
    '..#....+#..',
    '..#...++#..',
    '..#######..',
    '..#+++++#..',
    '###########',
    '.#########.',
  ],
  diadem: [
    '.....#.....',
    '....#+#....',
    '.#..#+#..#.',
    '#+#..#..#+#',
    '.#.#.#.#.#.',
    '###########',
  ],
  krone: [
    '#....#....#',
    '##..#+#..##',
    '#+#.#+#.#+#',
    '#++#+++#++#',
    '#+++++++++#',
    '###########',
  ],
};

// ---------- food and toys ----------

/** Food and toys share one 10×10 grid (bottom-aligned), so shop tiles, menus and the room show them alike. */
export const ITEM_SIZE = 10;

export const FOOD: Record<string, Sprite> = {
  meal: [
    '........#.',
    '.......#.#',
    '..#####.#.',
    '.#+#+#+#..',
    '##########',
    '#........#',
    '#+.......#',
    '.#+.....#.',
    '..######..',
    '...####...',
  ],
  snack: [
    '..........',
    '..........',
    '#........#',
    '##.####.##',
    '#+#+##+#+#',
    '#+#++++#+#',
    '#+#+##+#+#',
    '##.####.##',
    '#........#',
    '..........',
  ],
  apfel: [
    '....#.##..',
    '....#+++#.',
    '.###.####.',
    '#...#....#',
    '#........#',
    '#.......+#',
    '#......++#',
    '.#....++#.',
    '.#+++++##.',
    '..##..##..',
  ],
  eis: [
    '...####...',
    '..#....#..',
    '.#......#.',
    '.#....++#.',
    '#+#.++#+.#',
    '.########.',
    '..#+.+.#..',
    '..#.+.+#..',
    '...#+.#...',
    '....##....',
  ],
  suppe: [
    '..#..#....',
    '.#..#....#',
    '..#..#..#.',
    '.#..#..#..',
    '##########',
    '#++++++++#',
    '#........#',
    '.#......#.',
    '..######..',
    '...####...',
  ],
  kuchen: [
    '....#.....',
    '...#+#....',
    '....#.....',
    '....#.....',
    '.########.',
    '#+#+#+#+##',
    '#........#',
    '#++++++++#',
    '#........#',
    '##########',
  ],
  sushi: [
    '..........',
    '..........',
    '.########.',
    '#++.##.++#',
    '#+.+##+.+#',
    '#+++##+++#',
    '.#..##..#.',
    '#.+.##.+.#',
    '#...##...#',
    '.########.',
  ],
};

export const TOY: Record<string, Sprite> = {
  ball: [
    '...####...',
    '.##+..+##.',
    '.#++..++#.',
    '#+++..+++#',
    '#+++..+++#',
    '#+++..+++#',
    '#+++..+++#',
    '.#++..++#.',
    '.##+..+##.',
    '...####...',
  ],
  kreisel: [
    '....##....',
    '....##....',
    '..######..',
    '.#++++++#.',
    '##########',
    '#.#.##.#.#',
    '.########.',
    '..#++++#..',
    '...#++#...',
    '....##....',
  ],
  trampolin: [
    '..........',
    '..........',
    '..........',
    '.########.',
    '#+#+#+#+##',
    '.########.',
    '.#.#..#.#.',
    '.#......#.',
    '.#......#.',
    '##......##',
  ],
  teddy: [
    '.##....##.',
    '#++####++#',
    '.#......#.',
    '.#.#..#.#.',
    '.#..##..#.',
    '..#.++.#..',
    '##.####.##',
    '#+#....#+#',
    '.##.++.##.',
    '..##..##..',
  ],
};

// ---------- symbols ----------

export const POOP: Sprite = ['...#...', '..#+#..', '.#####.', '.#+.+#.', '#######', '#+...+#', '#######'];
/** Sick: a thermometer (no skull). */
export const SICK: Sprite = ['.#.', '#.#', '#.#', '#+#', '#+#', '#+#', '###', '###', '.#.'];
export const HEART: Sprite = ['.##.##.', '#++#++#', '#+++++#', '.#+++#.', '..#+#..', '...#...'];
export const HEART_FULL: Sprite = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
export const HEART_EMPTY: Sprite = ['.##.##.', '#..#..#', '#.....#', '.#...#.', '..#.#..', '...#...'];
export const HEART_SMALL: Sprite = ['#.#', '###', '.#.'];
export const NOTE: Sprite = ['..###', '..#.#', '..#..', '###..', '###..'];
export const STAR: Sprite = ['..#..', '..#..', '#####', '.###.', '.#.#.'];
/** Spiky ball (Sterne: do not catch); solid, unlike the airy STAR / TWINKLE. */
export const SPIKE: Sprite = ['#.#.#', '.###.', '#####', '.###.', '#.#.#'];
export const SPARK: Sprite = ['..#..', '.....', '#.#.#', '.....', '..#..'];
export const TWINKLE: Sprite = ['.#.', '###', '.#.'];
export const ANGER: Sprite = ['.#.#.', '##.##', '.....', '##.##', '.#.#.'];
export const DROP: Sprite = ['.#.', '.#.', '#+#', '###', '.#.'];
export const SWEAT: Sprite = ['.#', '#+', '##'];
export const CANE: Sprite = ['.##.', '#..#', '#..#', '...#', '...#', '...#', '...#', '...#', '...#', '...#', '...#'];
export const COIN: Sprite = ['.###.', '#+#+#', '#+#++', '#+#+#', '.###.'];
export const Z_BIG: Sprite = ['####', '..#.', '.#..', '####'];
export const Z_SMALL: Sprite = ['###', '.#.', '###'];
export const SYRINGE: Sprite = ['#.........', '##.#####..', '.##+++++##', '##.#####..', '#.........'];
export const PLASTER: Sprite = ['.#####.', '#+#.#+#', '#+.#.+#', '#+#.#+#', '.#####.'];
export const BOLT: Sprite = ['...##', '..##.', '.###.', '####.', '..##.', '.##..', '.#...'];
export const HALO: Sprite = ['.#####.', '#.....#', '.#####.'];
export const BUBBLE: Sprite = [
  '.###########.',
  '#...........#',
  '#...........#',
  '#...........#',
  '#...........#',
  '#...........#',
  '#...........#',
  '#...........#',
  '#...........#',
  '.####.######.',
  '....#.#......',
  '.....#.......',
];
export const SHELL_TOP: Sprite = ['....####....', '...#....#...', '..#......#..', '.#..++....#.', '.#.++++...#.', '#...++.....#', '#.#...#..#.#', '.#.#.#.##.#.'];
export const SHELL_BOTTOM: Sprite = ['..#.#.#..#..', '.#.#.#.##.#.', '#..........#', '#.+.......+#', '.#++.....+#.', '.#+++...++#.', '..##++++##..', '....####....'];

/** For the contact sheet / tests: every symbol by name. */
export const MISC: Record<string, Sprite> = {
  POOP, SICK, HEART, HEART_FULL, HEART_EMPTY, HEART_SMALL, NOTE, STAR, SPIKE, SPARK, TWINKLE, ANGER, DROP, SWEAT, CANE, COIN,
  Z_BIG, Z_SMALL, SYRINGE, PLASTER, BOLT, HALO, SHELL_TOP, SHELL_BOTTOM,
};

/** 9×9 icons for the device buttons (B may draw its own). */
export const ICONS: Record<string, Sprite> = {
  feed: ['..#...#..', '.#.#.#.#.', '.#.#.#.#.', '..#...#..', '..#...#..', '..#...#..', '..#...#..', '..#...#..', '..#...#..'],
  light: ['...###...', '..#...#..', '.#.....#.', '.#.....#.', '.#.....#.', '..#...#..', '...###...', '...###...', '....#....'],
  play: ['...###...', '..#.#.#..', '.#..#..#.', '.#######.', '.#..#..#.', '..#.#.#..', '...###...', '.........', '#########'],
  medicine: ['....#....', '...###...', '....#....', '..#####..', '..#...#..', '..#.#.#..', '..#...#..', '..#...#..', '..#####..'],
  clean: ['.......#.', '......#..', '.....#...', '....#....', '...#.....', '..###....', '.#####...', '#######..', '#.#.#.#..'],
  status: ['#########', '#.......#', '#.##.##.#', '#.#####.#', '#..###..#', '#...#...#', '#.......#', '#########', '.........'],
  scold: ['....#....', '...###...', '...###...', '...###...', '....#....', '....#....', '.........', '....#....', '.........'],
  praise: ['.........', '.#.....#.', '#.#...#.#', '.........', '.........', '.#.....#.', '..#...#..', '...###...', '.........'],
  call: ['....#....', '...###...', '..#####..', '..#####..', '..#####..', '.#######.', '#########', '.........', '....#....'],
};

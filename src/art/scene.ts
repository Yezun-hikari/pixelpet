/** Draws the pet's room on the LCD: the pet walking around, animations, poop, symbols, special scenes. */
import type { FormId, Game } from '../game/types.ts';
import { H, Lcd, W } from './lcd.ts';
import {
  ANGER,
  ART,
  BOLT,
  CANE,
  DROP,
  FOOD,
  HALO,
  HATS,
  HEART,
  HEART_SMALL,
  NOTE,
  petFrame,
  PLASTER,
  POOP,
  SHELL_BOTTOM,
  solid,
  SHELL_TOP,
  SICK,
  SPARK,
  STAR,
  SWEAT,
  SYRINGE,
  TOY,
  TWINKLE,
  Z_BIG,
  Z_SMALL,
  type FrameName,
  type Sprite,
} from './sprites.ts';

export type AnimKind = 'eat' | 'happy' | 'sad' | 'refuse' | 'clean' | 'heal' | 'hatch' | 'evolve' | 'toy' | 'marry' | 'dose' | 'scold' | 'praise' | 'poke' | 'wake';

/** What an action changed, shown as a small bar that fills (or empties) from the old to the new value (0..100). */
export interface Gain {
  what: 'hunger' | 'happy' | 'health' | 'discipline';
  from: number;
  to: number;
}

export interface Anim {
  kind: AnimKind;
  start: number;
  item?: string;
  /** 'marry': the pet that moves out and its partner (the room already holds the new egg). */
  look?: Look;
  partner?: Look;
  gain?: Gain;
  /** 'scold': the pet had a whim and learned something (else it is just sad). */
  learned?: boolean;
  /** 'clean': how many heaps are wiped away (the room holds none any more). */
  poop?: number;
  /** 'evolve': the form before. */
  from?: FormId;
}

export const ANIM_MS: Record<AnimKind, number> = {
  eat: 2600,
  happy: 2000,
  sad: 2000,
  refuse: 1600,
  clean: 1700,
  heal: 2000,
  hatch: 3200,
  evolve: 3400,
  toy: 2800,
  marry: 4000,
  dose: 2000,
  scold: 2400,
  praise: 2200,
  poke: 700,
  wake: 2200,
};

/** What a pet looks like for drawing: also used for friends' pets from their public profile. */
export interface Look {
  form: FormId;
  hat: string | null;
  bg: string | null;
  senior: boolean;
}

/** Hands of the player (scold, praise) and the morning sun. */
const FINGER: Sprite = ['..##.....', '.#oo#....', '.#oo#....', '.#oo####.', '###o#o#o#', '#oo#oooo#', '#ooooooo#', '.#ooooo#.', '..#####..'];
const PALM: Sprite = ['..#####..', '.#ooooo##', '#ooooooo#', '#o#o#o###', '.#.#.#...'];
const SUN: Sprite = ['....#....', '.#.....#.', '...###...', '..#++o#..', '#.#+oo#.#', '..#ooo#..', '...###...', '.#.....#.', '....#....'];

/** Bottom row of the pet's feet in the room. */
export const GROUND = 40;

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Width and height of a form's sprite. */
export function petSize(form: FormId): { w: number; h: number } {
  const b = ART[form].body;
  return { w: Math.max(...b.map((r) => r.length)), h: b.length };
}

/** A name for numeric frames (old callers): even = idle0, odd = idle1. */
const frameName = (f: number | FrameName): FrameName => (typeof f === 'number' ? (f % 2 ? 'idle1' : 'idle0') : f);

/**
 * Draws the pet with its top-left corner at (x, y). `frame` is a frame name or a number (breathing).
 * Hats sit on the head; seniors get a cane on the side they look at.
 */
export function drawPet(lcd: Lcd, look: Look, x: number, y: number, frame: number | FrameName, flip: boolean, ghost = false, cane = true): void {
  const fn = frameName(frame);
  const hatted = !!(look.hat && HATS[look.hat] && look.form !== 'egg');
  const f = petFrame(look.form, look.form === 'egg' && !['wobble', 'crack1', 'crack2'].includes(fn) ? 'idle0' : fn, look.senior, hatted);
  const w = f.sprite[0].length;
  x = Math.round(x);
  y = Math.round(y);
  if (cane && look.senior && look.form !== 'egg' && !ghost) {
    const cy = y + f.sprite.length - CANE.length;
    lcd.sprite(CANE, flip ? x - 3 : x + w - 1, cy, { flip });
  }
  lcd.sprite(f.sprite, x, y, ghost ? { flip, all: 2 } : { flip });
  if (hatted && look.hat) {
    const hat = HATS[look.hat];
    const hw = hat[0].length;
    const cx = flip ? w - 1 - f.hat[0] : f.hat[0];
    lcd.sprite(HAT_SOLID[look.hat], x + cx - (hw >> 1), y + f.hat[1] - hat.length + 1, ghost ? { all: 2 } : {});
  }
}

const HAT_SOLID = Object.fromEntries(Object.entries(HATS).map(([k, v]) => [k, solid(v)])) as Record<string, Sprite>;

/** Draws the pet standing on `ground` with its centre at `cx`. Returns the top-left corner. */
export function drawPetAt(lcd: Lcd, look: Look, cx: number, ground: number, frame: number | FrameName, flip: boolean, ghost = false): { x: number; y: number; w: number; h: number } {
  const { w, h } = petSize(look.form);
  const x = Math.round(cx - w / 2);
  const y = Math.round(ground - h + 1);
  drawPet(lcd, look, x, y, frame, flip, ghost);
  return { x, y, w, h };
}

// ---------- backgrounds (half tone, quiet) ----------

const hash = (x: number, y: number) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** The plain room (no background bought): back wall with a window and a plant, baseboard, floor. */
function drawPlainRoom(lcd: Lcd, t: number): void {
  // baseboard (wall meets floor) and the floor edge in front
  for (let x = 0; x < W; x++) lcd.px(x, 29, 2);
  for (let x = 0; x < W; x += 2) lcd.px(x, 31, 2);
  for (let x = 1; x < W; x += 4) lcd.px(x, 44, 2);
  // window with a cross and a cloud drifting by
  lcd.rect(5, 5, 14, 12, 2);
  for (let i = 1; i < 13; i++) lcd.px(5 + i, 11, 2);
  for (let j = 1; j < 11; j++) lcd.px(12, 5 + j, 2);
  const cx = 6 + (Math.floor(t / 1500) % 12);
  for (const [dx, dy] of [[0, 2], [1, 1], [2, 1], [3, 2]] as const) if (cx + dx > 5 && cx + dx < 18 && cx + dx !== 12) lcd.px(cx + dx, 5 + dy + 1, 2);
  // a picture frame and a plant in a pot on the right wall
  lcd.rect(48, 7, 8, 7, 2);
  lcd.sprite(['.#..', '#.#.', '...#'], 50, 9, { value: 2 });
  lcd.sprite(['.#.#.', '#.#.#', '.###.', '..#..', '#####', '.#.#.', '.###.'], 57, 22, { value: 2 });
}

export function drawBackground(lcd: Lcd, bg: string | null, t: number): void {
  if (!bg) {
    drawPlainRoom(lcd, t);
    return;
  }
  if (bg === 'punkte') {
    for (let y = 2; y < H; y += 8)
      for (let x = ((y >> 3) % 2) * 4 + 1; x < W; x += 8) {
        lcd.px(x, y, 2);
        lcd.px(x + 1, y, 2);
        lcd.px(x, y + 1, 2);
        lcd.px(x + 1, y + 1, 2);
      }
  } else if (bg === 'sterne') {
    // crescent moon
    lcd.sprite(['.###', '##..', '#...', '#...', '##..', '.###'], 54, 3, { value: 2 });
    for (let i = 0; i < 14; i++) {
      const x = Math.floor(hash(i, 1) * (W - 4)) + 1;
      const y = Math.floor(hash(i, 2) * 30) + 1;
      const tw = Math.floor(t / 700 + i) % 5 === 0;
      if (tw) lcd.sprite(TWINKLE, x - 1, y - 1, { value: 2 });
      else lcd.px(x, y, 2);
    }
  } else if (bg === 'wiese') {
    // drifting cloud, hills, grass and flowers
    const cx = Math.round(((t / 400) % (W + 20)) - 14);
    lcd.sprite(['...####....', '.##....##..', '#........##', '.#########.'], cx, 4, { value: 2 });
    for (let x = 0; x < W; x++) {
      const hill = Math.round(33 + Math.sin(x / 9) * 2 + Math.sin(x / 4 + 1) * 0.6);
      lcd.px(x, hill, 2);
    }
    // a tree on the hill, grass tufts, flowers
    lcd.sprite(['..###..', '.#####.', '#######', '#######', '.#####.', '...#...', '...#...', '...#...'], 52, 23, { value: 2 });
    for (let x = 0; x < W; x += 3) if (hash(x, 9) < 0.6) lcd.sprite(['#.#', '.#.'], x, 43 + (hash(x, 3) < 0.5 ? 1 : 0), { value: 2 });
    for (let x = 1; x < W; x += 5) if (hash(x, 4) < 0.5) lcd.px(x, 37 + Math.floor(hash(x, 5) * 3), 2);
    for (const fx of [3, 44]) lcd.sprite(['.#.', '#.#', '.#.', '.#.'], fx, 36, { value: 2 });
  } else if (bg === 'schloss') {
    // a castle on the horizon: two towers with waving flags, battlements, a gate
    const castle = [
      '.#.....................#.',
      '.##....................##',
      '.#.....................#.',
      '###...................###',
      '#.#...................#.#',
      '#####.#.#.#.#.#.#.#.#####',
      '#...#################...#',
      '#.#.#...............#.#.#',
      '#...#.......#.......#...#',
      '#...#......###......#...#',
      '#...#.....#...#.....#...#',
      '#...#.....#...#.....#...#',
      '#...#.....#...#.....#...#',
    ];
    const wave = Math.floor(t / 400) % 2;
    const cx0 = 20;
    lcd.sprite(castle, cx0, 18, { value: 2 });
    lcd.sprite(wave ? ['##', '#.'] : ['#.', '##'], cx0 + 2, 18, { value: 2 });
    lcd.sprite(wave ? ['##', '#.'] : ['#.', '##'], cx0 + 24, 18, { value: 2 });
    for (let x = 0; x < W; x++) lcd.px(x, 31, 2);
    for (let i = 0; i < 6; i++) lcd.px(Math.floor(hash(i, 21) * W), 4 + Math.floor(hash(i, 22) * 10), 2);
  } else if (bg === 'wellen') {
    // beach: sun, birds, the sea on the horizon, the pet stands on the sand
    lcd.sprite(['.###.', '#####', '#####', '#####', '.###.'], 6, 4, { value: 2 });
    const bx = Math.round(((t / 250) % (W + 10)) - 5);
    lcd.sprite(['#.#.#', '.#.#.'], bx, 9, { value: 2 });
    for (let x = 0; x < W; x++) {
      lcd.px(x, 20, 2);
      for (const [y0, sp, ph] of [[23, 320, 0], [27, 240, 2]] as const) {
        const y = Math.round(y0 + Math.sin((x + t / sp) / 3 + ph));
        lcd.px(x, y, 2);
      }
      // wet sand line
      if ((x + Math.floor(t / 400)) % 6 < 4) lcd.px(x, 31, 2);
    }
    for (let i = 0; i < 10; i++) lcd.px(Math.floor(hash(i, 11) * W), 35 + Math.floor(hash(i, 12) * 10), 2);
    lcd.sprite(['.#.#.', '..#..', '#####', '.###.'], 4, 41, { value: 2 });
  }
}

// ---------- scene state ----------

export interface SceneState {
  /** pet centre x */
  x: number;
  dir: 1 | -1;
  /** current walk: from → to between t0 and t1 */
  from: number;
  to: number;
  t0: number;
  t1: number;
  /** next decision */
  nextMove: number;
  blinkAt: number;
  /** the egg was touched: when, and how warm it is by now (0..1, fades) */
  touchedAt: number;
  warm: number;
  /** tiny particles (crumbs, hearts) */
  fx: { x: number; y: number; vx: number; vy: number; s: Sprite; until: number; v: number }[];
}

export function newSceneState(): SceneState {
  return { x: 28, dir: 1, from: 28, to: 28, t0: 0, t1: 0, nextMove: 0, blinkAt: 0, touchedAt: 0, warm: 0, fx: [] };
}

/** Moves the pet around (eased walks, pauses). Returns the current centre x and whether it is walking. */
function wander(st: SceneState, now: number, minX: number, maxX: number): { x: number; walking: boolean } {
  if (now < st.t1) {
    const k = ease(clamp((now - st.t0) / (st.t1 - st.t0), 0, 1));
    st.x = st.from + (st.to - st.from) * k;
    return { x: st.x, walking: true };
  }
  st.x = st.to;
  // (something needs its place now, e.g. a heap: it walks aside)
  const aside = st.x < minX || st.x > maxX;
  if (aside || now >= st.nextMove) {
    const r = Math.random();
    if (aside || r < 0.65) {
      // walk somewhere
      let to = minX + Math.random() * (maxX - minX);
      if (Math.abs(to - st.x) < 6) to = st.x + (to < st.x ? -8 : 8);
      to = Math.round(clamp(to, Math.ceil(minX), Math.floor(maxX)));
      st.from = st.x;
      st.to = to;
      st.dir = to >= st.x ? 1 : -1;
      st.t0 = now;
      st.t1 = now + 500 + Math.abs(to - st.x) * 90;
      st.nextMove = st.t1 + 900 + Math.random() * 2200;
    } else {
      // look around
      if (r < 0.85) st.dir = st.dir > 0 ? -1 : 1;
      st.nextMove = now + 1200 + Math.random() * 1800;
    }
  }
  return { x: st.x, walking: false };
}

/** Brings the pet quickly to `x` – it never jumps – and leaves it there. */
function moveTo(st: SceneState, now: number, dt: number, x: number): number {
  st.x += clamp(x - st.x, -90 * dt, 90 * dt);
  st.from = st.to = st.x;
  st.t0 = st.t1 = 0;
  st.nextMove = Math.max(st.nextMove, now + 700);
  return st.x;
}

/** Things come and go: 0 = out of the picture, 1 = in place (`at` of `ms`, `move` ms for each way). */
const comeGo = (at: number, ms: number, move = 280): number => clamp(Math.min(at, ms - at) / move, 0, 1);

/** Takes away the share `k` of all pixels, grain by grain. */
function dissolve(lcd: Lcd, k: number): void {
  if (k > 0) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (hash(x, y) < k) lcd.px(x, y, 0);
}

export function blinking(st: SceneState, now: number): boolean {
  if (now > st.blinkAt + 160) st.blinkAt = now + 2200 + Math.random() * 3200;
  return now >= st.blinkAt;
}

function addFx(st: SceneState, now: number, x: number, y: number, s: Sprite, vx: number, vy: number, life: number, v = 1): void {
  st.fx.push({ x, y, vx, vy, s, until: now + life, v });
}

function drawFx(lcd: Lcd, st: SceneState, now: number, dt: number): void {
  st.fx = st.fx.filter((f) => f.until > now);
  for (const f of st.fx) {
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    lcd.sprite(f.s, f.x, f.y, { value: f.v });
  }
}

/** True once every `ms` of an animation (`at`: its time now, `dt`: seconds since the last frame), `phase` ms into it. */
const every = (at: number, dt: number, ms: number, phase = 0): boolean => Math.floor((at - phase) / ms) !== Math.floor((at - phase - dt * 1000) / ms);

/** Food with round bites taken out of its left side (the side facing the pet); the bite edge gets an outline. */
export function bitten(s: Sprite, bites: number): Sprite {
  if (!bites) return s;
  const h = s.length;
  const w = s[0].length;
  const r = Math.max(2, h / 2.2);
  const gone = (x: number, y: number) => {
    for (let i = 0; i < bites; i++) {
      const cx = -r / 2 + i * (w / 3.2);
      const cy = i % 2 ? h * 0.35 : h * 0.6;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) return true;
    }
    return false;
  };
  if (bites >= 4) return s.map((row) => '.'.repeat(row.length));
  return s.map((row, y) =>
    [...row]
      .map((c, x) => {
        if (c === '.') return c;
        if (gone(x, y)) return '.';
        const edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => gone(x + dx, y + dy) && x + dx >= 0 && y + dy >= 0 && y + dy < h);
        return edge ? '#' : c;
      })
      .join(''),
  );
}

/** The heaps in their corner; `clipX`: everything from there on is wiped away already. */
function drawPoops(lcd: Lcd, n: number, now: number, clipX = W): void {
  const spots: [number, number][] = [
    [55, GROUND - 6],
    [47, GROUND - 6],
    [55, GROUND - 14],
    [47, GROUND - 14],
  ];
  const left = (sp: Sprite, x: number) => (x + sp[0].length <= clipX ? sp : sp.map((r) => r.slice(0, Math.max(0, clipX - x))));
  spots.slice(0, n).forEach(([x, y], i) => {
    lcd.sprite(left(POOP, x), x, y);
    // wavy stink lines
    const ph = Math.floor(now / 300 + i) % 2;
    const a = ph ? ['#.', '.#', '#.'] : ['.#', '#.', '.#'];
    const b = ph ? ['.#', '#.', '.#'] : ['#.', '.#', '#.'];
    lcd.sprite(left(a, x + 1), x + 1, y - 5, { value: 2 });
    lcd.sprite(left(b, x + 4), x + 4, y - 6, { value: 2 });
  });
}

let lastNow = 0;

/** One frame of the room. `now` is wall time in ms. */
export function drawRoom(lcd: Lcd, g: Game, st: SceneState, anim: Anim | null, now: number): { dark: boolean } {
  const dt = clamp((now - lastNow) / 1000, 0, 0.1);
  lastNow = now;
  const p = g.pet;
  lcd.clear();
  const look: Look = { form: p.form, hat: g.hat, bg: g.bg, senior: p.stage === 'senior' };
  let a = anim && now - anim.start < ANIM_MS[anim.kind] ? anim : null;
  // whoever sleeps goes on sleeping (only cleaning and medicine are seen)
  if (a && p.asleep && !['clean', 'heal', 'dose'].includes(a.kind)) a = null;
  const at = a ? now - a.start : 0;
  const k = a ? at / ANIM_MS[a.kind] : 0;
  const tick = Math.floor(now / 500);

  if (g.daycare) {
    drawDaycare(lcd, now);
    return { dark: false };
  }
  if (p.stage === 'gone') {
    drawStarJourney(lcd, look, now);
    return { dark: false };
  }
  if (a?.kind === 'hatch') {
    moveTo(st, now, 1, 32);
    drawHatch(lcd, look, at, now);
    drawFx(lcd, st, now, dt);
    return { dark: false };
  }
  if (a?.kind === 'marry') {
    drawMarry(lcd, a.look ?? look, at, now, st.x, a.partner);
    return { dark: false };
  }
  if (p.stage === 'egg') {
    drawEgg(lcd, look, p.stageMin, now, st);
    drawFx(lcd, st, now, dt);
    return { dark: false };
  }
  if (a?.kind === 'evolve') {
    drawEvolve(lcd, look, a.from ?? p.form, at, now, moveTo(st, now, dt, 32), p.poop);
    return { dark: false };
  }

  // lights off → dark screen, a sleeping pet glows faintly
  if (!p.lightsOn) {
    const cx = moveTo(st, now, 0, st.x);
    if (p.asleep) {
      const box = drawPetAt(lcd, look, cx, GROUND, Math.floor(now / 900) % 2 ? 'sleep0' : 'sleep1', st.dir < 0);
      drawZzz(lcd, box.x + box.w, box.y - 2, now);
    } else {
      // awake in the dark: only the eyes blink
      const open = Math.floor(now / 1700) % 4 !== 0;
      if (open) {
        lcd.rect(cx - 5, 30, 2, 2, 1, true);
        lcd.rect(cx + 3, 30, 2, 2, 1, true);
      }
      if (a?.gain) drawGain(lcd, a.gain, at, ANIM_MS[a.kind]);
    }
    return { dark: true };
  }

  const { w, h } = petSize(p.form);
  const half = w / 2;
  const minX = 2 + half + (look.senior ? 3 : 0);
  const maxX = (p.poop ? 45 : 61) - half - (look.senior ? 3 : 0);
  drawBackground(lcd, g.bg, now);
  if (a?.kind === 'clean') {
    // a foamy wipe sweeps from right to left and takes the heaps with it
    const wx = Math.round(W + 4 - ease(k) * (W + 16));
    const n = a.poop ?? 1;
    drawPoops(lcd, n, now, wx);
    for (let y = 0; y < H; y++) lcd.px(wx, y, (y + Math.floor(now / 60)) % 4 ? 1 : 2);
    for (let y = 1; y < H; y += 5) lcd.sprite(['.#.', '#.#', '.#.'], wx + 2 + ((y * 7) % 4), y + ((Math.floor(now / 100) + y) % 3), { value: 2 });
    // where the dirt was it shines
    if (k > 0.45 && k < 0.95) for (let i = 0; i < Math.max(2, n); i++) if (Math.floor(now / 140 + i) % 3) lcd.sprite((Math.floor(now / 140) + i) % 2 ? TWINKLE : SPARK, 49 + (i % 2) * 7, GROUND - 4 - i * 6);
  } else drawPoops(lcd, p.poop, now);

  let cx = st.x;
  let lift = 0;
  let frame: FrameName = 'idle0';
  let flip = st.dir < 0;
  const content = !p.whim && p.happy > 0 && p.hunger > 0;

  if (a) {
    const ms = ANIM_MS[a.kind];
    const inOut = comeGo(at, ms);
    // the bar is in the right corner and things lie in the middle: the pet goes to the left for them
    const left = clamp(32 - half, minX, 24);
    const props = a.gain || (a.kind === 'refuse' && a.item) || a.kind === 'toy' || a.kind === 'scold';
    cx = moveTo(st, now, dt, a.kind === 'toy' ? Math.max(minX, left - 4) : props || a.kind === 'eat' ? left : clamp(st.x, minX, maxX));
    if (props || a.kind === 'eat') {
      flip = false;
      st.dir = 1;
    }
    /** Where a thing stands next to the pet; it falls into the picture and is taken up again. */
    const place = left + half + 3;
    const fall = Math.round((1 - inOut) ** 2 * 48);
    switch (a.kind) {
      case 'eat': {
        // four bites; then it is happy
        const BITE = 520;
        const food = FOOD[a.item ?? 'meal'] ?? FOOD.meal;
        const chew = at - 320;
        const bite = Math.max(0, Math.floor(chew / BITE));
        if (bite < 4) lcd.sprite(bitten(food, bite), place, GROUND - food.length + 1 - (chew < 0 ? fall : 0));
        frame = chew < 0 ? 'idle0' : bite >= 4 ? 'happy' : (chew % BITE) / BITE < 0.45 ? 'eat0' : 'eat1';
        // every bite: crumbs jump and fall to the floor
        if (chew > 0 && bite < 4 && every(chew, dt, BITE, 240)) for (let i = 0; i < 4; i++) addFx(st, now, place + 1, GROUND - 4, ['#'], -14 + Math.random() * 22, -20 - Math.random() * 14, 620, i % 2 ? 2 : 1);
        for (const f of st.fx) if (f.s.length === 1) f.vy = f.y >= GROUND ? 0 : f.vy + 90 * dt;
        if (bite >= 3 && a.gain?.what === 'happy' && every(at, dt, 280)) addFx(st, now, cx - half + Math.random() * w * 0.7, GROUND - h - 3, HEART_SMALL, -Math.random() * 5, -11, 900);
        break;
      }
      case 'toy': {
        const toy = a.item ?? 'ball';
        const tx = Math.max(minX, left - 4) + half + 5;
        if (toy === 'kreisel') {
          const spin = Math.floor(at / 90) % 3;
          const s = TOY.kreisel.map((r) => (spin === 0 ? r : spin === 1 ? r.replace(/\+/g, 'x').replace(/#/g, '+').replace(/x/g, '#') : r));
          lcd.sprite(s, tx + Math.round(Math.sin(at / 300) * 3), GROUND - s.length + 1 - fall, { flip: spin === 2 });
          frame = Math.floor(at / 400) % 2 ? 'happy' : 'idle0';
        } else if (toy === 'teddy') {
          // a hug: teddy next to the pet, hearts rise
          lcd.sprite(TOY.teddy, tx - 7, GROUND - TOY.teddy.length + 1 - fall);
          frame = 'happy';
          if (inOut === 1 && every(at, dt, 500)) addFx(st, now, cx - 3, GROUND - h - 2, HEART_SMALL, -Math.random() * 5, -10, 1000);
        } else if (toy === 'trampolin') {
          // the pet bounces on a trampoline: the mat dips when it lands (three times; then it is folded up)
          const t = at - 300;
          const hop = t > 0 && t < 215 * Math.PI * 3 ? Math.abs(Math.sin(t / 215)) : 0;
          // (the hat, too, stays below the edge of the screen)
          const hat = look.hat ? HATS[look.hat] : undefined;
          const over = hat ? Math.max(0, hat.length - 1 - petFrame(look.form, 'happy', look.senior, true).hat[1]) : 0;
          const top = Math.min(12, GROUND - h - over - 3);
          const up = Math.round(hop * top);
          const dip = up < 2 && inOut === 1 ? 1 : 0;
          const sunk = Math.round((1 - inOut) * 4);
          const mx0 = Math.round(cx - half - 1);
          const mx1 = Math.round(cx + half + 1);
          const my = GROUND - 3 + sunk;
          for (let x = mx0; x <= mx1; x++) lcd.px(x, x === mx0 || x === mx1 ? my : my + dip, 1);
          for (let x = mx0 + 1; x < mx1; x += 2) lcd.px(x, my + 1, 2);
          for (const lx of [mx0 + 1, mx1 - 1]) for (let y = my + 1; y <= GROUND + 1; y++) lcd.px(lx, y, 1);
          lift = Math.max(0, 4 - sunk + up - dip);
          frame = up > 6 ? 'happy' : 'idle1';
          if (up > top - 2 && st.fx.length < 3 && every(at, dt, 260)) addFx(st, now, cx - Math.random() * half, GROUND - h - lift, NOTE, 0, -8, 700, 2);
        } else {
          // the ball bounces, the pet jumps after it
          const by = GROUND - TOY.ball.length + 1 - Math.abs(Math.round(Math.sin(at / 180) * 10));
          lcd.sprite(TOY.ball, tx + Math.round(Math.sin(at / 260) * 3), by - fall);
          lift = inOut === 1 ? Math.abs(Math.round(Math.sin(at / 230) * 4)) : 0;
          frame = lift > 1 ? 'happy' : 'idle0';
        }
        break;
      }
      case 'happy': {
        const hop = (at % 500) / 500;
        lift = at < 1500 ? Math.round(Math.sin(hop * Math.PI) * 6) : 0;
        frame = 'happy';
        if (at < 1500 && every(at, dt, 350)) addFx(st, now, cx - half + Math.random() * w * 0.7, GROUND - h - 4, Math.random() < 0.5 ? HEART_SMALL : NOTE, -Math.random() * 6, -12, 1100);
        break;
      }
      case 'sad': {
        frame = 'sad';
        // a tear falls next to the face, a little cloud above
        lcd.sprite(DROP, cx + half - 1, GROUND - h + 6 + ((at / 12) % 12));
        lcd.sprite(['..###...', '.#...##.', '#......#', '.#######'], cx - 4, Math.max(0, GROUND - h - 8) + (tick % 2) - fall, { value: 2 });
        break;
      }
      case 'refuse': {
        // shakes its head
        frame = 'refuse';
        const food = a.item ? FOOD[a.item] : undefined;
        flip = Math.floor(at / 160) % 2 === 0;
        cx += flip ? -1 : 1;
        lcd.sprite(ANGER, Math.min(W - 6, cx + half), Math.max(0, GROUND - h - 3));
        if (food) {
          lcd.sprite(food, place + 1, GROUND - food.length + 1 - fall);
          lcd.sprite(['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], place + 3, GROUND - food.length - 7 - fall);
        }
        break;
      }
      case 'clean':
        frame = p.sick ? 'sick0' : k > 0.6 ? 'happy' : 'idle0';
        break;
      case 'scold': {
        // a wagging finger; whoever had a whim understands, whoever did nothing is sad
        const talk = at < 1300;
        frame = talk ? (a.learned ? 'refuse' : 'sad') : a.learned ? 'happy' : 'sad';
        if (talk) lcd.sprite(FINGER, place + 1 + (Math.floor(at / 130) % 2) * 2, GROUND - 16 - Math.round((1 - comeGo(at, 1300)) ** 2 * 34));
        else if (!a.learned) lcd.sprite(DROP, cx + half - 1, GROUND - h + 6 + ((at / 12) % 12));
        else if (at < 1900 && every(at, dt, 260)) addFx(st, now, cx - half + Math.random() * w * 0.6, GROUND - h - 5, STAR, -Math.random() * 6, -9, 700);
        break;
      }
      case 'praise': {
        // a hand strokes the head
        frame = 'happy';
        const hat = look.hat ? HATS[look.hat] : undefined;
        const top = GROUND - h + Math.min(1, hat ? ART[look.form].hat[1] - hat.length + 2 : 1);
        lcd.sprite(PALM, cx - 4 + Math.round(Math.sin(at / 170) * 3), Math.max(0, top - 3) - fall);
        if (at < 1500 && every(at, dt, 420)) addFx(st, now, cx - half - 3 + Math.random() * 3, top + 2, HEART_SMALL, -Math.random() * 3, -9, 900);
        break;
      }
      case 'poke': {
        // it was touched: a little hop, eyes shut
        lift = Math.round(Math.sin(Math.min(1, at / 380) * Math.PI) * 4);
        frame = at < 420 ? 'blink' : content ? 'happy' : 'idle0';
        if (at < 420) lcd.sprite(['#', '#', '.', '#'], cx + half + 1, GROUND - h - 3);
        break;
      }
      case 'wake': {
        // the sun comes up and moves on, the pet stretches
        lcd.sprite(SUN, cx < 32 ? 51 : 3, Math.round(k < 0.5 ? 20 - ease(k / 0.5) * 17 : 3 - ease(clamp((k - 0.8) / 0.2, 0, 1)) * 13));
        frame = k < 0.35 ? 'sleep0' : k < 0.5 ? 'blink' : 'happy';
        if (k > 0.5) lift = Math.round(Math.abs(Math.sin((k - 0.5) * Math.PI * 4)) * 3);
        break;
      }
      case 'heal':
      case 'dose': {
        // the syringe comes and goes, a plaster stays for a moment; after one dose of several it is brave, but still ill
        const out = Math.max(1 - k / 0.25, (k - 0.35) / 0.2, 0);
        const y = GROUND - Math.round(h / 2);
        if (k > 0.35) lcd.sprite(PLASTER, cx + half - 6, y - 1);
        if (out < 1) lcd.sprite(SYRINGE, cx + half + 2 + out * (W - cx - half), y - 2, { flip: true });
        if (a.kind === 'dose') frame = k < 0.5 ? 'sick0' : Math.floor(at / 300) % 2 ? 'sick1' : 'blink';
        else {
          frame = k < 0.5 ? 'sick0' : 'happy';
          if (k > 0.55) lcd.sprite(tick % 2 ? SPARK : TWINKLE, tick % 2 ? cx - half - 4 : cx + half + 2, Math.max(0, GROUND - h - (tick % 2 ? 0 : 2)));
        }
        break;
      }
    }
    if (p.asleep) frame = Math.floor(now / 900) % 2 ? 'sleep0' : 'sleep1';
  } else {
    const stays = p.asleep || p.sick > 0 || p.hunger <= 0;
    const walk = stays ? { x: moveTo(st, now, dt / 3, clamp(st.x, minX, maxX)), walking: false } : wander(st, now, minX, maxX);
    cx = walk.x;
    flip = st.dir < 0;
    if (p.asleep) frame = Math.floor(now / 900) % 2 ? 'sleep0' : 'sleep1';
    else if (p.sick) frame = Math.floor(now / 700) % 2 ? 'sick0' : 'sick1';
    else if (walk.walking) {
      frame = Math.floor(now / 220) % 2 ? 'idle1' : 'idle0';
      lift = Math.floor(now / 220) % 2 ? 1 : 0;
    } else if (blinking(st, now)) frame = 'blink';
    else if (p.whim) {
      // a whim: angry look, now and then it turns its back
      frame = 'refuse';
      if (Math.floor(now / 1600) % 3 === 2) flip = !flip;
    } else if (!content) frame = Math.floor(now / 1200) % 2 ? 'sad' : 'idle0';
    else frame = Math.floor(now / 700) % 2 ? 'idle1' : 'idle0';
  }

  // shadow under the pet (shrinks while jumping)
  const sw = Math.max(2, Math.round(w * 0.7) - lift);
  for (let i = 0; i < sw; i++) lcd.px(Math.round(cx - sw / 2) + i, GROUND + 1, 2);
  const box = drawPetAt(lcd, look, cx, GROUND - lift, frame, flip);

  drawFx(lcd, st, now, dt);
  if (a?.gain) drawGain(lcd, a.gain, at, ANIM_MS[a.kind]);

  // (signs of what is wrong stay while something else happens)
  if (p.asleep) drawZzz(lcd, box.x + box.w, box.y - 2, now);
  if (p.sick || (a?.kind === 'heal' && k < 0.5)) lcd.sprite(SICK, 2, 2 + (tick % 2));
  if (!a || a.kind === 'poke') {
    if (p.sick && tick % 2) lcd.sprite(SWEAT, flip ? box.x - 3 : box.x + box.w, box.y + 2);
    if (p.whim && !p.asleep) {
      // a speech bubble with a blinking "!" and an anger mark at the head
      const bw = 9;
      const bx = clamp(box.x + box.w > 50 ? box.x - bw : box.x + box.w - 1, 0, W - bw);
      const by = Math.max(0, box.y - 9);
      lcd.sprite(['.#######.', '#ooooooo#', '#ooooooo#', '#ooooooo#', '#ooooooo#', '#ooooooo#', '.###.###.', '....#....'], bx, by);
      lcd.sprite(tick % 2 ? ['#', '#', '#', '.', '#'] : ['##', '##', '##', '..', '##'], bx + (tick % 2 ? 4 : 3), by + 1);
      lcd.sprite(ANGER, clamp(bx > box.x ? box.x - 2 : box.x + box.w - 3, 0, W - 5), box.y + 1, { value: 2 });
    } else if (!p.asleep && !content) drawWish(lcd, box, p.hunger <= 0);
  }
  return { dark: false };
}

/** A thought bubble next to the pet: what it wants (food when starving, else a heart). */
export function drawWish(lcd: Lcd, box: { x: number; y: number; w: number }, hungry: boolean): void {
  const bx = clamp(box.x + box.w > 44 ? box.x - 14 : box.x + box.w, 0, W - 12);
  const by = Math.max(0, box.y - 13);
  lcd.round(bx, by, 12, 12, 1, false);
  lcd.rect(bx + 1, by + 1, 10, 10, 0, true);
  lcd.sprite(['.#', '#.'], bx + (bx < box.x ? 10 : 1), by + 12);
  lcd.sprite(hungry ? FOOD.meal : HEART, bx + (hungry ? 1 : 3), by + (hungry ? 1 : 3));
}

/** Zs leave the sleeper one after another, swaying, and grow on their way up. */
export function drawZzz(lcd: Lcd, x: number, y: number, now: number): void {
  const xx = Math.min(x, W - 9);
  for (let i = 0; i < 3; i++) {
    const t = (now / 3600 + i / 3) % 1;
    const yy = Math.round(y + 5 - t * 14);
    if (yy < 0) continue;
    lcd.sprite(t < 0.4 ? Z_SMALL : Z_BIG, xx + Math.round(t * 4 + Math.sin(t * 9)), yy, { value: t < 0.2 || t > 0.85 ? 2 : 1 });
  }
}

/** Small pictures for the bar of an action, 5×5. */
const GAIN_SIGN: Record<Gain['what'], Sprite> = {
  hunger: ['...#.', '.#.#.', '#####', '#####', '.###.'],
  happy: ['.#.#.', '.#.#.', '.....', '#...#', '.###.'],
  health: ['.#.#.', '#####', '#####', '.###.', '..#..'],
  discipline: ['..#..', '#####', '.###.', '.#.#.', '...#.'],
};

/** The bar in the right corner: it slides in with the old value, then the new part comes (or goes) pixel by pixel. */
function drawGain(lcd: Lcd, g: Gain, at: number, ms: number): void {
  const bw = 19;
  const x = W - 31;
  const y = 1 - Math.round((1 - comeGo(at - 150, ms - 150, 160)) * 11);
  if (y < -8) return;
  lcd.rect(x - 1, y - 1, 32, 11, 0, true);
  lcd.round(x, y, 30, 9, 1, false);
  lcd.sprite(GAIN_SIGN[g.what], x + 2, y + 2);
  const px = (v: number) => Math.round((clamp(v, 0, 100) / 100) * bw);
  const now = px(g.from + (g.to - g.from) * clamp((at / ms - 0.3) / 0.4, 0, 1));
  for (let i = 0; i < bw; i++) for (let j = 0; j < 3; j++) if (i < now || j === 1) lcd.px(x + 9 + i, y + 3 + j, i < now ? 1 : 2);
}

// ---------- special scenes ----------

/** The egg is touched (tapped, or the whole device is pushed): it answers, and gets warmer the more often it happens. */
export function touchEgg(st: SceneState, now: number): void {
  st.touchedAt = now;
  st.warm = Math.min(1, st.warm + 0.2);
  for (let i = 0; i < 2; i++) addFx(st, now, 24 + i * 13 + Math.random() * 3, GROUND - 12, st.warm > 0.55 ? HEART_SMALL : TWINKLE, (i ? 1 : -1) * 5, -11, 800);
}

function drawEgg(lcd: Lcd, look: Look, stageMin: number, now: number, st?: SceneState): void {
  // the egg rocks now and then; close to hatching it cracks
  const cyc = now % 2600;
  let rock = cyc < 600 ? Math.round(Math.sin((cyc / 600) * Math.PI * 3)) : 0;
  if (st) {
    const t = now - st.touchedAt;
    if (t < 800) rock = Math.round(Math.sin(t / 45) * 3 * (1 - t / 800));
    // warmth: wavy lines rise beside it, and fade within half a minute
    const warm = st.warm * Math.max(0, 1 - t / 30_000);
    if (t > 30_000) st.warm = 0;
    const ph = Math.floor(now / 350) % 2;
    const wave = ph ? ['#.', '.#', '#.', '.#'] : ['.#', '#.', '.#', '#.'];
    if (warm > 0.1) for (const x of warm > 0.5 ? [18, 22, 41, 45] : [21, 42]) lcd.sprite(wave, x, GROUND - 8 - ((Math.floor(now / 350) + x) % 3), { value: 2 });
  }
  const crack = stageMin >= 1.5 ? 'crack2' : stageMin >= 0.8 ? 'crack1' : null;
  const fr: FrameName = rock !== 0 ? 'wobble' : crack ?? 'idle0';
  for (let i = 0; i < 8; i++) lcd.px(28 + i, GROUND + 1, 2);
  drawPetAt(lcd, { ...look, hat: null, senior: false }, 32 + rock, GROUND, crack && rock === 0 ? crack : fr, rock < 0);
}

function drawHatch(lcd: Lcd, look: Look, at: number, now: number): void {
  const egg: Look = { form: 'egg', hat: null, bg: null, senior: false };
  if (at < 1400) {
    // shaking harder and harder
    for (let i = 0; i < 8; i++) lcd.px(28 + i, GROUND + 1, 2);
    drawPetAt(lcd, egg, 32 + Math.round(Math.sin(at / 40) * (at < 700 ? 1 : 2)), GROUND, 'crack2', false);
    return;
  }
  if (at < 1600) {
    lcd.clear(1);
    return;
  }
  // the room is there; shell halves fly out of the picture, the baby blinks into the world
  const t = at - 1600;
  drawBackground(lcd, look.bg, now);
  for (let i = 0; i < 8; i++) lcd.px(28 + i, GROUND + 1, 2);
  lcd.sprite(SHELL_TOP, 26 - t / 24, GROUND - 14 - Math.sin(Math.min(1, t / 900) * Math.PI) * 12);
  lcd.sprite(SHELL_BOTTOM, 26 + t / 24, GROUND - 7 - Math.abs(Math.sin(t / 180)) * 4);
  drawPetAt(lcd, look, 32, GROUND, t > 900 ? 'happy' : Math.floor(now / 300) % 2 ? 'blink' : 'idle0', false);
  burst(lcd, 4, 10 + t / 30, t / 400, 30);
}

/** Sparks around the middle; they fly apart and out of the picture (`r` grows). */
function burst(lcd: Lcd, n: number, r: number, turn: number, y: number): void {
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + turn;
    lcd.sprite(i % 2 ? SPARK : TWINKLE, 30 + Math.cos(ang) * r, y + Math.sin(ang) * r * 0.7);
  }
}

function drawEvolve(lcd: Lcd, look: Look, prev: FormId, at: number, now: number, x: number, poop: number): void {
  const room = () => {
    drawBackground(lcd, look.bg, now);
    drawPoops(lcd, poop, now);
  };
  if (at < 2000) {
    // the room fades; old and new form alternate, faster and faster, as glowing silhouettes
    if (at < 400) {
      room();
      dissolve(lcd, at / 400);
    }
    const t = Math.max(0, at - 400);
    const which = Math.floor(t / (300 - (t / 1600) * 200)) % 2;
    drawPetAt(lcd, { ...look, form: which ? look.form : prev }, x, GROUND, 'idle0', false, at > 600);
    const n = Math.floor(at / 150) % 3;
    if (at > 400) {
      lcd.sprite(BOLT, 5 + n, 6);
      lcd.sprite(BOLT, 53 - n, 10, { flip: true });
    }
  } else if (at < 2250) {
    lcd.clear(1);
  } else {
    room();
    drawPetAt(lcd, look, x, GROUND, 'happy', false);
    burst(lcd, 6, 14 + (at - 2250) / 26, at / 500, 24);
  }
}

function drawMarry(lcd: Lcd, look: Look, at: number, now: number, x0: number, partnerLook?: Look): void {
  // the pet and its partner meet under an arch of hearts, then walk off together, and their egg is there
  const t = at / ANIM_MS.marry;
  const meet = ease(Math.min(1, t / 0.3));
  const leave = Math.max(0, (t - 0.65) / 0.35);
  const partner: Look = partnerLook ?? { ...look, hat: null, form: look.form === 'egg' ? 'pip' : look.form };
  const off = ease(leave) * 60;
  if (at < 400) {
    drawBackground(lcd, look.bg, now);
    dissolve(lcd, at / 400);
  }
  for (let i = 0; i < 7; i++) {
    if (t * 24 < i + 2 || leave * 8 > i) continue;
    const ang = Math.PI + (i / 6) * Math.PI;
    lcd.sprite(HEART_SMALL, 30 + Math.cos(ang) * 24, 22 + Math.sin(ang) * 16 + (Math.floor(now / 300 + i) % 2));
  }
  const fr: FrameName = meet >= 1 && leave === 0 ? 'happy' : Math.floor(now / 220) % 2 ? 'idle1' : 'idle0';
  // (behind the two of them: they leave, it stays)
  if (leave > 0.55) {
    const egg: Look = { form: 'egg', hat: null, bg: null, senior: false };
    for (let i = 0; i < 8; i++) lcd.px(28 + i, GROUND + 1, 2);
    drawPetAt(lcd, egg, 32, GROUND - Math.round((1 - Math.min(1, (leave - 0.55) / 0.3)) ** 2 * 44), 'idle0', false);
  }
  drawPetAt(lcd, look, x0 + (20 - x0) * meet + off, GROUND, fr, false);
  drawPetAt(lcd, partner, 44 + (1 - meet) * 34 + off, GROUND, fr, leave === 0, true);
  if (meet >= 1 && leave === 0) lcd.sprite(HEART, 29, 6 + (Math.floor(now / 250) % 2));
}

function drawDaycare(lcd: Lcd, now: number): void {
  const tick = Math.floor(now / 500);
  // a little house: gabled roof with a "KITA" sign, chimney smoke, a door with a heart, the pet asleep at the window
  const top = 7;
  const eave = 22;
  // chimney (behind the roof) and smoke puffs
  lcd.rect(41, top + 3, 4, 9, 1, true);
  lcd.rect(42, top + 4, 2, 7, 2, true);
  for (let i = 0; i < 3; i++) {
    const y = top - 1 - i * 3 + ((tick + i) % 2);
    lcd.sprite(['.#', '#.'], 42 + ((i + tick) % 2), y, { value: 2 });
  }
  // roof: a filled gable with an outline
  for (let y = top; y <= eave; y++) {
    const hw = Math.round(((y - top) / (eave - top)) * 18);
    for (let x = 32 - hw; x <= 32 + hw; x++) lcd.px(x, y, x === 32 - hw || x === 32 + hw || y === eave ? 1 : 0);
  }
  // the sign in the gable
  lcd.round(23, 15, 19, 9, 0, true);
  lcd.round(23, 15, 19, 9, 1, false);
  lcd.text('KITA', 25, 17, 1, 'small');
  // walls
  lcd.rect(17, eave + 1, 31, GROUND - eave, 1, false);
  lcd.rect(18, eave + 1, 29, GROUND - eave - 1, 0, true);
  // door with a heart
  lcd.rect(29, 30, 7, GROUND - 29, 1, false);
  lcd.sprite(['#.#', '###', '.#.'], 31, 32);
  lcd.px(34, 36, 1);
  // windows: left one shows the sleeping pet, right one is dim
  lcd.rect(20, 27, 7, 6, 1, false);
  lcd.sprite(['.###.', '#+#+#'], 21, 30, { value: 1 });
  lcd.rect(38, 27, 7, 6, 1, false);
  lcd.rect(39, 28, 5, 4, 2, true);
  // Zzz rising from the left window
  const z = tick % 3;
  lcd.sprite(Z_SMALL, 14 - z, 28 - z * 3, { value: 2 });
  if (z > 0) lcd.sprite(Z_SMALL, 10 - z, 23 - z * 3, { value: 2 });
  for (let x = 0; x < W; x++) lcd.px(x, GROUND + 1, 2);
}

function drawStarJourney(lcd: Lcd, look: Look, now: number): void {
  // the pet floats among the stars as a gentle, glowing ghost with a halo
  for (let i = 0; i < 12; i++) {
    const x = Math.floor(hash(i, 7) * (W - 4)) + 1;
    const y = Math.floor(((hash(i, 8) * H + now / 180) % H));
    if (Math.floor(now / 400 + i) % 4 === 0) lcd.sprite(TWINKLE, x - 1, H - y - 1);
    else lcd.px(x, H - y, 2);
  }
  const bob = Math.round(Math.sin(now / 700) * 2);
  const box = drawPetAt(lcd, { ...look, hat: null, senior: false }, 32, 40 + bob, 'happy', false, true);
  lcd.sprite(HALO, box.x + Math.round(box.w / 2) - 3, box.y - 4);
  lcd.sprite(STAR, 4, 4 + (Math.floor(now / 600) % 2));
  lcd.sprite(STAR, 54, 30 + (Math.floor(now / 600 + 1) % 2));
}

/** How another player's pet is doing, as far as its last profile tells (drawn like its own device would). */
export interface PetMood {
  asleep?: boolean;
  sick?: boolean;
  /** Its mood is empty. */
  sad?: boolean;
}

/**
 * A small scene for visits and the friends list: the pet walking about on its background. A sleeping pet lies in the
 * dark with its Zzz (lights off, as on the device), a sick or sad one stays put and shows it. True = draw it dark.
 */
export function drawVisit(lcd: Lcd, look: Look, st: SceneState, now: number, mood: PetMood = {}): boolean {
  lcd.clear();
  if (look.form === 'egg') {
    drawEgg(lcd, look, 0, now);
    return false;
  }
  if (mood.asleep) {
    drawPetAt(lcd, look, 30, GROUND, Math.floor(now / 900) % 2 ? 'sleep0' : 'sleep1', false);
    drawZzz(lcd, 40, 24, now);
    return true;
  }
  drawBackground(lcd, look.bg, now);
  if (mood.sick || mood.sad) {
    const { w } = petSize(look.form);
    const sw = Math.round(w * 0.7);
    for (let i = 0; i < sw; i++) lcd.px(Math.round(W / 2 - sw / 2) + i, GROUND + 1, 2);
    const tick = Math.floor(now / 500);
    if (mood.sick) {
      const box = drawPetAt(lcd, look, W / 2, GROUND, Math.floor(now / 700) % 2 ? 'sick0' : 'sick1', false);
      lcd.sprite(SICK, 2, 2 + (tick % 2));
      if (tick % 2) lcd.sprite(SWEAT, box.x + box.w, box.y + 2);
    } else {
      const box = drawPetAt(lcd, look, W / 2, GROUND, Math.floor(now / 1200) % 2 ? 'sad' : 'idle0', false);
      drawWish(lcd, box, false);
    }
    return false;
  }
  const { w } = petSize(look.form);
  const pos = wander(st, now, w / 2 + 3, W - w / 2 - 3);
  const frame: FrameName = pos.walking ? (Math.floor(now / 220) % 2 ? 'idle1' : 'idle0') : blinking(st, now) ? 'blink' : Math.floor(now / 700) % 2 ? 'idle1' : 'idle0';
  const sw = Math.round(w * 0.7);
  for (let i = 0; i < sw; i++) lcd.px(Math.round(pos.x - sw / 2) + i, GROUND + 1, 2);
  drawPetAt(lcd, look, pos.x, GROUND - (pos.walking && Math.floor(now / 220) % 2 ? 1 : 0), frame, st.dir < 0);
  return false;
}

/**
 * The bounding box of a pet as drawn by drawPet at (0, 0): body, hat and cane included (x / y may be negative).
 */
export function petBounds(look: Look, frame: FrameName = 'idle0', cane = true): { x: number; y: number; w: number; h: number } {
  const { w, h } = petSize(look.form);
  const M = 16;
  const buf = new Lcd(nullCanvas(), 1, w + 2 * M, h + 2 * M);
  buf.clear();
  drawPet(buf, look, M, M, frame, false, false, cane);
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let y = 0; y < buf.h; y++)
    for (let x = 0; x < buf.w; x++)
      if (buf.buf[y * buf.w + x]) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  if (x0 > x1) return { x: 0, y: 0, w, h };
  return { x: x0 - M, y: y0 - M, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** A canvas stand-in for off-screen buffers (only the pixel buffer is used). */
function nullCanvas(): HTMLCanvasElement {
  const ctx = { fillStyle: '', globalAlpha: 1, fillRect: () => {} };
  return { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

/**
 * A portrait canvas of a pet (shop, wardrobe, ancestors, lexicon, friends, leaderboard): exactly the pet with hat and
 * cane, plus `pad` empty LCD pixels on every side, in the LCD look. The canvas is (w + 2·pad)·scale ×
 * (h + 2·pad)·scale device pixels – always a whole multiple of the LCD grid. Its size in LCD pixels is in
 * `data-w` / `data-h`, so CSS can size it to an integer multiple.
 */
export function petPortrait(look: Look, scale = 3, frame: FrameName = 'idle0', pad = 1): HTMLCanvasElement {
  const b = petBounds(look, frame);
  const c = document.createElement('canvas');
  const lcd = new Lcd(c, Math.max(1, Math.round(scale)), b.w + 2 * pad, b.h + 2 * pad);
  lcd.clear();
  drawPet(lcd, look, pad - b.x, pad - b.y, frame, false);
  lcd.flushFlat();
  c.className = 'pix portrait';
  c.dataset.w = String(lcd.w);
  c.dataset.h = String(lcd.h);
  return c;
}

/**
 * The top part of a pet (head and shoulders) for places with little room: at most `maxH` rows, standing with its
 * lowest row on `bottom`, centred on `cx`.
 */
export function drawBust(lcd: Lcd, look: Look, cx: number, bottom: number, maxH: number, frame: FrameName = 'idle0', cane = true): void {
  const b = petBounds(look, frame, cane);
  const tmp = new Lcd(nullCanvas(), 1, b.w, b.h);
  tmp.clear();
  drawPet(tmp, look, -b.x, -b.y, frame, false, false, cane);
  const rows = Math.min(b.h, maxH);
  const x0 = Math.round(cx - b.w / 2);
  const y0 = bottom - rows + 1;
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < b.w; x++) {
      const v = tmp.buf[y * b.w + x];
      // inside the figure (between outlines) the bust is opaque; outside it is transparent
      const inside = v === 0 && rowInside(tmp, x, y);
      if (v || inside) lcd.px(x0 + x, y0 + y, v);
    }
  // cut line: a dotted half-tone edge where the bust ends
  if (rows < b.h) for (let x = 0; x < b.w; x++) if (tmp.buf[(rows - 1) * b.w + x] || rowInside(tmp, x, rows - 1)) lcd.px(x0 + x, bottom, x % 2 ? 2 : 1);
}

function rowInside(l: Lcd, x: number, y: number): boolean {
  let left = false;
  let right = false;
  for (let i = x - 1; i >= 0 && !left; i--) left = l.buf[y * l.w + i] === 1;
  for (let i = x + 1; i < l.w && !right; i++) right = l.buf[y * l.w + i] === 1;
  return left && right;
}

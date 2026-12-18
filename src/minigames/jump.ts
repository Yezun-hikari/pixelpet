/**
 * The rules of "Hüpfen" without drawing (the single game in games.ts and the duel in duel.ts both run them).
 *
 * An endless course of obstacles: stones on the ground (A: jump over them) and birds at head height (B: duck under
 * them, as long as B is held; small pets meet a flock reaching up to where a jump takes them, so only ducking helps).
 * A seed fully defines the course; the running speed grows with every obstacle, so a run
 * ends sooner or later. Fixed-step physics. Birds collide pixel-exact: one of their pixels on a pixel of the pet (with
 * its hat) as it is drawn at that moment. Stones collide with a fixed-width body box (STONE_HIT_W) around the pet's
 * centre, so every form gets the same window to jump over a stone.
 */
import { W } from '../art/lcd.ts';
import { petSize, type Look } from '../art/scene.ts';
import { HATS, petFrame, solid, type FrameName, type Sprite } from '../art/sprites.ts';
import type { FormId } from '../game/types.ts';

/** The ground line of the minigames (the same as GAME_GROUND in games.ts). */
export const JUMP_GROUND = 44;
const GROUND = JUMP_GROUND;

/** A small deterministic random generator (mulberry32): the same seed gives the same course. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Stones for small pets (babies, children) and bigger ones for teens and adults. */
export const ROCKS: Sprite[] = [
  ['.##.', '#++#', '####'],
  ['..#..', '.#+#.', '#+++#', '#####'],
  ['.#.#.', '.###.', '#+#+#', '#####'],
];
export const BIG_ROCKS: Sprite[] = [
  ['..##..', '.#++#.', '#++++#', '######'],
  ['..#...', '.#+#..', '#+++#.', '#++++#', '######'],
  ['.#..#.', '.####.', '#+..+#', '#....#', '######'],
];

/**
 * The bird, flying to the left (beak, eye, tail): wing up and wing level (it flaps while it flies). Both frames end
 * in the same row, so its belly always sweeps over a standing pet's head.
 */
export const BIRD: [Sprite, Sprite] = [
  ['....##..', '.....##.', '.###.##.', '##o#####', '..####+.'],
  ['........', '........', '.###.###', '##o#####', '..####+.'],
];
/** How long a wing beat lasts (ms of the run). */
export const FLAP_MS = 160;
/** Birds of a flock fly this many rows apart, one above the other (their wings beat in time and never meet). */
export const FLOCK_STEP = 6;

const flocks = new Map<number, [Sprite, Sprite]>();
/** `n` birds one above the other (both wing frames), the top one first. */
export function flock(n: number): [Sprite, Sprite] {
  let f = flocks.get(n);
  if (!f) {
    const make = (b: Sprite): Sprite => {
      const rows = Array.from({ length: FLOCK_STEP * (n - 1) + b.length }, () => [...'.'.repeat(b[0].length)]);
      for (let k = 0; k < n; k++) b.forEach((row, y) => [...row].forEach((c, x) => c !== '.' && (rows[k * FLOCK_STEP + y][x] = c)));
      return rows.map((r) => r.join(''));
    };
    f = [make(BIRD[0]), make(BIRD[1])];
    flocks.set(n, f);
  }
  return f;
}

/**
 * Tuning of "Hüpfen". Times in ms, distances in LCD pixels.
 * - v / g: jump speed and gravity (px/s, px/s²): 1.25 s in the air, about 15 px high
 * - speed0 / ramp: running speed at the start and its growth per obstacle (up to SPEED_CAP obstacles)
 * - buffer: a jump pressed up to this long before landing jumps right on landing
 * - rest: the least time on the ground between two obstacles (plus the time the pet needs to pass one)
 * - gaps: short, medium and long gaps after an obstacle: [chance, least, most extra time]; the extra shrinks with
 *   every obstacle down to the share `gapMin` after `gapFade` obstacles
 * - duck: a short tap on B ducks at least this long (holding B ducks as long as it is held)
 * - birdAt: the first obstacle that is a bird; after it each obstacle is a bird with the chance `birds`
 * - doubleAt: the first obstacle that may be a double stone (two stones side by side, one jump); a stone from there
 *   on is one with the chance `doubles`
 */
export const JUMP = {
  v: 50,
  g: 80,
  speed0: 38,
  ramp: 0.8,
  buffer: 150,
  rest: 100,
  gaps: [
    [0.35, 0, 150],
    [0.45, 250, 500],
    [0.2, 650, 1100],
  ] as const,
  gapFade: 80,
  gapMin: 0.5,
  duck: 200,
  birdAt: 2,
  birds: 0.35,
  doubleAt: 4,
  doubles: 0.25,
};
/** Width (px) of the box stones hit, centred on the pet (the narrowest pet): wide pets would get a shorter window. */
export const STONE_HIT_W = 12;
/** The speed stops growing after this many obstacles (198 px/s: still less than 1 px per physics step). */
export const SPEED_CAP = 200;
/** Fixed physics step: the game plays the same at any frame rate. */
export const JUMP_STEP = 1000 / 240;
/** Air time of one jump (ms). */
export const AIRTIME = ((2 * JUMP.v) / JUMP.g) * 1000;
/** How many rows a jump lifts the pet at its top (as drawn: the physics steps, rounded). */
export const JUMP_APEX = (() => {
  const dt = JUMP_STEP / 1000;
  let v = JUMP.v;
  let y = 0;
  let top = 0;
  for (;;) {
    v -= JUMP.g * dt;
    y += v * dt;
    if (y <= 0) return top;
    top = Math.max(top, Math.round(y));
  }
})();

/** Running speed (px/s) once `n` obstacles have reached the pet. */
export const jumpSpeed = (n: number): number => JUMP.speed0 + JUMP.ramp * Math.min(n, SPEED_CAP);
/** Where the pet runs (its centre, LCD x). */
export const runnerX = (w: number): number => Math.max(12, Math.ceil(w / 2) + 2);
export const stonesFor = (forms: FormId[]): Sprite[] => (forms.some((f) => petSize(f).h > 15) ? BIG_ROCKS : ROCKS);
/** An obstacle counts as having reached the pet once it is this far into the screen. */
const REACH = W - 12;

const pairs = new Map<string, Sprite>();
/** Two stones side by side (bottoms in line): a double stone, cleared with one jump. */
export function pair(a: Sprite, b: Sprite): Sprite {
  const key = `${a.join('/')}|${b.join('/')}`;
  let p = pairs.get(key);
  if (!p) {
    const h = Math.max(a.length, b.length);
    const pad = (s: Sprite, y: number) => s[y - h + s.length] ?? '.'.repeat(s[0].length);
    p = Array.from({ length: h }, (_, y) => pad(a, y) + pad(b, y));
    pairs.set(key, p);
  }
  return p;
}

export type ObstacleKind = 'stone' | 'bird';

export interface Obstacle {
  kind: ObstacleKind;
  /** Distance run (px) at which its left edge comes in at the right edge of the screen. */
  at: number;
  /** A stone's picture (birds: the first wing frame). */
  s: Sprite;
}

/**
 * The course: an endless row of obstacles, made on demand from the seed (the same for both players of a duel).
 * The spacing follows from the running speed, the air time and the widest of the pets: there is always time to land
 * (or stand up) before the next obstacle, also after a short gap. Stones are the big ones as soon as one of the pets
 * is big.
 */
export class Course {
  private readonly list: Obstacle[] = [];
  private readonly r: () => number;
  private readonly set: Sprite[];
  /** The widest pet (px): the spacing is fair for every pet on the course. */
  readonly wide: number;
  private d: number;

  constructor(
    readonly seed: number,
    forms: FormId[],
  ) {
    this.r = rng(seed);
    this.set = stonesFor(forms);
    this.wide = Math.max(...forms.map((f) => petSize(f).w));
    this.d = jumpSpeed(0) * 0.7;
  }

  /** Obstacle `i` (made if needed). */
  get(i: number): Obstacle {
    while (this.list.length <= i) this.make();
    return this.list[i];
  }

  /** The obstacles made so far (tests). */
  get made(): readonly Obstacle[] {
    return this.list;
  }

  /**
   * Time (ms) from obstacle `i` coming in until obstacle `i + 1` comes in: air time, rest, passing and an extra from
   * the gap kind `tier` (0 short, 1 medium, 2 long) with `r` (0 … 1) inside its range.
   */
  gapMs(i: number, width: number, tier: number, r: number): number {
    const pass = ((this.wide + Math.max(6, width + 2)) / jumpSpeed(i + 1)) * 1000;
    const [, lo, hi] = JUMP.gaps[tier];
    return AIRTIME + JUMP.rest + pass + (lo + r * (hi - lo)) * Math.max(JUMP.gapMin, 1 - i / JUMP.gapFade);
  }

  private make(): void {
    const i = this.list.length;
    // always six draws per obstacle, in this order: the course only depends on the seed
    const kindRoll = this.r();
    const look = this.r();
    const look2 = this.r();
    const double = this.r();
    const tierRoll = this.r();
    const gap = this.r();
    const kind: ObstacleKind = i < JUMP.birdAt ? 'stone' : i === JUMP.birdAt || kindRoll < JUMP.birds ? 'bird' : 'stone';
    const rock = (x: number) => this.set[Math.floor(x * this.set.length)];
    const s = kind === 'bird' ? BIRD[0] : i >= JUMP.doubleAt && double < JUMP.doubles ? pair(rock(look), rock(look2)) : rock(look);
    const tier = tierRoll < JUMP.gaps[0][0] ? 0 : tierRoll < JUMP.gaps[0][0] + JUMP.gaps[1][0] ? 1 : 2;
    this.list.push({ kind, at: this.d, s });
    this.d += (jumpSpeed(i + 1) * this.gapMs(i, s[0].length, tier, gap)) / 1000;
  }

  /** How many obstacles have reached the pet after `dist` px (the speed grows with them; the same for everyone). */
  reached(dist: number): number {
    this.get(0);
    while (this.list[this.list.length - 1].at + REACH <= dist) this.make();
    let lo = 0;
    let hi = this.list.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (this.list[m].at + REACH <= dist) lo = m + 1;
      else hi = m;
    }
    return lo;
  }

  /** The running speed after `dist` px. */
  speedAt(dist: number): number {
    return jumpSpeed(this.reached(dist));
  }
}

/** What a pet covers (frame and hat as drawn), relative to the pet's top-left corner. */
interface Mask {
  x0: number;
  y0: number;
  w: number;
  h: number;
  on: Uint8Array;
}

const masks = new Map<string, Mask>();
function figureMask(form: FormId, frame: FrameName, senior: boolean, hat: string | null): Mask {
  const key = `${form}/${frame}/${senior}/${hat}`;
  let m = masks.get(key);
  if (m) return m;
  const f = petFrame(form, frame, senior, !!hat);
  const cells: [number, number][] = [];
  f.sprite.forEach((row, y) => [...row].forEach((c, x) => c !== '.' && cells.push([x, y])));
  if (hat) {
    // exactly where drawPet puts it (not flipped)
    const hs = solid(HATS[hat]);
    const hx = f.hat[0] - (hs[0].length >> 1);
    const hy = f.hat[1] - hs.length + 1;
    hs.forEach((row, y) => [...row].forEach((c, x) => c !== '.' && cells.push([hx + x, hy + y])));
  }
  const x0 = Math.min(...cells.map((c) => c[0]));
  const y0 = Math.min(...cells.map((c) => c[1]));
  const w = Math.max(...cells.map((c) => c[0])) - x0 + 1;
  const h = Math.max(...cells.map((c) => c[1])) - y0 + 1;
  const on = new Uint8Array(w * h);
  for (const [x, y] of cells) on[(y - y0) * w + (x - x0)] = 1;
  m = { x0, y0, w, h, on };
  masks.set(key, m);
  return m;
}

const cellCache = new Map<Sprite, [number, number][]>();
function cellsOf(s: Sprite): [number, number][] {
  let c = cellCache.get(s);
  if (!c) {
    c = [];
    s.forEach((row, y) => [...row].forEach((ch, x) => ch !== '.' && c!.push([x, y])));
    cellCache.set(s, c);
  }
  return c;
}

/** The hat a look wears in the game (none for unknown hats). */
export const hatOf = (look: Look): string | null => (look.hat && HATS[look.hat] ? look.hat : null);

/** An obstacle on the screen. */
export interface OnScreen {
  i: number;
  o: Obstacle;
  passed: boolean;
}

/** A key of a run: A pressed (jump), B pressed (duck) or B let go (stand up). */
export type JumpInput = 'jump' | 'duck' | 'rise';

/**
 * One run on a course. Inputs come with their time (ms since the start of the run, they may lie between two
 * frames); they are applied in the order they were given, at the physics step they fall in. So a run is replayed
 * exactly from its inputs (duels: the other device replays it).
 */
export class JumpSim {
  t: number;
  y = 0;
  v = 0;
  dist = 0;
  score = 0;
  /** When the pet stumbled (null: still running) and over what. */
  hit: number | null = null;
  hitKind: ObstacleKind | null = null;
  landedAt: number | null = null;
  /** B is held. */
  held = false;
  readonly w: number;
  readonly h: number;
  readonly px: number;
  readonly hat: string | null;
  readonly form: FormId;
  readonly senior: boolean;
  /**
   * The birds as this pet meets them: their lowest pixels one row above the ducked pet (with its hat); small pets
   * meet a flock, birds one above the other up to where the pet's feet are at the top of a jump, so it can never
   * jump over them. Top row on the LCD and the flock (wing frames).
   */
  readonly birdY: number;
  readonly birds: [Sprite, Sprite];
  /** The obstacles on the screen (and up to a screen to the right of it). */
  obs: OnScreen[] = [];
  /** No obstacles beyond this many (duels: the end of the course); Infinity: endless. */
  limit = Infinity;
  private next = 0;
  private inputs: { at: number; k: JumpInput }[] = [];
  private buffered: number | null = null;
  private duckUntil = -Infinity;
  private hitFrame: FrameName = 'sad';
  /** The run's clock at its start (the idle and wing animations count from here). */
  private readonly start: number;

  constructor(
    look: Look,
    readonly course: Course,
    start = 0,
  ) {
    const { w, h } = petSize(look.form);
    this.form = look.form;
    this.senior = look.senior;
    this.hat = hatOf(look);
    this.w = w;
    this.h = h;
    this.px = runnerX(w);
    this.t = start;
    this.start = start;
    const duck = figureMask(this.form, 'duck', this.senior, this.hat);
    const low = GROUND - h + 1 + duck.y0 - 2 - BIRD[0].length + 1;
    // the feet at the top of a jump: the full row of the top bird (its row 3, in both wing frames) lies at least there
    const air = figureMask(this.form, 'happy', this.senior, this.hat);
    const feet = GROUND - JUMP_APEX - h + 1 + air.y0 + air.h - 1;
    let n = 1;
    while (low - FLOCK_STEP * (n - 1) + 3 > feet) n++;
    this.birds = flock(n);
    this.birdY = low - FLOCK_STEP * (n - 1);
  }

  get speed(): number {
    return this.course.speedAt(this.dist);
  }

  get grounded(): boolean {
    return this.y === 0 && this.v === 0;
  }

  /** Pressed flat under a bird: on the ground with B held (or a moment after a short tap). */
  get ducked(): boolean {
    return this.grounded && (this.held || this.t < this.duckUntil);
  }

  /** The frame the pet is drawn with right now (collisions use exactly this picture). */
  get frame(): FrameName {
    if (this.hit !== null) return this.hitFrame;
    if (!this.grounded) return 'happy';
    if (this.ducked) return 'duck';
    return Math.floor((this.t - this.start) / 140) % 2 ? 'idle1' : 'idle0';
  }

  /** Top-left corner of the pet on the LCD. */
  get petX(): number {
    return Math.round(this.px - this.w / 2);
  }
  get petY(): number {
    return GROUND - Math.round(this.y) - this.h + 1;
  }
  /** Left edge of the box stones hit (STONE_HIT_W wide, the same around `px` for every form). */
  get boxX(): number {
    return Math.round(this.px - STONE_HIT_W / 2);
  }

  /** Where an obstacle is drawn (left edge) and which picture it shows right now. */
  xOf(o: Obstacle): number {
    return W - (this.dist - o.at);
  }
  spriteOf(o: Obstacle): Sprite {
    return o.kind === 'bird' ? this.birds[Math.floor((this.t - this.start) / FLAP_MS) % 2] : o.s;
  }
  yOf(o: Obstacle): number {
    return o.kind === 'bird' ? this.birdY : GROUND - o.s.length + 1;
  }

  /** A key at time `at` (applied at that moment; never before the run's own clock). */
  input(k: JumpInput, at: number): void {
    if (this.hit !== null) return;
    this.inputs.push({ at: Math.max(at, this.t), k });
  }

  /** Runs the physics up to time `to`. */
  advance(to: number): void {
    while (this.hit === null && this.t + JUMP_STEP <= to) this.step();
  }

  /** One physics step (false: it stumbled already). */
  step1(): boolean {
    if (this.hit !== null) return false;
    this.step();
    return true;
  }

  /** An independent copy in the same state (duels: the other player's run, guessed ahead from here). */
  clone(): this {
    const c = Object.assign(Object.create(Object.getPrototypeOf(this) as object) as this, this);
    c.obs = this.obs.map((o) => ({ ...o }));
    c.inputs = [...this.inputs];
    return c;
  }

  private jump(): void {
    this.v = JUMP.v;
    this.buffered = null;
    this.duckUntil = -Infinity;
  }

  private step(): void {
    const dt = JUMP_STEP / 1000;
    this.t += JUMP_STEP;
    while (this.inputs.length && this.inputs[0].at <= this.t) {
      const { at, k } = this.inputs.shift()!;
      if (k === 'jump') {
        if (this.grounded) this.jump();
        else this.buffered = at;
      } else if (k === 'duck') {
        this.held = true;
        this.duckUntil = at + JUMP.duck;
      } else this.held = false;
    }
    if (!this.grounded) {
      this.v -= JUMP.g * dt;
      this.y += this.v * dt;
      if (this.y <= 0) {
        this.y = 0;
        this.v = 0;
        this.landedAt = this.t;
        if (this.buffered !== null && this.t - this.buffered <= JUMP.buffer) this.jump();
        this.buffered = null;
      }
    }
    this.dist += this.speed * dt;
    // obstacles come in a screen early (out of sight on the right) and go when they are out on the left
    while (this.next < this.limit && this.course.get(this.next).at <= this.dist + W) {
      this.obs.push({ i: this.next, o: this.course.get(this.next), passed: false });
      this.next++;
    }
    this.obs = this.obs.filter((s) => this.xOf(s.o) + s.o.s[0].length > -10);
    for (const s of this.obs) {
      if (this.touches(s.o)) {
        this.hitFrame = this.frame === 'duck' ? 'duck' : 'sad';
        this.hit = this.t;
        this.hitKind = s.o.kind;
        return;
      }
      // passed once fully left of what it can hit (stones: the box, birds: the pet): it can never hit after that
      if (!s.passed && Math.round(this.xOf(s.o)) + s.o.s[0].length <= (s.o.kind === 'stone' ? this.boxX : this.petX)) {
        s.passed = true;
        this.score++;
      }
    }
  }

  /**
   * Birds pixel-exact: does a pixel of the bird (as drawn now) lie on a pixel of the pet (as drawn now)? Stones: does
   * a stone pixel lie in the body box (STONE_HIT_W wide from boxX, rows from the pet's top to its bottom as drawn now)?
   */
  touches(o: Obstacle): boolean {
    const m = figureMask(this.form, this.frame, this.senior, this.hat);
    const s = this.spriteOf(o);
    if (o.kind === 'stone') {
      const bx = this.boxX;
      const top = this.petY + m.y0;
      const sx = Math.round(this.xOf(o));
      const sy = this.yOf(o);
      return cellsOf(s).some(([cx, cy]) => sx + cx >= bx && sx + cx < bx + STONE_HIT_W && sy + cy >= top && sy + cy < top + m.h);
    }
    const px = this.petX + m.x0;
    const py = this.petY + m.y0;
    const sx = Math.round(this.xOf(o));
    const sy = this.yOf(o);
    if (sx >= px + m.w || sx + s[0].length <= px || sy >= py + m.h || sy + s.length <= py) return false;
    for (const [cx, cy] of cellsOf(s)) {
      const x = sx + cx - px;
      const y = sy + cy - py;
      if (x >= 0 && y >= 0 && x < m.w && y < m.h && m.on[y * m.w + x]) return true;
    }
    return false;
  }

  /** Top row of the pet as drawn now, with its hat (tests). */
  get top(): number {
    return this.petY + figureMask(this.form, this.frame, this.senior, this.hat).y0;
  }
}

/**
 * A good player (the duels' guess for the other player beyond what is known, and tests): jumps when the next stone's
 * centre is half an air time away (the top of the jump is over it), ducks when a bird is close and stands up once it
 * has passed.
 */
export function autoPlay(sim: JumpSim, lead = 1): void {
  const st = sim.obs.find((x) => !x.passed);
  const front = sim.petX + sim.w;
  if (st?.o.kind === 'bird') {
    const x = sim.xOf(st.o);
    if (!sim.held && x - front <= sim.speed * 0.25) sim.input('duck', sim.t);
    return;
  }
  if (sim.held) sim.input('rise', sim.t);
  if (!st || !sim.grounded) return;
  const reach = (sim.speed * AIRTIME) / 2000;
  const centre = sim.xOf(st.o) + st.o.s[0].length / 2 - sim.px;
  if (centre <= reach * lead && centre > -st.o.s[0].length) sim.input('jump', sim.t);
}

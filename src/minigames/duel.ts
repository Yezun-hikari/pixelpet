/**
 * Duels: two friends play the same round of one of the four minigames at the same time, each on their own device.
 * Both get the same seed (same directions, numbers, stars, stones); the score of both is always on top of the LCD.
 * Each device runs its own player. The own moves go out through `outbox` (the visit sends them), the other player's
 * moves come in through `remote`. The outcome follows from the exchanged moves alone, so it is the same on both
 * devices (mirrored). The art and the rules come from the real minigames (games.ts): cards, arrows, stars, stones,
 * JumpSim.
 */
import { Lcd, textWidth, W } from '../art/lcd.ts';
import { drawBust, drawPet, drawPetAt, petSize, type Look } from '../art/scene.ts';
import { bigText, bigWidth, clipText } from '../art/screens.ts';
import { HATS, HEART_SMALL, SPARK, STAR, TWINKLE, type FrameName, type Sprite } from '../art/sprites.ts';
import type { FormId } from '../game/types.ts';
import { AIRTIME, arrow, BIG_ROCKS, card, GAME_GROUND as GROUND, GAMES, JUMP_STEP, JumpSim, jumpSpeed, ROCKS } from './games.ts';

export type GameId = 'richtung' | 'hochtief' | 'sterne' | 'huepfen';
export const DUEL_GAMES: GameId[] = ['richtung', 'hochtief', 'sterne', 'huepfen'];
export const isGameId = (x: unknown): x is GameId => typeof x === 'string' && (DUEL_GAMES as string[]).includes(x);
/** The game's name in sentences ("Wohin?", "Hoch oder tief", …). */
export const gameName = (id: GameId): string => GAMES.find((g) => g.id === id)!.name;
/** The game's name on the LCD ("WOHIN?", "HOCH/TIEF", …). */
export const gameLcd = (id: GameId): string => GAMES.find((g) => g.id === id)!.lcd;

export type Outcome = 'win' | 'lose' | 'draw';
/** The same duel seen from the other device. */
export const mirror = (o: Outcome): Outcome => (o === 'win' ? 'lose' : o === 'lose' ? 'win' : 'draw');

/**
 * A move of one player, as it travels to the other device.
 * - guess: Wohin? / Hoch oder tief – the guess `g` (-1 left / lower, 1 right / higher) for round `r`
 * - score: Sternenfang – stars caught so far
 * - jump:  Hüpfen – a jump at `t` ms after the start
 * - at:    Hüpfen – ran up to `t` ms (no jump that is not sent yet lies before it)
 * - final: Sternenfang / Hüpfen – the own part is over with this score
 */
export type Move = { k: 'guess'; r: number; g: -1 | 1 } | { k: 'score'; n: number } | { k: 'jump'; t: number } | { k: 'at'; t: number } | { k: 'final'; n: number };

/** Rounds of Wohin? / Hoch oder tief (5, one more on a tie). */
export const MAX_ROUNDS = 6;
/** A duel never runs longer than this (ms of play): a bound for the times in moves. */
export const MAX_PLAY_MS = 10 * 60_000;

/** A small deterministic random generator (mulberry32): the same seed gives both players the same round. */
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

export interface DuelSetup {
  seed: number;
  /** Start of play (after the countdown), ms. */
  start: number;
  me: Look;
  opp: Look;
  /** The other player's name for the score line (upper case is done here). */
  oppName: string;
}

const CHECK: Sprite = ['....', '...#', '..#.', '#.#.', '.#..'];
const CROSS: Sprite = ['#...#', '.#.#.', '..#..', '.#.#.', '#...#'];
const SMALL_L: Sprite = ['..#', '.##', '###', '.##', '..#'];
const SMALL_R: Sprite = ['#..', '##.', '###', '##.', '#..'];
const SMALL_DOWN: Sprite = ['#####', '.###.', '..#..'];
const SMALL_UP: Sprite = ['..#..', '.###.', '#####'];

const compare = (a: number, b: number): Outcome => (a > b ? 'win' : a < b ? 'lose' : 'draw');

/** One duel of one game. `update` runs the rules, `draw` paints the LCD. */
export abstract class Duel {
  me = 0;
  opp = 0;
  outcome: Outcome | null = null;
  /** When the outcome was known (the scene shows the last picture a moment longer). */
  endAt = 0;
  /** The other player's name in upper case (score line, end screen). */
  readonly name: string;
  /** Own moves not sent yet (the visit takes them out and sends them). */
  readonly outbox: Move[] = [];

  constructor(
    readonly game: GameId,
    readonly s: DuelSetup,
  ) {
    this.name = s.oppName.toUpperCase();
  }

  abstract press(k: 'a' | 'b', down: boolean, now: number): void;
  abstract update(now: number): void;
  abstract draw(lcd: Lcd, now: number): void;
  /** A move of the other player (already checked for its shape; odd ones are ignored here). */
  abstract remote(m: Move): void;

  /** Takes the moves to send. */
  take(): Move[] {
    return this.outbox.splice(0);
  }

  protected end(now: number, outcome?: Outcome): void {
    if (this.outcome) return;
    this.outcome = outcome ?? compare(this.me, this.opp);
    this.endAt = now;
  }

  /** The score line on top: "DU 3:2 MIA", ticks for "has chosen", round dots below. */
  protected header(lcd: Lcd, ready?: [boolean, boolean], rounds?: [number, number]): void {
    lcd.text('DU', 1, 0, 1, 'small');
    const name = clipText(this.name, 24, 'small');
    const nw = textWidth(name, 'small');
    lcd.text(name, W - 1 - nw, 0, 1, 'small');
    // the ticks ("has chosen") sit next to the names; the score in the middle of the room between them
    const left = 1 + textWidth('DU', 'small') + 2;
    const right = W - 1 - nw - 2 - CHECK[0].length;
    if (ready?.[0]) lcd.sprite(CHECK, left, 0);
    if (ready?.[1]) lcd.sprite(CHECK, right, 0);
    const score = `${this.me}:${this.opp}`;
    const sw = textWidth(score, 'small');
    const free0 = left + CHECK[0].length + 1;
    lcd.text(score, Math.max(free0, Math.round((free0 + right - 1 - sw) / 2)), 0, 1, 'small');
    for (let x = 0; x < W; x += 2) lcd.px(x, 6, 2);
    if (rounds) {
      const [done, total] = rounds;
      const x0 = (W - (total * 4 - 1)) >> 1;
      for (let i = 0; i < total; i++) lcd.rect(x0 + i * 4, 6, 3, 2, i < done ? 1 : 2, true);
    }
  }

  /** After a round: on each side the guess and whether it was right (left: you, right: the other one). */
  protected verdict(lcd: Lcd, y: number, mine: Sprite, mineOk: boolean, theirs: Sprite, theirsOk: boolean): void {
    lcd.sprite(mine, 1, y + (5 - mine.length));
    lcd.sprite(mineOk ? CHECK : CROSS, 3 + mine[0].length, y);
    const mark = theirsOk ? CHECK : CROSS;
    lcd.sprite(theirs, W - 1 - theirs[0].length, y + (5 - theirs.length));
    lcd.sprite(mark, W - 3 - theirs[0].length - mark[0].length, y);
  }
}

// ---------- Wohin? and Hoch oder tief: five rounds, both guess at once ----------

/** Rounds of guessing: 5, and one extra round on a tie. A round is shown once both have guessed. */
abstract class Rounds extends Duel {
  protected i = 0;
  protected total = 5;
  protected reveal: number | null = null;
  /** The guesses of both players by round (the other one may already have guessed the next round). */
  protected readonly mine = new Map<number, -1 | 1>();
  protected readonly theirs = new Map<number, -1 | 1>();

  /** The right answer of round `i` (-1 = left / lower, 1 = right / higher). */
  protected abstract answer(i: number): -1 | 1;
  protected abstract readonly revealMs: number;

  /** The current round (0-based) and how many there are (tests, header). */
  get round(): [number, number] {
    return [this.i, this.total];
  }

  press(k: 'a' | 'b', down: boolean): void {
    if (!down || this.outcome || this.reveal !== null || this.mine.has(this.i)) return;
    const g = k === 'a' ? -1 : 1;
    this.mine.set(this.i, g);
    this.outbox.push({ k: 'guess', r: this.i, g });
  }

  remote(m: Move): void {
    if (m.k !== 'guess' || m.r < 0 || m.r >= MAX_ROUNDS || this.theirs.has(m.r)) return;
    this.theirs.set(m.r, m.g);
  }

  update(now: number): void {
    if (this.outcome) return;
    if (this.reveal === null) {
      const a = this.mine.get(this.i);
      const b = this.theirs.get(this.i);
      if (a !== undefined && b !== undefined) {
        this.reveal = now;
        // the score counts at once: the top line and the picture agree
        const right = this.answer(this.i);
        if (a === right) this.me++;
        if (b === right) this.opp++;
      }
      return;
    }
    if (now - this.reveal < this.revealMs) return;
    if (this.i + 1 >= this.total) {
      // a tie after five rounds: one extra round decides (still tied: a draw); else the last picture stays
      if (this.me === this.opp && this.total === 5) this.total = MAX_ROUNDS;
      else return this.end(now);
    }
    this.i++;
    this.reveal = null;
  }

  protected headerNow(lcd: Lcd): void {
    const shown = this.reveal !== null;
    this.header(lcd, [this.mine.has(this.i) || shown, this.theirs.has(this.i) || shown], [this.i + (shown ? 1 : 0), this.total]);
  }

  /** "MIA ÜBERLEGT" while only you have chosen. */
  protected waiting(lcd: Lcd, y: number): void {
    if (this.mine.has(this.i) && !this.theirs.has(this.i)) lcd.textCenter(clipText(`${this.name} ÜBERLEGT`, W - 2, 'small'), y, 1, 'small');
    else if (this.total === MAX_ROUNDS && !this.mine.has(this.i)) lcd.textCenter('ENTSCHEIDUNG', y, 1, 'small');
  }
}

export class WohinDuel extends Rounds {
  protected readonly revealMs = 1500;
  private readonly dirs: (-1 | 1)[] = [];

  constructor(s: DuelSetup) {
    super('richtung', s);
    const r = rng(s.seed);
    for (let k = 0; k < MAX_ROUNDS; k++) this.dirs.push(r() < 0.5 ? -1 : 1);
  }

  protected answer(i: number): -1 | 1 {
    return this.dirs[i];
  }

  draw(lcd: Lcd, now: number): void {
    lcd.clear();
    const look = this.s.me;
    this.headerNow(lcd);
    for (let x = 0; x < W; x += 2) lcd.px(x, GROUND + 1, 2);
    const mine = this.mine.get(this.i);
    const theirs = this.theirs.get(this.i);
    if (this.reveal !== null && mine !== undefined && theirs !== undefined) {
      const dir = this.dirs[this.i];
      const t = Math.min(1, (now - this.reveal) / 450);
      const ok = mine === dir;
      const x = 32 + dir * Math.round((1 - (1 - t) ** 2) * 16);
      drawPetAt(lcd, look, x, GROUND - (t < 1 ? Math.round(Math.sin(t * Math.PI) * 4) : 0), t < 1 ? 'idle1' : ok ? 'happy' : 'idle0', dir < 0);
      arrow(lcd, dir < 0 ? 2 : W - 5, 22, dir);
      if (t >= 1) {
        this.verdict(lcd, 8, mine < 0 ? SMALL_L : SMALL_R, ok, theirs < 0 ? SMALL_L : SMALL_R, theirs === dir);
        lcd.round(20, 13, 24, 10, 0, true);
        lcd.textCenter(ok ? 'JA!' : 'NEIN', 14);
        if (ok) lcd.sprite(HEART_SMALL, x - 1, 24 + (Math.floor(now / 200) % 2));
      }
      return;
    }
    drawPetAt(lcd, look, 32, GROUND, Math.floor(now / 400) % 2 ? 'idle1' : 'blink', false);
    const blink = mine !== undefined ? 0 : Math.floor(now / 300) % 2;
    arrow(lcd, 3 - blink, 22, -1, mine !== undefined && mine > 0 ? 2 : 1);
    arrow(lcd, W - 6 + blink, 22, 1, mine !== undefined && mine < 0 ? 2 : 1);
    lcd.text('A', 3, 30, 1, 'small');
    lcd.text('B', W - 6, 30, 1, 'small');
    if (mine === undefined && this.total === 5) lcd.textCenter('?', 9);
    this.waiting(lcd, 9);
  }
}

export class HochTiefDuel extends Rounds {
  protected readonly revealMs = 1600;
  private readonly nums: number[] = [];

  constructor(s: DuelSetup) {
    super('hochtief', s);
    const r = rng(s.seed);
    this.nums.push(1 + Math.floor(r() * 9));
    for (let k = 0; k < MAX_ROUNDS; k++) {
      let n = this.nums[k];
      while (n === this.nums[k]) n = 1 + Math.floor(r() * 9);
      this.nums.push(n);
    }
  }

  /** The card shown in round `i` (tests: a player who reads it). */
  cardAt(i: number): number {
    return this.nums[i];
  }

  protected answer(i: number): -1 | 1 {
    return this.nums[i + 1] > this.nums[i] ? 1 : -1;
  }

  draw(lcd: Lcd, now: number): void {
    lcd.clear();
    this.headerNow(lcd);
    const n = this.nums[this.i];
    card(lcd, 8, 9, n);
    const mine = this.mine.get(this.i);
    const theirs = this.theirs.get(this.i);
    if (this.reveal !== null && mine !== undefined && theirs !== undefined) {
      const next = this.nums[this.i + 1];
      const t = (now - this.reveal) / 400;
      if (t < 0.5) card(lcd, 36, 9, null, 1 - t * 2);
      else card(lcd, 36, 9, next, Math.min(1, (t - 0.5) * 2));
      if (t >= 1) {
        const a = this.answer(this.i);
        lcd.sprite(a > 0 ? SMALL_UP : SMALL_DOWN, 30, 20);
        lcd.textCenter(mine === a ? 'RICHTIG' : 'FALSCH', 37, 1, 'small');
        this.verdict(lcd, 42, mine > 0 ? SMALL_UP : SMALL_DOWN, mine === a, theirs > 0 ? SMALL_UP : SMALL_DOWN, theirs === a);
      }
      return;
    }
    card(lcd, 36, 9, null);
    const blink = mine !== undefined ? 0 : Math.floor(now / 400) % 2;
    lcd.text('A', 2, 41, 1, 'small');
    lcd.sprite(SMALL_DOWN, 8, 42 + blink, { value: mine !== undefined && mine > 0 ? 2 : 1 });
    lcd.sprite(SMALL_UP, W - 14, 43 - blink, { value: mine !== undefined && mine < 0 ? 2 : 1 });
    lcd.text('B', W - 5, 41, 1, 'small');
    this.waiting(lcd, 37);
  }
}

// ---------- Sternenfang: 25 s, the same stars for both ----------

interface FallingStar {
  at: number;
  x: number;
  v: number;
  s: Sprite;
  caught: boolean;
}

export const STARS_MS = 25_000;
const SKY = 9;

export class SterneDuel extends Duel {
  private readonly stars: FallingStar[] = [];
  private x = 32;
  private dir: -1 | 1 = 1;
  private held = { a: false, b: false };
  private pops: { x: number; y: number; at: number }[] = [];
  private last: number;
  /** The own 25 s are over (the own final score went out). */
  private timeUp = false;
  /** The other player's final score. */
  private theirs: number | null = null;

  constructor(s: DuelSetup) {
    super('sterne', s);
    this.last = s.start;
    const r = rng(s.seed);
    for (let t = 0; t < STARS_MS - 1500; t += 600 + r() * 550) {
      const big = r() < 0.7;
      const v = 10 + r() * 10 + (t / 1000) * 0.35;
      this.stars.push({ at: s.start + t, x: 2 + Math.floor(r() * (W - 8)), v, s: big ? STAR : TWINKLE, caught: false });
    }
  }

  /** How many stars fall (an upper bound for scores). */
  get count(): number {
    return this.stars.length;
  }

  press(k: 'a' | 'b', down: boolean): void {
    if (this.timeUp) return;
    this.held[k] = down;
  }

  remote(m: Move): void {
    if (this.outcome) return;
    if (m.k === 'score' && this.theirs === null) this.opp = Math.max(this.opp, Math.min(m.n, this.count));
    else if (m.k === 'final' && this.theirs === null) {
      this.theirs = Math.min(m.n, this.count);
      this.opp = this.theirs;
    }
  }

  private y(st: FallingStar, now: number): number {
    return SKY + (st.v * (now - st.at)) / 1000;
  }

  update(now: number): void {
    if (this.outcome) return;
    if (!this.timeUp) {
      const t = Math.min(now, this.s.start + STARS_MS);
      const dt = Math.min(0.1, Math.max(0, (t - this.last) / 1000));
      this.last = t;
      const { w, h } = petSize(this.s.me.form);
      const move = (this.held.b ? 1 : 0) - (this.held.a ? 1 : 0);
      if (move) this.dir = move as -1 | 1;
      this.x = Math.max(w / 2, Math.min(W - w / 2, this.x + move * 38 * dt));
      const top = GROUND - h + 1;
      const left = this.x - w / 2;
      for (const st of this.stars) {
        if (st.caught || st.at > t) continue;
        const y = this.y(st, t);
        const sw = st.s[0].length;
        if (y + st.s.length >= top && y < top + 6 && st.x + sw > left + 1 && st.x < left + w - 1) {
          st.caught = true;
          this.me++;
          this.outbox.push({ k: 'score', n: this.me });
          this.pops.push({ x: st.x, y, at: now });
        }
      }
      if (now >= this.s.start + STARS_MS) {
        this.timeUp = true;
        this.held = { a: false, b: false };
        this.outbox.push({ k: 'final', n: this.me });
      }
    }
    // both 25 s are over: the stars decide
    if (this.timeUp && this.theirs !== null) this.end(now);
  }

  draw(lcd: Lcd, now: number): void {
    lcd.clear();
    const look = this.s.me;
    // after the own 25 s the picture stands still (until the other player's result is in)
    const t = this.timeUp ? Math.min(now, this.s.start + STARS_MS) : now;
    this.header(lcd);
    const left = Math.max(0, this.s.start + STARS_MS - t);
    const bw = Math.round(((W - 2) * left) / STARS_MS);
    for (let x = 0; x < W - 2; x++) lcd.px(1 + x, 7, x < bw ? 1 : 2);
    for (const st of this.stars) {
      if (st.caught || st.at > t) continue;
      const y = this.y(st, t);
      if (y < GROUND) lcd.sprite(st.s, st.x, Math.round(y));
    }
    this.pops = this.pops.filter((p) => now - p.at < 400);
    for (const p of this.pops) {
      lcd.sprite(SPARK, p.x, p.y - 2);
      lcd.text('+1', p.x + 4, Math.max(SKY, p.y - 6 - Math.round((now - p.at) / 80)), 1, 'small');
    }
    for (let x = 0; x < W; x += 2) lcd.px(x, GROUND + 1, 2);
    const walking = !this.timeUp && (this.held.a || this.held.b);
    drawPetAt(lcd, look, this.x, GROUND - (walking && Math.floor(now / 150) % 2 ? 1 : 0), walking ? (Math.floor(now / 150) % 2 ? 'idle1' : 'idle0') : 'happy', this.dir < 0);
  }

  /** test access: where the own pet stands */
  get petX(): number {
    return this.x;
  }
}

// ---------- Hüpfen: the same course for both; whoever stumbles first loses ----------

/** Stones on the shared course. */
export const COURSE_STONES = 30;

/** The course: where each stone comes in (distance run, px) and how it looks. The same for both players. */
export class Course {
  readonly at: number[] = [];
  readonly sprites: Sprite[] = [];

  constructor(seed: number, forms: FormId[]) {
    const r = rng(seed);
    // the stones of the bigger pet, the spacing of the wider one: fair for both
    const big = forms.some((f) => petSize(f).h > 15);
    const set = big ? BIG_ROCKS : ROCKS;
    const wide = forms.reduce((a, b) => (petSize(b).w > petSize(a).w ? b : a));
    const gaps = new JumpSim(wide, false, false, 0, r);
    let d = jumpSpeed(0) * 0.7;
    for (let i = 0; i < COURSE_STONES; i++) {
      this.at.push(d);
      this.sprites.push(set[Math.floor(r() * set.length)]);
      d += (jumpSpeed(i + 1) * gaps.gapMs(i)) / 1000;
    }
  }

  /** The running speed after `dist` px: it grows with the stones that came in (the same for both players). */
  speedAt(dist: number): number {
    let n = 0;
    while (n < this.at.length && this.at[n] + W - 12 <= dist) n++;
    return jumpSpeed(Math.min(n, 24));
  }
}

/**
 * JumpSim on the shared course: the speed only depends on the distance, the stones come from the course. Its clock
 * starts at 0 (ms since the start of play), so the other device can replay a run exactly from its jump times.
 */
export class CourseSim extends JumpSim {
  next = 0;

  constructor(
    look: Look,
    readonly course: Course,
  ) {
    super(look.form, look.senior, !!(look.hat && HATS[look.hat]), 0);
    this.manual = true;
  }

  override get speed(): number {
    return this.course.speedAt(this.dist);
  }

  /** Stones come in at the right edge (where they would be by now), a screen early, out of sight on the right. */
  feed(): void {
    while (this.next < this.course.at.length && this.course.at[this.next] <= this.dist + W) {
      this.place(W - (this.dist - this.course.at[this.next]), this.course.sprites[this.next]);
      this.next++;
    }
  }

  /** One fixed step with the stones that came in (false: it cannot run any more). */
  step1(): boolean {
    if (this.hit !== null || this.done) return false;
    this.feed();
    this.advance(this.t + JUMP_STEP);
    return true;
  }

  get done(): boolean {
    return this.score >= this.course.at.length;
  }
}

/** Free pixels between the own pet and the other player's ghost running beside it. */
const GHOST_GAP = 4;
/** How often the own run tells how far it got (ms of play). */
const AT_EVERY = 200;
/** At most this many steps are guessed ahead per picture. */
const GUESS_STEPS = 4000;

/**
 * The other player's run on this device: replayed from its jumps up to the time it has reported (`confirmed`), and
 * guessed a little further for the picture (it jumps just right) – its ghost runs right of the own pet, so it meets
 * each stone a moment earlier than the own pet does.
 */
export class GhostRun {
  private confirmed: CourseSim;
  private readonly jumps: number[] = [];
  private horizon = 0;
  /** The run is over (its final score came in): nothing more will come, it runs on freely. */
  private closed = false;

  constructor(
    private readonly look: Look,
    private readonly course: Course,
  ) {
    this.confirmed = new CourseSim(look, course);
  }

  get score(): number {
    return this.confirmed.score;
  }

  /** test access */
  get sim(): CourseSim {
    return this.confirmed;
  }

  jump(t: number): void {
    if (this.jumps.includes(t)) return;
    this.jumps.push(t);
    if (t < this.confirmed.t || (this.jumps.length > 1 && t < this.jumps[this.jumps.length - 2])) {
      // came late (out of order): replay from the start
      this.jumps.sort((a, b) => a - b);
      this.confirmed = new CourseSim(this.look, this.course);
      for (const j of this.jumps) this.confirmed.press(j);
    } else this.confirmed.press(t);
    this.run();
  }

  at(t: number): void {
    if (t > this.horizon) this.horizon = t;
    this.run();
  }

  close(): void {
    this.closed = true;
  }

  private run(): void {
    const c = this.confirmed;
    while (c.t + JUMP_STEP <= this.horizon && c.step1());
  }

  /** The ghost as it is when it has run `dist` px (guessed beyond what is known). */
  view(dist: number): CourseSim {
    const g = this.confirmed.clone();
    for (let i = 0; i < GUESS_STEPS && g.dist < dist; i++) {
      if (!this.closed && g.t + JUMP_STEP > this.horizon) guessJump(g);
      if (!g.step1()) break;
    }
    return g;
  }
}

/** A good player: jumps when the next stone's centre is half an air time away (the top of the jump is over it). */
export function guessJump(sim: CourseSim, lead = 1): void {
  if (!sim.grounded) return;
  const st = sim.stones.find((x) => !x.passed);
  if (!st) return;
  const reach = (sim.speed * AIRTIME) / 2000;
  const centre = st.x + st.s[0].length / 2 - sim.px;
  if (centre <= reach * lead && centre > -st.s[0].length) sim.press(sim.t);
}

export class HuepfenDuel extends Duel {
  readonly course: Course;
  private readonly mine: CourseSim;
  private readonly ghost: GhostRun;
  /** Where the ghost is drawn: this many px right of where its own device draws it. */
  private readonly shift: number;
  private mineFinal: number | null = null;
  private theirs: number | null = null;
  private lastAt = 0;

  constructor(s: DuelSetup) {
    super('huepfen', s);
    this.course = new Course(s.seed, [s.me.form, s.opp.form]);
    this.mine = new CourseSim(s.me, this.course);
    this.ghost = new GhostRun(s.opp, this.course);
    // the ghost runs right of the own pet, with a little room between them (both fit: at most 24 px wide each)
    const m = this.mine;
    const at = m.px + Math.ceil(m.w / 2) + GHOST_GAP + Math.ceil(petSize(s.opp.form).w / 2);
    this.shift = at - this.ghost.sim.px;
  }

  /** test access: the own run, the other player's replayed run */
  get sims(): [CourseSim, CourseSim] {
    return [this.mine, this.ghost.sim];
  }

  /** test access: where the ghost is drawn (left edge) */
  ghostX(): number {
    return this.ghost.view(this.mine.dist + this.shift).petX + this.shift;
  }

  press(_k: 'a' | 'b', down: boolean, now: number): void {
    if (!down || this.outcome || this.mineFinal !== null) return;
    const t = Math.max(now - this.s.start, this.mine.t);
    this.mine.press(t);
    this.outbox.push({ k: 'jump', t });
  }

  remote(m: Move): void {
    if (this.theirs !== null) return;
    if (m.k === 'jump') this.ghost.jump(m.t);
    else if (m.k === 'at') this.ghost.at(m.t);
    else if (m.k === 'final') {
      this.theirs = Math.min(m.n, COURSE_STONES);
      this.ghost.close();
    }
  }

  /**
   * Who stumbles at the earlier stone loses; at the same stone it is a draw; both through the whole course is a
   * draw, too. The own run stops when it stumbles, reaches the end, or has cleared more stones than the other
   * player's final score; then its own final score goes out. The outcome compares the two final scores.
   */
  update(now: number): void {
    if (this.outcome) return;
    const m = this.mine;
    const el = now - this.s.start;
    while (this.mineFinal === null) {
      if (m.hit !== null || m.done || (this.theirs !== null && m.score > this.theirs)) {
        this.mineFinal = m.score;
        this.outbox.push({ k: 'final', n: m.score });
        break;
      }
      if (m.t + JUMP_STEP > el) break;
      m.step1();
      if (m.t - this.lastAt >= AT_EVERY) {
        this.lastAt = m.t;
        this.outbox.push({ k: 'at', t: m.t });
      }
    }
    this.me = m.score;
    this.opp = this.theirs ?? this.ghost.score;
    if (this.mineFinal !== null && this.theirs !== null) this.end(now, compare(this.mineFinal, this.theirs));
  }

  /** How it ended: who stumbled (null: nobody, both made it to the end). */
  get stumbled(): 'me' | 'opp' | 'both' | null {
    const o = this.outcome;
    if (o === 'win') return 'opp';
    if (o === 'lose') return 'me';
    return this.me >= COURSE_STONES ? null : 'both';
  }

  draw(lcd: Lcd): void {
    lcd.clear();
    const a = this.mine;
    const b = this.ghost.view(a.dist + this.shift);
    this.header(lcd);
    for (let i = 0; i < 2; i++) {
      const cx = Math.round(W - ((a.dist * 0.3 + i * 40) % (W + 16)));
      lcd.sprite(['.###..', '#...##', '.####.'], cx, 10 + i * 7, { value: 2 });
    }
    for (let x = 0; x < W; x++) lcd.px(x, GROUND + 1, 1);
    for (let x = 0; x < W; x++) if ((x + Math.floor(a.dist)) % 7 === 0) lcd.px(x, GROUND + 3, 2);
    for (const st of a.stones) lcd.sprite(st.s, Math.round(st.x), GROUND - st.s.length + 1);
    // the other player's pet: a faint ghost on the same course, beside the own pet
    const gx = b.petX + this.shift;
    drawPet(lcd, this.s.opp, gx, b.petY, b.frame, false, true, false);
    drawPet(lcd, this.s.me, a.petX, a.petY, a.frame, false, false, false);
    if (a.hit !== null) lcd.sprite(['#.#', '.#.', '#.#'], Math.min(W - 4, a.petX + a.w + 1), Math.max(8, a.petY - 4), { value: 1 });
    if (b.hit !== null) lcd.sprite(['#.#', '.#.', '#.#'], Math.min(W - 4, gx + b.w + 1), Math.max(8, b.petY - 4), { value: 2 });
  }
}

export function createDuel(game: GameId, s: DuelSetup): Duel {
  if (game === 'richtung') return new WohinDuel(s);
  if (game === 'hochtief') return new HochTiefDuel(s);
  if (game === 'sterne') return new SterneDuel(s);
  return new HuepfenDuel(s);
}

// ---------- the end of a duel (both screens) ----------

/** Winner and score, both pets happy (the loser too), the keys for what comes next. */
export function drawDuelEnd(lcd: Lcd, duel: Duel, now: number, since: number): void {
  lcd.clear();
  const o = duel.outcome ?? 'draw';
  const name = duel.name;
  let title = o === 'win' ? 'GEWONNEN!' : o === 'draw' ? 'GLEICHSTAND' : `${name} GEWINNT`;
  if (textWidth(title) > W - 2) title = `${name} SIEGT`;
  if (textWidth(title) > W - 2) title = 'VERLOREN';
  lcd.textCenter(title, 0);
  const score = `${duel.me}:${duel.opp}`;
  bigText(lcd, score, (W - bigWidth(score)) >> 1, 8);
  if (o === 'win') {
    for (let i = 0; i < 12; i++) {
      const x = (i * 37 + 5) % W;
      const y = Math.round((((now - since) / 1000) * (10 + ((i * 7) % 9)) + i * 9) % 30) + 9;
      lcd.px(x + Math.round(Math.sin(y / 3)), y, (x + y) % 2 ? 1 : 2);
    }
  }
  const hop = (ph: number) => Math.round(Math.abs(Math.sin((now + ph) / 170)) * 2);
  const fr = (ph: number): FrameName => (Math.floor((now + ph) / 340) % 2 ? 'happy' : 'idle0');
  drawBust(lcd, duel.s.me, 13, 41 - hop(0), 18, fr(0));
  drawBust(lcd, duel.s.opp, W - 13, 41 - hop(170), 18, fr(170));
  lcd.sprite(HEART_SMALL, 30, 31 + (Math.floor(now / 300) % 2));
  const hint = Math.floor((now - since) / 1400) % 2 ? 'B: ZURÜCK' : 'A: REVANCHE';
  lcd.textCenter(hint, 43, 1, 'small');
}

/**
 * Minigames on the LCD. Controls: A = left / first choice, B = right / second choice (also tap the left / right half
 * of the screen). Every game starts with a title card (short help, any button starts), counts down 3-2-1 and ends on a
 * result screen; any button then leaves it.
 */
import { H, Lcd, W, textWidth } from '../art/lcd.ts';
import { drawBust, drawPet, drawPetAt, petSize, type Look } from '../art/scene.ts';
import { bigText, bigWidth } from '../art/screens.ts';
import { COIN, HATS, HEART_SMALL, petFrame, SPARK, STAR, TWINKLE, type FrameName, type Sprite } from '../art/sprites.ts';
import { gameCoins, roundCoins, starCoins } from '../game/rules.ts';
import type { FormId } from '../game/types.ts';

/** Longest title / help line (pixels): keeps 3 px free at both edges. */
export const TEXT_MAX = W - 6;

export interface Result {
  won: boolean;
  coins: number;
}

export interface MiniGame {
  press(b: 'a' | 'b', down: boolean, now: number): void;
  frame(lcd: Lcd, now: number, look: Look): void;
  /** Set once the player left the result screen. */
  result: Result | null;
  /** True while the result screen is shown (the outcome is known, the player has not left yet). */
  readonly over: boolean;
  /**
   * Freeze the game (the device is out of sight): its clock stops, input is ignored and "PAUSE" is shown.
   * `resume` continues after a short 3-2-1 (only during play); the paused time does not count.
   */
  pause(now: number): void;
  resume(now: number): void;
  /** True from `pause` until play continues (including the 3-2-1 after `resume`). */
  readonly paused: boolean;
}

export interface GameInfo {
  id: string;
  name: string;
  lcd: string;
  help: string;
  create: (now: number) => MiniGame;
}

export const GAME_GROUND = 44;
const GROUND = GAME_GROUND;
const COUNT_MS = 2000;
/** The 3-2-1 after a pause (during play). */
export const RESUME_MS = 1500;

export function arrow(lcd: Lcd, x: number, y: number, dir: -1 | 1, v = 1): void {
  const s = ['..#', '.##', '###', '.##', '..#'];
  lcd.sprite(s, x, y, { flip: dir > 0, value: v });
}

/** Title → countdown → play → result. Subclasses implement the play phase. */
abstract class Base implements MiniGame {
  result: Result | null = null;
  protected phase: 'title' | 'count' | 'play' | 'over' = 'title';
  protected startAt = 0;
  private outcome: { won: boolean; coins: number; line: string; at: number } | null = null;

  get over(): boolean {
    return this.phase === 'over';
  }
  private confetti: { x: number; y: number; v: number }[] = [];
  /** Paused time so far: the game sees `now - offset`. */
  private offset = 0;
  private pausedAt: number | null = null;
  private resumeAt: number | null = null;

  get paused(): boolean {
    return this.pausedAt !== null;
  }

  pause(now: number): void {
    if (this.pausedAt === null) {
      this.pausedAt = now;
      // held keys are let go (their key-up may never arrive)
      if (this.phase === 'play') {
        const t = now - this.offset;
        this.input('a', false, t);
        this.input('b', false, t);
      }
    }
    this.resumeAt = null;
  }

  resume(now: number): void {
    if (this.pausedAt === null || this.resumeAt !== null) return;
    if (this.phase === 'play') this.resumeAt = now;
    else this.unpause(now);
  }

  private unpause(now: number): void {
    if (this.pausedAt === null) return;
    this.offset += Math.max(0, now - this.pausedAt);
    this.pausedAt = null;
    this.resumeAt = null;
  }

  protected abstract readonly title: string;
  /** two short lines of help for the title card (small font, ≤ 15 characters each) */
  protected abstract readonly tips: [string, string];

  protected finish(won: boolean, coins: number, line: string, now: number): void {
    this.outcome = { won, coins: gameCoins(coins), line, at: now };
    this.phase = 'over';
    this.confetti = won ? Array.from({ length: 14 }, (_, i) => ({ x: (i * 37) % W, y: -((i * 13) % 30), v: 10 + ((i * 7) % 9) })) : [];
  }

  press(b: 'a' | 'b', down: boolean, real: number): void {
    if (this.pausedAt !== null) return;
    const now = real - this.offset;
    if (this.phase === 'title') {
      if (down) {
        this.phase = 'count';
        this.startAt = now;
      }
      return;
    }
    if (this.phase === 'count') return;
    if (this.phase === 'over') {
      if (down && this.outcome && now - this.outcome.at > 700) this.result = { won: this.outcome.won, coins: this.outcome.coins };
      return;
    }
    this.input(b, down, now);
  }

  frame(lcd: Lcd, real: number, look: Look): void {
    if (this.pausedAt !== null && this.resumeAt !== null && real - this.resumeAt >= RESUME_MS) this.unpause(real);
    if (this.pausedAt === null) return this.step(lcd, real - this.offset, look);
    // frozen: the last picture (no time passes) with a box on top
    this.step(lcd, this.pausedAt - this.offset, look);
    lcd.round(14, 0, 36, 19, 0, true);
    lcd.round(14, 0, 36, 19, 1, false);
    if (this.resumeAt === null) lcd.textCenter('PAUSE', 6);
    else {
      const n = 3 - Math.floor((real - this.resumeAt) / (RESUME_MS / 3));
      bigText(lcd, `${n}`, 32 - (bigWidth(`${n}`) >> 1), 2);
    }
  }

  private step(lcd: Lcd, now: number, look: Look): void {
    lcd.clear();
    if (this.phase === 'title') return this.drawTitle(lcd, now, look);
    if (this.phase === 'count') {
      const t = now - this.startAt;
      if (t >= COUNT_MS) {
        this.phase = 'play';
        this.begin(now);
      } else {
        this.preview(lcd, now, look);
        // a small box at the top: the pet below stays visible
        const n = 3 - Math.floor(t / 500);
        lcd.round(21, 0, 22, 19, 0, true);
        lcd.round(21, 0, 22, 19, 1, false);
        if (n > 0) bigText(lcd, `${n}`, 32 - (bigWidth(`${n}`) >> 1), 2);
        else lcd.textCenter('LOS!', 6);
        // a bar shrinking with the half second
        const k = 1 - (t % 500) / 500;
        for (let i = 0; i < Math.round(16 * k); i++) lcd.px(24 + i, 17, 2);
        return;
      }
    }
    if (this.phase === 'over' && this.outcome) return this.drawOver(lcd, now, look);
    this.draw(lcd, now, look);
  }

  private drawTitle(lcd: Lcd, now: number, look: Look): void {
    lcd.textCenter(this.title, 2);
    for (let x = 4; x < W - 4; x += 2) lcd.px(x, 11, 2);
    lcd.sprite(TWINKLE, 0, 4 + (Math.floor(now / 400) % 2), { value: 2 });
    lcd.sprite(TWINKLE, W - 3, 4 + (Math.floor(now / 400 + 1) % 2), { value: 2 });
    lcd.textCenter(this.tips[0], 15, 1, 'small');
    lcd.textCenter(this.tips[1], 22, 1, 'small');
    // the pet (big ones as a bust) between the help and the start hint
    drawBust(lcd, look, 32, 46, 17, Math.floor(now / 500) % 2 ? 'idle1' : 'idle0');
    if (Math.floor(now / 500) % 2) {
      lcd.text('A/B', 1, 41, 1, 'small');
      lcd.text('LOS', W - 1 - textWidth('LOS', 'small'), 41, 1, 'small');
    }
  }

  private drawOver(lcd: Lcd, now: number, look: Look): void {
    const o = this.outcome!;
    const dt = 1 / 30;
    for (const c of this.confetti) {
      c.y += c.v * dt;
      if (c.y > H) c.y = -2;
      lcd.px(c.x + Math.round(Math.sin(c.y / 3)), c.y, (c.x + Math.floor(c.y)) % 2 ? 1 : 2);
    }
    lcd.textCenter(o.won ? 'GEWONNEN!' : 'SCHADE!', 2);
    lcd.textCenter(o.line, 12, 1, 'small');
    const coins = `+${o.coins}`;
    const { w: pw } = petSize(look.form);
    const px = Math.max(pw / 2 + 2, 16);
    drawPetAt(lcd, look, px, 46, o.won ? (Math.floor(now / 300) % 2 ? 'happy' : 'idle0') : 'sad', false);
    const rx = Math.round(px + pw / 2 + 4);
    const cw = 7 + textWidth(coins);
    const cx = Math.round(rx + (W - rx - cw) / 2);
    lcd.sprite(COIN, cx, 25);
    lcd.text(coins, cx + 7, 24);
    if (now - o.at > 700 && Math.floor(now / 500) % 2) {
      lcd.text('WEITER', W - 1 - textWidth('WEITER', 'small'), 41, 1, 'small');
    }
  }

  /** Called once when play starts. */
  protected begin(_now: number): void {}
  /** What is shown behind the countdown (default: the pet on the ground). */
  protected preview(lcd: Lcd, _now: number, look: Look): void {
    drawPetAt(lcd, look, 32, GROUND, 'idle0', false);
  }
  protected abstract input(b: 'a' | 'b', down: boolean, now: number): void;
  protected abstract draw(lcd: Lcd, now: number, look: Look): void;
}

/** Five round markers: filled = right, hollow = open, crossed = wrong. */
function rounds(lcd: Lcd, results: boolean[], total: number, x: number, y: number): void {
  for (let i = 0; i < total; i++) {
    const r = results[i];
    const xx = x + i * 6;
    if (r === undefined) lcd.round(xx, y, 5, 5, 2, false);
    else if (r) lcd.round(xx, y, 5, 5, 1, true);
    else lcd.sprite(['#...#', '.#.#.', '..#..', '.#.#.', '#...#'], xx, y);
  }
}

// ---------- 1: which way will it go? ----------

class Direction extends Base {
  protected readonly title = 'WOHIN?';
  protected readonly tips: [string, string] = ['A: NACH LINKS', 'B: NACH RECHTS'];
  private results: boolean[] = [];
  private reveal: { guess: number; dir: number; at: number } | null = null;

  protected input(b: 'a' | 'b', down: boolean, now: number): void {
    if (!down || this.reveal) return;
    this.reveal = { guess: b === 'a' ? -1 : 1, dir: Math.random() < 0.5 ? -1 : 1, at: now };
  }

  protected draw(lcd: Lcd, now: number, look: Look): void {
    rounds(lcd, this.results, 5, 18, 1);
    for (let x = 0; x < W; x += 2) lcd.px(x, GROUND + 1, 2);
    if (this.reveal) {
      const r = this.reveal;
      const t = Math.min(1, (now - r.at) / 450);
      const ok = r.guess === r.dir;
      const x = 32 + r.dir * Math.round((1 - (1 - t) ** 2) * 16);
      drawPetAt(lcd, look, x, GROUND - (t < 1 ? Math.round(Math.sin(t * Math.PI) * 4) : 0), t < 1 ? 'idle1' : ok ? 'happy' : 'sad', r.dir < 0);
      arrow(lcd, r.dir < 0 ? 2 : W - 5, 22, r.dir as -1 | 1);
      if (t >= 1) {
        lcd.round(20, 9, 24, 11, 0, true);
        lcd.textCenter(ok ? 'JA!' : 'NEIN', 11);
        if (ok) lcd.sprite(HEART_SMALL, x - 1, 14 + (Math.floor(now / 200) % 2));
      }
      if (now - r.at > 1300) {
        this.results.push(ok);
        this.reveal = null;
        if (this.results.length === 5) {
          const score = this.results.filter(Boolean).length;
          this.finish(score >= 3, roundCoins(score), `${score} VON 5`, now);
        }
      }
    } else {
      drawPetAt(lcd, look, 32, GROUND, Math.floor(now / 400) % 2 ? 'idle1' : 'blink', false);
      const blink = Math.floor(now / 300) % 2;
      arrow(lcd, 3 - blink, 22, -1);
      arrow(lcd, W - 6 + blink, 22, 1);
      lcd.text('A', 3, 30, 1, 'small');
      lcd.text('B', W - 6, 30, 1, 'small');
      lcd.textCenter('?', 9);
    }
  }
}

// ---------- 2: higher or lower ----------

export function card(lcd: Lcd, x: number, y: number, n: number | null, widthK = 1): void {
  const w = Math.max(2, Math.round(20 * widthK));
  const cx = x + 10 - (w >> 1);
  lcd.round(cx, y, w, 26, 0, true);
  lcd.round(cx, y, w, 26, 1, false);
  if (w < 16) return;
  if (n === null) {
    for (let j = 2; j < 24; j++) for (let i = 2; i < w - 2; i++) if ((i + j) % 3 === 0) lcd.px(cx + i, y + j, 2);
    lcd.text('?', cx + (w >> 1) - 2, y + 10);
    return;
  }
  bigText(lcd, `${n}`, cx + (w >> 1) - (bigWidth(`${n}`) >> 1), y + 6);
}

class HighLow extends Base {
  protected readonly title = 'HOCH/TIEF';
  protected readonly tips: [string, string] = ['NÄCHSTE KARTE?', 'A:TIEF B:HOCH'];
  private results: boolean[] = [];
  private n = 1 + Math.floor(Math.random() * 9);
  private reveal: { next: number; ok: boolean; at: number; guess: 'a' | 'b' } | null = null;

  protected input(b: 'a' | 'b', down: boolean, now: number): void {
    if (!down || this.reveal) return;
    let next = this.n;
    while (next === this.n) next = 1 + Math.floor(Math.random() * 9);
    const higher = next > this.n;
    this.reveal = { next, ok: (b === 'b') === higher, at: now, guess: b };
  }

  protected preview(lcd: Lcd): void {
    card(lcd, 8, 12, this.n);
    card(lcd, 36, 12, null);
  }

  protected draw(lcd: Lcd, now: number): void {
    rounds(lcd, this.results, 5, 18, 1);
    card(lcd, 8, 12, this.n);
    if (this.reveal) {
      const r = this.reveal;
      const t = (now - r.at) / 400;
      // the card flips: shrink, then grow with the number
      if (t < 0.5) card(lcd, 36, 12, null, 1 - t * 2);
      else card(lcd, 36, 12, r.next, Math.min(1, (t - 0.5) * 2));
      if (t >= 1) {
        lcd.textCenter(r.ok ? 'RICHTIG' : 'FALSCH', 40);
        lcd.sprite(r.next > this.n ? ['..#..', '.###.', '#####'] : ['#####', '.###.', '..#..'], 30, 23);
      }
      if (now - r.at > 1400) {
        this.results.push(r.ok);
        this.n = r.next;
        this.reveal = null;
        if (this.results.length === 5) {
          const score = this.results.filter(Boolean).length;
          this.finish(score >= 3, roundCoins(score), `${score} VON 5`, now);
        }
      }
    } else {
      card(lcd, 36, 12, null);
      const blink = Math.floor(now / 400) % 2;
      lcd.text('A', 2, 41, 1, 'small');
      lcd.sprite(['#####', '.###.', '..#..'], 8, 41 + blink);
      lcd.sprite(['..#..', '.###.', '#####'], W - 14, 42 - blink);
      lcd.text('B', W - 5, 41, 1, 'small');
    }
  }
}

// ---------- 3: catch the falling stars ----------

class Stars extends Base {
  protected readonly title = 'STERNE';
  protected readonly tips: [string, string] = ['FANG 10 STERNE', 'A/B: LAUFEN'];
  private x = 32;
  private held: { a: boolean; b: boolean } = { a: false, b: false };
  private stars: { x: number; y: number; v: number; s: Sprite }[] = [];
  private pops: { x: number; y: number; at: number }[] = [];
  private score = 0;
  private last = 0;
  private spawn = 0;
  private end = 0;
  private dir: -1 | 1 = 1;

  protected begin(now: number): void {
    this.end = now + 25_000;
    this.last = now;
    this.spawn = now;
  }

  protected input(b: 'a' | 'b', down: boolean): void {
    this.held[b] = down;
  }

  protected draw(lcd: Lcd, now: number, look: Look): void {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const { w, h } = petSize(look.form);
    const move = (this.held.b ? 1 : 0) - (this.held.a ? 1 : 0);
    if (move) this.dir = move as -1 | 1;
    this.x = Math.max(w / 2, Math.min(W - w / 2, this.x + move * 38 * dt));
    if (now > this.spawn) {
      this.spawn = now + 600 + Math.random() * 550;
      const big = Math.random() < 0.7;
      this.stars.push({ x: 2 + Math.floor(Math.random() * (W - 8)), y: 3, v: 10 + Math.random() * 10 + this.score * 0.4, s: big ? STAR : TWINKLE });
    }
    for (const s of this.stars) s.y += s.v * dt;
    const top = GROUND - h + 1;
    const left = this.x - w / 2;
    this.stars = this.stars.filter((s) => {
      const sw = s.s[0].length;
      if (s.y + s.s.length >= top && s.y < top + 6 && s.x + sw > left + 1 && s.x < left + w - 1) {
        this.score++;
        this.pops.push({ x: s.x, y: s.y, at: now });
        return false;
      }
      return s.y < GROUND;
    });
    // sky: time bar on top
    const left_ = Math.max(0, this.end - now);
    const bw = Math.round(((W - 2) * left_) / 25_000);
    for (let x = 0; x < W - 2; x++) lcd.px(1 + x, 0, x < bw ? 1 : 2);
    for (const s of this.stars) lcd.sprite(s.s, s.x, Math.round(s.y));
    this.pops = this.pops.filter((p) => now - p.at < 400);
    for (const p of this.pops) {
      lcd.sprite(SPARK, p.x, p.y - 2);
      lcd.text('+1', p.x + 4, p.y - 6 - Math.round((now - p.at) / 80), 1, 'small');
    }
    for (let x = 0; x < W; x += 2) lcd.px(x, GROUND + 1, 2);
    const walking = move !== 0;
    drawPetAt(lcd, look, this.x, GROUND - (walking && Math.floor(now / 150) % 2 ? 1 : 0), walking ? (Math.floor(now / 150) % 2 ? 'idle1' : 'idle0') : 'happy', this.dir < 0);
    lcd.sprite(STAR, 1, 2);
    lcd.text(`${this.score}`, 7, 2, 1, 'small');
    const sec = `${Math.ceil(left_ / 1000)}`;
    lcd.text(sec, W - 1 - textWidth(sec, 'small'), 2, 1, 'small');
    if (now >= this.end) this.finish(this.score >= 10, starCoins(this.score), `${this.score} STERNE`, now);
  }
}

// ---------- 4: jump over the stones ----------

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
 * Tuning of "Hüpfen". Times in ms, distances in LCD pixels.
 * - v / g: jump speed and gravity (px/s, px/s²): 1.25 s in the air, about 15 px high
 * - speed0 / ramp: scroll speed at the start and its growth per stone (up to score 24)
 * - buffer: a press up to this long before landing jumps right on landing
 * - rest: the least time on the ground between two stones (plus the time the pet needs to pass a stone)
 */
export const JUMP = { v: 50, g: 80, speed0: 38, ramp: 0.8, buffer: 150, rest: 400 };
/** Fixed physics step: the game plays the same at any frame rate. */
export const JUMP_STEP = 1000 / 240;
/** Air time of one jump (ms). */
export const AIRTIME = ((2 * JUMP.v) / JUMP.g) * 1000;

export const jumpSpeed = (score: number) => JUMP.speed0 + JUMP.ramp * Math.min(score, 24);
const runnerX = (w: number) => Math.max(12, Math.ceil(w / 2) + 2);
export const stonesFor = (form: FormId) => (petSize(form).h > 15 ? BIG_ROCKS : ROCKS);

/** Opaque cells of a pet frame (outline, shading and the filled inside): what a stone can touch. */
const maskCache = new Map<string, { w: number; h: number; on: Uint8Array }>();
function petMask(form: FormId, frame: FrameName, senior: boolean, hatted: boolean): { w: number; h: number; on: Uint8Array } {
  const key = `${form}/${frame}/${senior}/${hatted}`;
  let m = maskCache.get(key);
  if (!m) {
    const s = petFrame(form, frame, senior, hatted).sprite;
    const w = s[0].length;
    const on = new Uint8Array(w * s.length);
    s.forEach((row, y) => [...row].forEach((c, x) => (on[y * w + x] = c === '.' ? 0 : 1)));
    m = { w, h: s.length, on };
    maskCache.set(key, m);
  }
  return m;
}
const stoneCells = new Map<Sprite, [number, number][]>();
function cellsOf(s: Sprite): [number, number][] {
  let c = stoneCells.get(s);
  if (!c) {
    c = [];
    s.forEach((row, y) => [...row].forEach((ch, x) => ch !== '.' && c!.push([x, y])));
    stoneCells.set(s, c);
  }
  return c;
}

export interface Stone {
  x: number;
  s: Sprite;
  passed: boolean;
}

/**
 * The rules of "Hüpfen" without drawing: fixed-step physics, a jump buffer, fair stone spacing and pixel-exact
 * collisions (a stone only counts when one of its pixels touches a pixel of the pet as it is drawn).
 */
export class JumpSim {
  t: number;
  y = 0;
  v = 0;
  score = 0;
  stones: Stone[] = [];
  hit: number | null = null;
  dist = 0;
  landedAt: number | null = null;
  /** no automatic stones (tests place them by hand) */
  manual = false;
  readonly w: number;
  readonly h: number;
  readonly px: number;
  readonly set: Sprite[];
  private presses: number[] = [];
  private buffered: number | null = null;
  private firstAt: number;
  private gapPx = 0;

  constructor(
    readonly form: FormId,
    readonly senior = false,
    readonly hatted = false,
    start = 0,
    readonly rand: () => number = Math.random,
  ) {
    const { w, h } = petSize(form);
    this.w = w;
    this.h = h;
    this.px = runnerX(w);
    this.set = stonesFor(form);
    this.t = start;
    this.firstAt = start + 700;
  }

  get speed(): number {
    return jumpSpeed(this.score);
  }

  get grounded(): boolean {
    return this.y === 0 && this.v === 0;
  }

  /** The frame the pet is drawn with right now (collisions use exactly this picture). */
  get frame(): FrameName {
    if (this.hit !== null) return 'sad';
    if (!this.grounded) return 'happy';
    return Math.floor(this.t / 140) % 2 ? 'idle1' : 'idle0';
  }

  /** Top-left corner of the pet on the LCD. */
  get petX(): number {
    return Math.round(this.px - this.w / 2);
  }
  get petY(): number {
    return GROUND - Math.round(this.y) - this.h + 1;
  }

  /** A button press at time `at` (it may lie between two frames; it is applied at that moment). */
  press(at: number): void {
    if (this.hit !== null) return;
    this.presses.push(Math.max(at, this.t));
  }

  /** Runs the physics up to time `to`. */
  advance(to: number): void {
    while (this.hit === null && this.t + JUMP_STEP <= to) this.step();
  }

  /** Time between two stones (ms): air time, rest on the ground, passing time and a random extra. */
  gapMs(score: number, r = this.rand()): number {
    const pass = ((this.w + 6) / jumpSpeed(score + 1)) * 1000;
    return AIRTIME + JUMP.rest + pass + r * Math.max(250, 1100 - score * 40);
  }

  place(x: number, s: Sprite): void {
    this.stones.push({ x, s, passed: false });
  }

  /** An independent copy in the same state (duels: the other player's run, guessed ahead from here). */
  clone(): this {
    const c = Object.assign(Object.create(Object.getPrototypeOf(this) as object) as this, this);
    c.stones = this.stones.map((st) => ({ ...st }));
    c.presses = [...this.presses];
    return c;
  }

  private jump(): void {
    this.v = JUMP.v;
    this.buffered = null;
  }

  private step(): void {
    const dt = JUMP_STEP / 1000;
    this.t += JUMP_STEP;
    while (this.presses.length && this.presses[0] <= this.t) {
      const at = this.presses.shift()!;
      if (this.grounded) this.jump();
      else this.buffered = at;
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
    const sp = this.speed;
    this.dist += sp * dt;
    for (const st of this.stones) st.x -= sp * dt;
    this.stones = this.stones.filter((st) => st.x > -8);
    if (!this.manual) {
      const last = this.stones[this.stones.length - 1];
      if (last ? last.x <= W - this.gapPx : this.t >= this.firstAt) {
        this.place(W, this.set[Math.floor(this.rand() * this.set.length)]);
        this.gapPx = (jumpSpeed(this.score + 1) * this.gapMs(this.score)) / 1000;
      }
    }
    const x0 = this.petX;
    for (const st of this.stones) {
      if (this.touches(st)) {
        this.hit = this.t;
        return;
      }
      if (!st.passed && Math.round(st.x) + st.s[0].length <= x0) {
        st.passed = true;
        this.score++;
      }
    }
  }

  /** Pixel-exact: does a stone pixel lie on a pixel of the pet (as drawn this moment)? */
  touches(st: Stone): boolean {
    const m = petMask(this.form, this.frame, this.senior, this.hatted);
    const px = this.petX;
    const py = this.petY;
    const sx = Math.round(st.x);
    const sy = GROUND - st.s.length + 1;
    if (sx >= px + m.w || sx + st.s[0].length <= px || sy >= py + m.h || GROUND < py) return false;
    for (const [cx, cy] of cellsOf(st.s)) {
      const x = sx + cx - px;
      const y = sy + cy - py;
      if (x >= 0 && y >= 0 && x < m.w && y < m.h && m.on[y * m.w + x]) return true;
    }
    return false;
  }
}

class Jump extends Base {
  protected readonly title = 'HÜPFEN';
  protected readonly tips: [string, string] = ['SPRING ÜBER', 'DIE STEINE: A/B'];
  private sim: JumpSim | null = null;
  private startT = 0;
  private dust: { x: number; at: number }[] = [];
  private lastLand: number | null = null;

  /** test access */
  get state(): JumpSim | null {
    return this.sim;
  }

  protected begin(now: number): void {
    this.startT = now;
  }

  protected preview(lcd: Lcd, _now: number, look: Look): void {
    this.ground(lcd, 0);
    const { w, h } = petSize(look.form);
    drawPet(lcd, look, Math.round(runnerX(w) - w / 2), GROUND - h + 1, 'idle0', false, false, false);
  }

  private ground(lcd: Lcd, dist: number): void {
    for (let x = 0; x < W; x++) lcd.px(x, GROUND + 1, 1);
    for (let x = 0; x < W; x++) if ((x + Math.floor(dist)) % 7 === 0) lcd.px(x, GROUND + 3, 2);
  }

  private ensure(look: Look): JumpSim {
    if (!this.sim || this.sim.form !== look.form) this.sim = new JumpSim(look.form, look.senior, !!(look.hat && HATS[look.hat]), this.startT);
    return this.sim;
  }

  protected input(_b: 'a' | 'b', down: boolean, now: number): void {
    if (down && this.sim) this.sim.press(now);
    else if (down) this.pending = now;
  }
  private pending: number | null = null;

  protected draw(lcd: Lcd, now: number, look: Look): void {
    const sim = this.ensure(look);
    if (this.pending !== null) {
      sim.press(this.pending);
      this.pending = null;
    }
    sim.advance(now);
    if (sim.landedAt !== null && sim.landedAt !== this.lastLand) {
      this.lastLand = sim.landedAt;
      this.dust.push({ x: sim.px, at: now });
    }
    if (sim.hit === null && sim.score >= 25) return this.finish(true, sim.score, 'SUPER! 25', now);
    // clouds (parallax)
    for (let i = 0; i < 2; i++) {
      const cx = Math.round(W - ((sim.dist * 0.3 + i * 40) % (W + 16)));
      lcd.sprite(['.###..', '#...##', '.####.'], cx, 6 + i * 7, { value: 2 });
    }
    this.ground(lcd, sim.dist);
    for (const st of sim.stones) lcd.sprite(st.s, Math.round(st.x), GROUND - st.s.length + 1);
    // the pet exactly where the rules see it (no cane while jumping)
    drawPet(lcd, look, sim.petX, sim.petY, sim.frame, false, false, false);
    this.dust = this.dust.filter((d) => now - d.at < 300);
    for (const d of this.dust) {
      const k = Math.round((now - d.at) / 60);
      lcd.px(d.x - sim.w / 2 - k, GROUND, 2);
      lcd.px(d.x + sim.w / 2 + k, GROUND, 2);
    }
    if (sim.hit !== null) {
      // the stumble: the picture stays at the moment of the touch
      lcd.sprite(['#.#', '.#.', '#.#'], Math.min(W - 4, sim.petX + sim.w + 1), Math.max(0, sim.petY - 4));
      if (now - sim.hit > 900) this.finish(sim.score >= 8, sim.score, `${sim.score} SPRÜNGE`, now);
      return;
    }
    const s = `${sim.score}`;
    lcd.text(s, W - 1 - textWidth(s), 1);
    if (sim.score >= 8) lcd.sprite(HEART_SMALL, W - 6 - textWidth(s), 3);
  }
}

export const GAMES: GameInfo[] = [
  { id: 'richtung', name: 'Wohin?', lcd: 'WOHIN?', help: 'Wohin läuft es? A links, B rechts. 3 von 5 = Sieg.', create: () => new Direction() },
  { id: 'hochtief', name: 'Hoch oder tief', lcd: 'HOCH/TIEF', help: 'Höher oder tiefer? A tiefer, B höher. 3 von 5 = Sieg.', create: () => new HighLow() },
  { id: 'sterne', name: 'Sternenfang', lcd: 'STERNE', help: 'Fang 10 Sterne in 25 s. A/B halten zum Laufen.', create: () => new Stars() },
  { id: 'huepfen', name: 'Hüpfen', lcd: 'HÜPFEN', help: 'Spring mit A/B über die Steine. 8 Sprünge = Sieg.', create: () => new Jump() },
];

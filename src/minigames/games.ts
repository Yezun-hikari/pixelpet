/**
 * Minigames on the LCD. Controls: A = left / first choice, B = right / second choice (also tap the left / right half
 * of the screen). Every game starts with a title card (short help, any button starts), counts down 3-2-1 and ends on a
 * result screen; any button then leaves it.
 */
import { H, Lcd, W, textWidth } from '../art/lcd.ts';
import { drawBust, drawPet, drawPetAt, petSize, type Look } from '../art/scene.ts';
import { bigText, bigWidth } from '../art/screens.ts';
import { COIN, HEART_SMALL, SPARK, SPIKE, STAR, TWINKLE, type Sprite } from '../art/sprites.ts';
import { gameCoins, jumpCoins, roundCoins, starCoins } from '../game/rules.ts';
import { Course, JumpSim, runnerX, type JumpInput } from './jump.ts';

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

  /**
   * Ends play. `coins` goes through gameCoins (the same function playResult credits with), so the "+N" on the result
   * screen is exactly what the player gets.
   */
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

/** Sterne counts as won from this many stars. */
export const STARS_WIN = 10;
const STARS_LIVES = 3;

/** Difficulty by score: ramps linearly up to 30 stars, then stays (fast, but still dodgeable at 38 px/s). */
export function starsLevel(score: number): { speed: number; gap: number; bad: number } {
  const k = Math.min(1, score / 30);
  return { speed: 14 + 22 * k, gap: 1 - 0.45 * k, bad: 0.15 + 0.3 * k };
}

class Stars extends Base {
  protected readonly title = 'STERNE';
  protected readonly tips: [string, string] = ['FANG STERNE', 'MEIDE STACHELN'];
  private x = 32;
  private held: { a: boolean; b: boolean } = { a: false, b: false };
  private stars: { x: number; y: number; v: number; s: Sprite }[] = [];
  private pops: { x: number; y: number; at: number }[] = [];
  private score = 0;
  private lives = STARS_LIVES;
  private hurt = -1e9;
  private last = 0;
  private spawn = 0;
  private dir: -1 | 1 = 1;

  /** test access */
  get state(): { score: number; lives: number; objs: { x: number; y: number; v: number; bad: boolean }[] } {
    return { score: this.score, lives: this.lives, objs: this.stars.map((s) => ({ x: s.x, y: s.y, v: s.v, bad: s.s === SPIKE })) };
  }

  protected begin(now: number): void {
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
    const lv = starsLevel(this.score);
    const move = this.lives > 0 ? (this.held.b ? 1 : 0) - (this.held.a ? 1 : 0) : 0;
    if (move) this.dir = move as -1 | 1;
    this.x = Math.max(w / 2, Math.min(W - w / 2, this.x + move * 38 * dt));
    if (now > this.spawn && this.lives > 0) {
      this.spawn = now + (600 + Math.random() * 550) * lv.gap;
      const x = 2 + Math.floor(Math.random() * (W - 8));
      // no bad object next to another one still in the upper half
      const bad = Math.random() < lv.bad && !this.stars.some((o) => o.s === SPIKE && o.y < GROUND / 2 && Math.abs(o.x - x) < 8);
      const s = bad ? SPIKE : Math.random() < 0.7 ? STAR : TWINKLE;
      this.stars.push({ x, y: 3, v: lv.speed + Math.random() * 8, s });
    }
    for (const s of this.stars) s.y += s.v * dt;
    const top = GROUND - h + 1;
    const left = this.x - w / 2;
    this.stars = this.stars.filter((s) => {
      const sw = s.s[0].length;
      if (this.lives > 0 && s.y + s.s.length >= top && s.y < top + 6 && s.x + sw > left + 1 && s.x < left + w - 1) {
        if (s.s === SPIKE) {
          this.lives--;
          this.hurt = now;
        } else {
          this.score++;
          this.pops.push({ x: s.x, y: s.y, at: now });
        }
        return false;
      }
      return s.y < GROUND;
    });
    for (const s of this.stars) lcd.sprite(s.s, s.x, Math.round(s.y));
    this.pops = this.pops.filter((p) => now - p.at < 400);
    for (const p of this.pops) {
      lcd.sprite(SPARK, p.x, p.y - 2);
      lcd.text('+1', p.x + 4, p.y - 6 - Math.round((now - p.at) / 80), 1, 'small');
    }
    for (let x = 0; x < W; x += 2) lcd.px(x, GROUND + 1, 2);
    const walking = move !== 0;
    const ouch = now - this.hurt < 600;
    if (!ouch || Math.floor(now / 100) % 2) {
      drawPetAt(lcd, look, this.x, GROUND - (walking && Math.floor(now / 150) % 2 ? 1 : 0), ouch ? 'sad' : walking ? (Math.floor(now / 150) % 2 ? 'idle1' : 'idle0') : 'happy', this.dir < 0);
    }
    if (ouch) lcd.sprite(['#.#', '.#.', '#.#'], Math.round(this.x) - 1, Math.max(0, GROUND - h - 4));
    lcd.sprite(STAR, 1, 2);
    lcd.text(`${this.score}`, 7, 2, 1, 'small');
    // hearts top right; a lost one is dimmed
    for (let i = 0; i < STARS_LIVES; i++) lcd.sprite(HEART_SMALL, W - 13 + i * 4, 2, i < this.lives ? undefined : { value: 2 });
    if (this.lives <= 0 && now - this.hurt > 600) this.finish(this.score >= STARS_WIN, starCoins(this.score), `${this.score} STERNE`, now);
  }
}

// ---------- 4: Hüpfen (endless: jump over stones, duck under birds; see jump.ts) ----------

/** Hüpfen counts as won from this many obstacles. */
export const JUMP_WIN = 10;
/** Every this many obstacles "SCHNELLER" flashes for a moment (the speed grows with every obstacle). */
const FASTER_EVERY = 10;

class Jump extends Base {
  protected readonly title = 'HÜPFEN';
  protected readonly tips: [string, string] = ['A: SPRINGEN', 'B: DUCKEN'];
  private sim: JumpSim | null = null;
  private startT = 0;
  /** The course of this round. */
  private readonly seed = Math.floor(Math.random() * 0x100000000);
  private dust: { x: number; at: number }[] = [];
  private lastLand: number | null = null;
  /** Keys pressed before the run exists (the first picture of play makes it). */
  private pending: { k: JumpInput; at: number }[] = [];
  private bHeld = false;
  private faster: { level: number; at: number } = { level: 0, at: -1e9 };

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
    if (!this.sim || this.sim.form !== look.form) this.sim = new JumpSim(look, new Course(this.seed, [look.form]), this.startT);
    return this.sim;
  }

  /** A: jump. B: duck while held (a key-up only counts after its key-down). */
  protected input(b: 'a' | 'b', down: boolean, now: number): void {
    let k: JumpInput | null = null;
    if (b === 'a') k = down ? 'jump' : null;
    else if (down !== this.bHeld) {
      this.bHeld = down;
      k = down ? 'duck' : 'rise';
    }
    if (!k) return;
    if (this.sim) this.sim.input(k, now);
    else this.pending.push({ k, at: now });
  }

  protected draw(lcd: Lcd, now: number, look: Look): void {
    const sim = this.ensure(look);
    for (const p of this.pending.splice(0)) sim.input(p.k, p.at);
    sim.advance(now);
    if (sim.landedAt !== null && sim.landedAt !== this.lastLand) {
      this.lastLand = sim.landedAt;
      this.dust.push({ x: sim.px, at: now });
    }
    // clouds (parallax)
    for (let i = 0; i < 2; i++) {
      const cx = Math.round(W - ((sim.dist * 0.3 + i * 40) % (W + 16)));
      lcd.sprite(['.###..', '#...##', '.####.'], cx, 8 + i * 7, { value: 2 });
    }
    this.ground(lcd, sim.dist);
    for (const s of sim.obs) lcd.sprite(sim.spriteOf(s.o), Math.round(sim.xOf(s.o)), sim.yOf(s.o));
    // the pet exactly where the rules see it (no cane while running)
    drawPet(lcd, look, sim.petX, sim.petY, sim.frame, false, false, false);
    this.dust = this.dust.filter((d) => now - d.at < 300);
    for (const d of this.dust) {
      const k = Math.round((now - d.at) / 60);
      lcd.px(d.x - sim.w / 2 - k, GROUND, 2);
      lcd.px(d.x + sim.w / 2 + k, GROUND, 2);
    }
    const s = `${sim.score}`;
    lcd.text(s, W - 1 - textWidth(s), 1);
    if (sim.score >= JUMP_WIN) lcd.sprite(HEART_SMALL, W - 6 - textWidth(s), 3);
    if (sim.hit !== null) {
      // the stumble: the picture stays at the moment of the touch
      lcd.sprite(['#.#', '.#.', '#.#'], Math.min(W - 4, sim.petX + sim.w + 1), Math.max(0, sim.top - 4));
      if (now - sim.hit > 900) this.finish(sim.score >= JUMP_WIN, jumpCoins(sim.score), `${sim.score} GESCHAFFT`, now);
      return;
    }
    // it gets faster: a short note every FASTER_EVERY obstacles
    const level = Math.floor(sim.score / FASTER_EVERY);
    if (level > this.faster.level) this.faster = { level, at: now };
    // on the right below the score: no pet (not even at the top of a jump with a hat) and no bird ever gets there
    if (now - this.faster.at < 1500 && Math.floor((now - this.faster.at) / 250) % 2 === 0) {
      const tw = textWidth('SCHNELLER', 'small');
      lcd.rect(W - tw - 2, 8, tw + 2, 7, 0, true);
      lcd.text('SCHNELLER', W - 1 - tw, 9, 1, 'small');
    }
  }
}

export const GAMES: GameInfo[] = [
  { id: 'richtung', name: 'Wohin?', lcd: 'WOHIN?', help: 'Wohin läuft es? A links, B rechts. 3 von 5 = Sieg.', create: () => new Direction() },
  { id: 'hochtief', name: 'Hoch oder tief', lcd: 'HOCH/TIEF', help: 'Höher oder tiefer? A tiefer, B höher. 3 von 5 = Sieg.', create: () => new HighLow() },
  { id: 'sterne', name: 'Sternenfang', lcd: 'STERNE', help: 'Fang Sterne, meide Stacheln. 3 Herzen. 10 = Sieg.', create: () => new Stars() },
  { id: 'huepfen', name: 'Hüpfen', lcd: 'HÜPFEN', help: 'A springen, B halten: ducken. 10 Hindernisse = Sieg.', create: () => new Jump() },
];

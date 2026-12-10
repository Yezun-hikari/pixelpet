/**
 * Minigames on the LCD. Controls: A = left / first choice, B = right / second choice (also tap the left / right half
 * of the screen). Every game starts with a title card (short help, any button starts), counts down 3-2-1 and ends on a
 * result screen; any button then leaves it.
 */
import { H, Lcd, W, textWidth } from '../art/lcd.ts';
import { drawPetAt, petSize, type Look } from '../art/scene.ts';
import { bigText, bigWidth } from '../art/screens.ts';
import { COIN, HEART_SMALL, SPARK, STAR, TWINKLE, type Sprite } from '../art/sprites.ts';

export interface Result {
  won: boolean;
  coins: number;
}

export interface MiniGame {
  press(b: 'a' | 'b', down: boolean, now: number): void;
  frame(lcd: Lcd, now: number, look: Look): void;
  /** Set once the player left the result screen. */
  result: Result | null;
}

export interface GameInfo {
  id: string;
  name: string;
  lcd: string;
  help: string;
  create: (now: number) => MiniGame;
}

const GROUND = 44;
const COUNT_MS = 2000;

function arrow(lcd: Lcd, x: number, y: number, dir: -1 | 1, v = 1): void {
  const s = ['..#', '.##', '###', '.##', '..#'];
  lcd.sprite(s, x, y, { flip: dir > 0, value: v });
}

/** Title → countdown → play → result. Subclasses implement the play phase. */
abstract class Base implements MiniGame {
  result: Result | null = null;
  protected phase: 'title' | 'count' | 'play' | 'over' = 'title';
  protected startAt = 0;
  private over: { won: boolean; coins: number; line: string; at: number } | null = null;
  private confetti: { x: number; y: number; v: number }[] = [];

  protected abstract readonly title: string;
  /** two short lines of help for the title card (small font, ≤ 15 characters each) */
  protected abstract readonly tips: [string, string];

  protected finish(won: boolean, coins: number, line: string, now: number): void {
    this.over = { won, coins, line, at: now };
    this.phase = 'over';
    this.confetti = won ? Array.from({ length: 14 }, (_, i) => ({ x: (i * 37) % W, y: -((i * 13) % 30), v: 10 + ((i * 7) % 9) })) : [];
  }

  press(b: 'a' | 'b', down: boolean, now: number): void {
    if (this.phase === 'title') {
      if (down) {
        this.phase = 'count';
        this.startAt = now;
      }
      return;
    }
    if (this.phase === 'count') return;
    if (this.phase === 'over') {
      if (down && this.over && now - this.over.at > 700) this.result = { won: this.over.won, coins: this.over.coins };
      return;
    }
    this.input(b, down, now);
  }

  frame(lcd: Lcd, now: number, look: Look): void {
    lcd.clear();
    if (this.phase === 'title') return this.drawTitle(lcd, now, look);
    if (this.phase === 'count') {
      const t = now - this.startAt;
      if (t >= COUNT_MS) {
        this.phase = 'play';
        this.begin(now);
      } else {
        this.preview(lcd, now, look);
        const n = 3 - Math.floor(t / 500);
        lcd.round(18, 10, 28, 24, 0, true);
        lcd.round(18, 10, 28, 24, 1, false);
        if (n > 0) bigText(lcd, `${n}`, 32 - (bigWidth(`${n}`) >> 1), 15);
        else lcd.textCenter('LOS!', 18);
        // ring of dots shrinking with the second
        const k = (t % 500) / 500;
        for (let i = 0; i < 12; i++) if (i / 12 >= k) lcd.px(32 + Math.round(Math.sin((i / 12) * 6.283) * 17), 22 - Math.round(Math.cos((i / 12) * 6.283) * 14), 2);
        return;
      }
    }
    if (this.phase === 'over' && this.over) return this.drawOver(lcd, now, look);
    this.draw(lcd, now, look);
  }

  private drawTitle(lcd: Lcd, now: number, look: Look): void {
    lcd.textCenter(this.title, 2);
    for (let x = 4; x < W - 4; x += 2) lcd.px(x, 11, 2);
    lcd.sprite(TWINKLE, 0, 4 + (Math.floor(now / 400) % 2), { value: 2 });
    lcd.sprite(TWINKLE, W - 3, 4 + (Math.floor(now / 400 + 1) % 2), { value: 2 });
    lcd.textCenter(this.tips[0], 15, 1, 'small');
    lcd.textCenter(this.tips[1], 22, 1, 'small');
    const { h } = petSize(look.form);
    const small = h > 18;
    if (!small) drawPetAt(lcd, look, 32, 45, Math.floor(now / 500) % 2 ? 'idle1' : 'idle0', false);
    if (Math.floor(now / 500) % 2) {
      lcd.text('A/B', 2, 41, 1, 'small');
      lcd.text('START', W - 2 - textWidth('START', 'small'), 41, 1, 'small');
    }
    if (small) {
      // big pets: a little marching row of stars instead
      for (let i = 0; i < 3; i++) lcd.sprite(TWINKLE, 24 + i * 7, 31 + ((Math.floor(now / 250) + i) % 2));
    }
  }

  private drawOver(lcd: Lcd, now: number, look: Look): void {
    const o = this.over!;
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
      lcd.text('WEITER', W - 1 - textWidth('WEITER', 'small'), 41, 2, 'small');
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
  protected readonly tips: [string, string] = ['WOHIN LÄUFT ES?', 'A LINKS B RECHTS'];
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
          this.finish(score >= 3, score * 2, `${score} VON 5 RICHTIG`, now);
        }
      }
    } else {
      drawPetAt(lcd, look, 32, GROUND, Math.floor(now / 400) % 2 ? 'idle1' : 'blink', false);
      const blink = Math.floor(now / 300) % 2;
      arrow(lcd, 3 - blink, 22, -1);
      arrow(lcd, W - 6 + blink, 22, 1);
      lcd.text('A', 3, 30, 2, 'small');
      lcd.text('B', W - 6, 30, 2, 'small');
      lcd.textCenter('?', 9);
    }
  }
}

// ---------- 2: higher or lower ----------

function card(lcd: Lcd, x: number, y: number, n: number | null, widthK = 1): void {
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
  protected readonly tips: [string, string] = ['NÄCHSTE KARTE?', 'A TIEFER B HÖHER'];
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
          this.finish(score >= 3, score * 2, `${score} VON 5 RICHTIG`, now);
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
  protected readonly title = 'STERNENFANG';
  protected readonly tips: [string, string] = ['FANG 10 STERNE!', 'A/B: LAUFEN'];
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
    if (now >= this.end) this.finish(this.score >= 10, this.score, `${this.score} STERNE`, now);
  }
}

// ---------- 4: jump over the stones ----------

const ROCKS: Sprite[] = [
  ['.##.', '#++#', '####'],
  ['..#..', '.#+#.', '#+++#', '#####'],
  ['.#.#.', '.###.', '#.#.#', '.###.', '..#..', '..#..'],
];

class Jump extends Base {
  protected readonly title = 'HÜPFEN';
  protected readonly tips: [string, string] = ['SPRING ÜBER', 'DIE STEINE: A/B'];
  private y = 0; // height above ground
  private v = 0;
  private rocks: { x: number; s: Sprite; passed: boolean }[] = [];
  private dust: { x: number; at: number }[] = [];
  private score = 0;
  private last = 0;
  private next = 0;
  private dist = 0;
  private speed = 24;
  private hit: number | null = null;

  protected begin(now: number): void {
    this.last = now;
    this.next = now + 900;
  }

  protected preview(lcd: Lcd, now: number, look: Look): void {
    this.ground(lcd);
    drawPetAt(lcd, look, 12, GROUND, 'idle0', false);
    void now;
  }

  private ground(lcd: Lcd): void {
    for (let x = 0; x < W; x++) lcd.px(x, GROUND + 1, 1);
    for (let x = 0; x < W; x++) if ((x + Math.floor(this.dist)) % 7 === 0) lcd.px(x, GROUND + 3, 2);
  }

  protected input(_b: 'a' | 'b', down: boolean): void {
    if (down && this.y === 0 && this.hit === null) this.v = 52;
  }

  protected draw(lcd: Lcd, now: number, look: Look): void {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.hit !== null) {
      // a short stumble before the result
      this.ground(lcd);
      for (const r of this.rocks) lcd.sprite(r.s, Math.round(r.x), GROUND - r.s.length + 1);
      drawPetAt(lcd, look, 12, GROUND - Math.round(this.y), 'sad', false);
      lcd.sprite(['#.#', '.#.', '#.#'], 18, GROUND - petSize(look.form).h - 4);
      if (now - this.hit > 900) this.finish(this.score >= 8, this.score, `${this.score} SPRÜNGE`, now);
      return;
    }
    // physics
    const wasUp = this.y > 0;
    this.v -= 170 * dt;
    this.y = Math.max(0, this.y + this.v * dt);
    if (this.y === 0 && this.v < 0) {
      this.v = 0;
      if (wasUp) this.dust.push({ x: 12, at: now });
    }
    this.speed = 24 + this.score * 1.3;
    this.dist += this.speed * dt;
    if (now > this.next) {
      this.next = now + 950 + Math.random() * 1100 - Math.min(450, this.score * 25);
      this.rocks.push({ x: W, s: ROCKS[Math.floor(Math.random() * ROCKS.length)], passed: false });
    }
    for (const r of this.rocks) r.x -= this.speed * dt;
    this.rocks = this.rocks.filter((r) => r.x > -6);

    // clouds (parallax)
    for (let i = 0; i < 2; i++) {
      const cx = Math.round(W - ((this.dist * 0.3 + i * 40) % (W + 16)));
      lcd.sprite(['.###..', '#...##', '.####.'], cx, 6 + i * 7, { value: 2 });
    }
    this.ground(lcd);
    const { w, h } = petSize(look.form);
    const px = 12;
    const top = GROUND - h + 1 - Math.round(this.y);
    drawPetAt(lcd, look, px, GROUND - Math.round(this.y), this.y > 0 ? 'happy' : Math.floor(now / 140) % 2 ? 'idle1' : 'idle0', false);
    this.dust = this.dust.filter((d) => now - d.at < 300);
    for (const d of this.dust) {
      const k = Math.round((now - d.at) / 60);
      lcd.px(d.x - w / 2 - k, GROUND, 2);
      lcd.px(d.x + w / 2 + k, GROUND, 2);
    }
    const feet = top + h - 1;
    for (const r of this.rocks) {
      const rx = Math.round(r.x);
      const rw = r.s[0].length;
      lcd.sprite(r.s, rx, GROUND - r.s.length + 1);
      if (rx < px + w / 2 - 2 && rx + rw > px - w / 2 + 2 && feet >= GROUND - r.s.length + 1) {
        this.hit = now;
        return;
      }
      if (!r.passed && rx + rw < px - w / 2) {
        r.passed = true;
        this.score++;
        if (this.score >= 25) this.finish(true, this.score, 'SUPER! 25 SPRÜNGE', now);
      }
    }
    const s = `${this.score}`;
    lcd.text(s, W - 1 - textWidth(s), 1);
    if (this.score >= 8) lcd.sprite(HEART_SMALL, W - 6 - textWidth(s), 3);
  }
}

export const GAMES: GameInfo[] = [
  { id: 'richtung', name: 'Wohin?', lcd: 'WOHIN?', help: 'Rate, in welche Richtung dein Haustier gleich läuft. A = links, B = rechts. 3 von 5 gewinnen.', create: () => new Direction() },
  { id: 'hochtief', name: 'Hoch oder tief', lcd: 'HOCH/TIEF', help: 'Ist die nächste Karte höher oder tiefer? A = tiefer, B = höher. 3 von 5 gewinnen.', create: () => new HighLow() },
  { id: 'sterne', name: 'Sternenfang', lcd: 'STERNE', help: 'Fange in 25 Sekunden mindestens 10 Sterne. A/B gedrückt halten zum Laufen.', create: () => new Stars() },
  { id: 'huepfen', name: 'Hüpfen', lcd: 'HÜPFEN', help: 'Spring mit A oder B über die Steine. Ab 8 Sprüngen gewonnen.', create: () => new Jump() },
];

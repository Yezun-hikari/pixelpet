/**
 * Minigames on the LCD. Controls: A = left / first choice, B = right / second choice (also tap the left / right half
 * of the screen). Each game ends on a result screen; any button then leaves it.
 */
import { H, Lcd, W } from '../art/lcd.ts';
import { drawPet, type Look } from '../art/scene.ts';
import { glyph, STAR } from '../art/sprites.ts';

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

/** Big digits (3×5 font at twice the size). */
function bigText(lcd: Lcd, s: string, x: number, y: number): void {
  let cx = x;
  for (const ch of s) {
    const g = glyph(ch);
    g.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) if (row[c] === '#') lcd.rect(cx + c * 2, y + r * 2, 2, 2, 1, true);
    });
    cx += 8;
  }
}

/** Shared end screen: result until a button is pressed (after a short pause, so a held button does not skip it). */
abstract class Base implements MiniGame {
  result: Result | null = null;
  protected over: { won: boolean; coins: number; line: string; at: number } | null = null;

  protected finish(won: boolean, coins: number, line: string, now: number): void {
    this.over = { won, coins, line, at: now };
  }

  press(b: 'a' | 'b', down: boolean, now: number): void {
    if (this.over) {
      if (down && now - this.over.at > 700) this.result = { won: this.over.won, coins: this.over.coins };
      return;
    }
    this.input(b, down, now);
  }

  frame(lcd: Lcd, now: number, look: Look): void {
    lcd.clear();
    if (this.over) {
      lcd.textCenter(this.over.won ? 'GEWONNEN!' : 'VERLOREN', 3);
      lcd.textCenter(this.over.line, 12);
      lcd.textCenter(`+${this.over.coins} MUENZEN`, 21);
      if (Math.floor(now / 500) % 2) lcd.textCenter('WEITER', 27, 2);
      return;
    }
    this.draw(lcd, now, look);
  }

  protected abstract input(b: 'a' | 'b', down: boolean, now: number): void;
  protected abstract draw(lcd: Lcd, now: number, look: Look): void;
}

// ---------- 1: which way will it look? ----------

class Direction extends Base {
  private round = 0;
  private score = 0;
  private reveal: { guess: number; dir: number; at: number } | null = null;

  protected input(b: 'a' | 'b', down: boolean, now: number): void {
    if (!down || this.reveal) return;
    this.reveal = { guess: b === 'a' ? -1 : 1, dir: Math.random() < 0.5 ? -1 : 1, at: now };
  }

  protected draw(lcd: Lcd, now: number, look: Look): void {
    lcd.text(`${this.round + 1}/5`, 1, 1);
    lcd.text(`${this.score}`, 43, 1);
    if (this.reveal) {
      const ok = this.reveal.guess === this.reveal.dir;
      drawPet(lcd, look, 16, 10, 0, this.reveal.dir < 0);
      lcd.textCenter(ok ? 'JA!' : 'NEIN', 27);
      if (now - this.reveal.at > 1000) {
        if (ok) this.score++;
        this.round++;
        this.reveal = null;
        if (this.round === 5) this.finish(this.score >= 3, this.score * 2, `${this.score} VON 5`, now);
      }
    } else {
      drawPet(lcd, look, 16, 10, Math.floor(now / 400), false);
      lcd.text('<', 2, 16);
      lcd.text('>', 43, 16);
      lcd.textCenter('WOHIN?', 27);
    }
  }
}

// ---------- 2: higher or lower ----------

class HighLow extends Base {
  private round = 0;
  private score = 0;
  private n = 1 + Math.floor(Math.random() * 9);
  private reveal: { next: number; ok: boolean; at: number } | null = null;

  protected input(b: 'a' | 'b', down: boolean, now: number): void {
    if (!down || this.reveal) return;
    let next = this.n;
    while (next === this.n) next = 1 + Math.floor(Math.random() * 9);
    const higher = next > this.n;
    this.reveal = { next, ok: (b === 'b') === higher, at: now };
  }

  protected draw(lcd: Lcd, now: number): void {
    lcd.text(`${this.round + 1}/5`, 1, 1);
    lcd.text(`${this.score}`, 43, 1);
    if (this.reveal) {
      bigText(lcd, `${this.n}`, 10, 10);
      lcd.text('>', 21, 13);
      bigText(lcd, `${this.reveal.next}`, 30, 10);
      lcd.textCenter(this.reveal.ok ? 'RICHTIG' : 'FALSCH', 25);
      if (now - this.reveal.at > 1100) {
        if (this.reveal.ok) this.score++;
        this.n = this.reveal.next;
        this.round++;
        this.reveal = null;
        if (this.round === 5) this.finish(this.score >= 3, this.score * 2, `${this.score} VON 5`, now);
      }
    } else {
      bigText(lcd, `${this.n}`, 21, 9);
      lcd.text('<TIEF', 1, 25);
      lcd.text('HOCH>', 27, 25);
    }
  }
}

// ---------- 3: catch the falling stars ----------

class Stars extends Base {
  private x = 16;
  private held: { a: boolean; b: boolean } = { a: false, b: false };
  private stars: { x: number; y: number; v: number }[] = [];
  private score = 0;
  private last = 0;
  private spawn = 0;
  private readonly end: number;

  constructor(now: number) {
    super();
    this.end = now + 25_000;
    this.last = now;
  }

  protected input(b: 'a' | 'b', down: boolean): void {
    this.held[b] = down;
  }

  protected draw(lcd: Lcd, now: number, look: Look): void {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.held.a) this.x -= 34 * dt;
    if (this.held.b) this.x += 34 * dt;
    this.x = Math.max(-2, Math.min(W - 14, this.x));
    if (now > this.spawn) {
      this.spawn = now + 650 + Math.random() * 600;
      this.stars.push({ x: 1 + Math.floor(Math.random() * (W - 6)), y: -5, v: 9 + Math.random() * 9 });
    }
    for (const s of this.stars) s.y += s.v * dt;
    // the pet's head catches: top part of its sprite
    const px = Math.round(this.x);
    this.stars = this.stars.filter((s) => {
      if (s.y > 14 && s.y < 22 && s.x + 4 >= px + 3 && s.x <= px + 12) {
        this.score++;
        return false;
      }
      return s.y < H;
    });
    for (const s of this.stars) lcd.sprite(STAR, s.x, Math.round(s.y));
    drawPet(lcd, look, px, 16, Math.floor(now / 300), this.held.a && !this.held.b);
    lcd.text(`${this.score}`, 1, 1);
    const left = Math.max(0, Math.ceil((this.end - now) / 1000));
    lcd.text(`${left}`, left >= 10 ? 40 : 44, 1);
    if (now >= this.end) this.finish(this.score >= 10, this.score, `${this.score} STERNE`, now);
  }
}

// ---------- 4: jump over the stones ----------

class Jump extends Base {
  private y = 0; // height above ground
  private v = 0;
  private rocks: { x: number; h: number; passed: boolean }[] = [];
  private score = 0;
  private last: number;
  private next: number;
  private speed = 22;

  constructor(now: number) {
    super();
    this.last = now;
    this.next = now + 1200;
  }

  protected input(_b: 'a' | 'b', down: boolean): void {
    if (down && this.y === 0) this.v = 46;
  }

  protected draw(lcd: Lcd, now: number, look: Look): void {
    const dt = Math.min(0.06, (now - this.last) / 1000);
    this.last = now;
    // physics
    this.v -= 140 * dt;
    this.y = Math.max(0, this.y + this.v * dt);
    if (this.y === 0 && this.v < 0) this.v = 0;
    this.speed = 22 + this.score * 1.2;
    if (now > this.next) {
      this.next = now + 900 + Math.random() * 1100 - Math.min(400, this.score * 25);
      this.rocks.push({ x: W, h: 3 + Math.floor(Math.random() * 4), passed: false });
    }
    for (const r of this.rocks) r.x -= this.speed * dt;
    this.rocks = this.rocks.filter((r) => r.x > -4);

    for (let x = 0; x < W; x++) lcd.px(x, 30);
    const top = Math.round(14 - this.y);
    drawPet(lcd, look, -2, top, this.y > 0 ? 0 : Math.floor(now / 200), false);
    for (const r of this.rocks) {
      lcd.rect(Math.round(r.x), 30 - r.h, 3, r.h, 1, true);
      // collision with the pet's feet (sprite columns ~3..12 → screen 1..10, bottom at top+15)
      const feet = top + 14;
      if (r.x < 10 && r.x + 3 > 2 && feet >= 30 - r.h) {
        this.finish(this.score >= 8, this.score, `${this.score} SPRUENGE`, now);
        return;
      }
      if (!r.passed && r.x + 3 < 2) {
        r.passed = true;
        this.score++;
        if (this.score >= 25) this.finish(true, this.score, 'SUPER!', now);
      }
    }
    lcd.text(`${this.score}`, W - 4 * `${this.score}`.length, 1);
  }
}

export const GAMES: GameInfo[] = [
  { id: 'richtung', name: 'Wohin?', lcd: 'WOHIN?', help: 'Rate, in welche Richtung dein Haustier gleich schaut. A = links, B = rechts. 3 von 5 gewinnen.', create: () => new Direction() },
  { id: 'hochtief', name: 'Hoch oder tief', lcd: 'HOCH/TIEF', help: 'Ist die nächste Zahl höher oder tiefer? A = tiefer, B = höher. 3 von 5 gewinnen.', create: () => new HighLow() },
  { id: 'sterne', name: 'Sternenfang', lcd: 'STERNE', help: 'Fange in 25 Sekunden mindestens 10 Sterne. A/B gedrückt halten zum Laufen.', create: (now) => new Stars(now) },
  { id: 'huepfen', name: 'Hüpfen', lcd: 'HUEPFEN', help: 'Spring mit A oder B über die Steine. Ab 8 Sprüngen gewonnen.', create: (now) => new Jump(now) },
];

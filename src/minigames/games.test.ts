import { describe, expect, it } from 'vitest';
import { FORM_IDS } from '../game/rules.ts';
import type { FormId } from '../game/types.ts';
import { textWidth } from '../art/lcd.ts';
import type { Lcd } from '../art/lcd.ts';
import { GAMES, RESUME_MS, TEXT_MAX } from './games.ts';

/** A drawing stand-in: the games only need the LCD calls to exist. */
const lcd = new Proxy({}, { get: () => () => 0 }) as unknown as Lcd;

interface JumpState {
  phase: string;
  rocks: { x: number }[];
  speed: number;
  score: number;
  hit: number | null;
}

/** One run of "Hüpfen" with a fixed stone type: jump when the stone's left edge reaches x = `at`. */
function clears(form: FormId, rock: number, score: number, at: number): boolean {
  const orig = Math.random;
  Math.random = () => ((rock + 0.1) / 3) * 0.999;
  try {
    const g = GAMES[3].create(0);
    const s = g as unknown as JumpState;
    const look = { form, hat: null, bg: null, senior: false };
    let now = 0;
    g.press('a', true, now);
    g.press('a', false, now);
    let jumped = false;
    for (let i = 0; i < 60 * 10; i++) {
      now += 1000 / 60;
      if (s.phase === 'play' && s.score < score) s.score = score;
      g.frame(lcd, now, look);
      const r = s.rocks[0];
      if (s.phase === 'play' && r && !jumped && r.x <= at) {
        g.press('b', true, now);
        g.press('b', false, now);
        jumped = true;
      }
      if (s.score > score) return true;
      if (s.hit !== null || g.over) return false;
    }
    return false;
  } finally {
    Math.random = orig;
  }
}

describe('minigames', () => {
  it('Hüpfen: every form can clear every stone at every speed', () => {
    for (const f of FORM_IDS) {
      if (f === 'egg') continue;
      for (const rock of [0, 1, 2])
        for (const score of [0, 10, 24]) {
          let ok = false;
          for (let at = 40; at >= 0 && !ok; at--) ok = clears(f, rock, score, at);
          expect(ok, `${f} stone ${rock} at score ${score}`).toBe(true);
        }
    }
  }, 60_000);

  it('titles and help lines keep a margin on the LCD', () => {
    for (const info of GAMES) {
      const g = info.create(0) as unknown as { title: string; tips: [string, string] };
      expect(textWidth(g.title), info.id).toBeLessThanOrEqual(TEXT_MAX);
      for (const t of g.tips) expect(textWidth(t, 'small'), `${info.id}: ${t}`).toBeLessThanOrEqual(TEXT_MAX);
    }
  });

  it('reports the result screen through `over`', () => {
    const g = GAMES[0].create(0);
    expect(g.over).toBe(false);
    (g as unknown as { finish: (w: boolean, c: number, l: string, n: number) => void }).finish(true, 4, '4 VON 5', 0);
    expect(g.over).toBe(true);
    expect(g.result).toBeNull();
    g.press('a', true, 1000);
    expect(g.result).toEqual({ won: true, coins: 4 });
  });

  it('pause stops the clock and resume continues after the 3-2-1', () => {
    const look = { form: 'pip' as FormId, hat: null, bg: null, senior: false };
    const g = GAMES[2].create(0); // Sternenfang: 25 s against the clock
    const s = g as unknown as { phase: string; end: number };
    let now = 0;
    g.press('a', true, now);
    g.press('a', false, now);
    for (; s.phase !== 'play'; now += 50) g.frame(lcd, now, look);
    const playAt = now;
    g.pause(now);
    expect(g.paused).toBe(true);
    // a long time out of sight: the game does not run out, input is ignored
    for (let i = 0; i < 100; i++, now += 1000) g.frame(lcd, now, look);
    g.press('b', true, now);
    expect(g.over).toBe(false);
    g.resume(now);
    expect(g.paused).toBe(true); // the 3-2-1 first
    now += RESUME_MS - 10;
    g.frame(lcd, now, look);
    expect(g.paused).toBe(true);
    now += 20;
    g.frame(lcd, now, look);
    expect(g.paused).toBe(false);
    // the remaining play time is the full 25 s minus what was played before the pause
    for (; !g.over && now < playAt + 200_000; now += 50) g.frame(lcd, now, look);
    expect(g.over).toBe(true);
    const played = now - playAt - 100_000 - RESUME_MS;
    expect(played).toBeGreaterThanOrEqual(25_000 - 100);
    expect(played).toBeLessThanOrEqual(25_000 + 200);
    expect(s.end).toBeGreaterThan(0);
  });

  it('pausing before play needs no countdown', () => {
    const g = GAMES[0].create(0);
    g.pause(10);
    g.resume(5000);
    expect(g.paused).toBe(false);
  });
});

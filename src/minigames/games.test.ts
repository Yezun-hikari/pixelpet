import { afterEach, describe, expect, it, vi } from 'vitest';
import { textWidth } from '../art/lcd.ts';
import type { Lcd } from '../art/lcd.ts';
import { GAMES, STARS_WIN, starsLevel, TEXT_MAX } from './games.ts';

/** A drawing stand-in: the games only need the LCD calls to exist. */
const lcd = new Proxy({}, { get: () => () => 0 }) as unknown as Lcd;

// the rules of Hüpfen are tested in jump.test.ts

describe('minigames', () => {
  it('titles and help lines keep a margin on the LCD', () => {
    for (const info of GAMES) {
      const g = info.create(0) as unknown as { title: string; tips: [string, string] };
      expect(textWidth(g.title), info.id).toBeLessThanOrEqual(TEXT_MAX);
      for (const t of g.tips) expect(textWidth(t, 'small'), `${info.id}: ${t}`).toBeLessThanOrEqual(TEXT_MAX);
    }
    // the result lines (widest values) and the start / continue hints
    for (const t of ['5 VON 5', '99 STERNE', '999 GESCHAFFT', 'SCHNELLER', 'WEITER', 'A/B', 'LOS']) expect(textWidth(t, 'small'), t).toBeLessThanOrEqual(TEXT_MAX);
  });

  it('rules for the message line stay short (two lines plus "· C: Ende" fit at 360 px and in landscape at 640×360)', () => {
    // 53 characters were measured in the browser to fit the narrowest message line (640×360: 205 px)
    for (const info of GAMES) expect(info.help.length, info.help).toBeLessThanOrEqual(53);
  });

  it('Hüpfen runs through the game API at 30 fps and ends', () => {
    const g = GAMES[3].create(0);
    const look = { form: 'stella' as const, hat: 'krone', bg: null, senior: true };
    g.press('a', true, 0);
    let t = 0;
    for (; t < 120_000 && !g.over; t += 1000 / 30) g.frame(lcd, t, look);
    expect(g.over).toBe(true);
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

  describe('Sterne (endless)', () => {
    afterEach(() => vi.restoreAllMocks());
    const look = { form: 'stella' as const, hat: 'krone', bg: null, senior: true };
    type St = { state: { score: number; lives: number; objs: { x: number; y: number; v: number; bad: boolean }[] } };
    /** Run from the title card; `rnd` fixes Math.random (0: every object bad and at the left edge, 0.99: never bad, right edge). */
    const run = (rnd: number, ms: number, hold?: 'a') => {
      vi.spyOn(Math, 'random').mockReturnValue(rnd);
      const g = GAMES[2].create(0);
      g.press('a', true, 0);
      let t = 0;
      for (; t < 3000; t += 1000 / 30) g.frame(lcd, t, look);
      if (hold) g.press(hold, true, t);
      for (; t < ms && !g.over; t += 1000 / 30) g.frame(lcd, t, look);
      return g;
    };

    it('has no timer: 40 s without a bad catch does not end it', () => {
      const g = run(0.99, 40_000);
      expect(g.over).toBe(false);
      expect((g as unknown as St).state.lives).toBe(3);
    });

    it('three bad catches end it; below STARS_WIN stars that is lost', () => {
      const g = run(0, 60_000, 'a');
      expect(g.over).toBe(true);
      expect((g as unknown as St).state.lives).toBe(0);
      expect((g as unknown as St).state.score).toBeLessThan(STARS_WIN);
      g.press('a', true, 70_000);
      expect(g.result?.won).toBe(false);
    });

    it('never puts two bad objects side by side in the upper half', () => {
      const g = run(0, 20_000) as unknown as St;
      for (const a of g.state.objs) for (const b of g.state.objs) if (a !== b && a.bad && b.bad && a.y < 22 && b.y < 22) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(8);
    });

    it('difficulty grows with the score and is capped', () => {
      const lo = starsLevel(0), hi = starsLevel(30), top = starsLevel(1000);
      expect(lo.bad).toBeCloseTo(0.15);
      expect(hi.speed).toBeGreaterThan(lo.speed);
      expect(hi.gap).toBeLessThan(lo.gap);
      expect(top).toEqual(hi);
      expect(top.bad).toBeLessThanOrEqual(0.45);
      expect(top.speed + 8).toBeLessThanOrEqual(44);
    });
  });
});

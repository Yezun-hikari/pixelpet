import { describe, expect, it } from 'vitest';
import { textWidth } from '../art/lcd.ts';
import type { Lcd } from '../art/lcd.ts';
import { GAMES, TEXT_MAX } from './games.ts';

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
});

/** The coins on a minigame's result screen are exactly the coins credited – for every game, also above the cap. */
import { describe, expect, it } from 'vitest';
import type { Lcd } from '../art/lcd.ts';
import * as A from '../game/actions.ts';
import { GAME_MAX_COINS, gameCoins, jumpCoins, roundCoins, starCoins } from '../game/rules.ts';
import { newGame } from '../game/sim.ts';
import { GAMES, type MiniGame } from './games.ts';

const look = { form: 'stella' as const, hat: null, bg: null, senior: false };

/** An LCD stand-in that records the texts drawn. */
function recorder(): { lcd: Lcd; texts: string[] } {
  const texts: string[] = [];
  const lcd = new Proxy({}, { get: (_, k) => (k === 'text' ? (s: string) => (texts.push(s), 0) : () => 0) }) as unknown as Lcd;
  return { lcd, texts };
}

/** The "+N" shown on the result screen. */
function shown(g: MiniGame, now: number): number {
  const { lcd, texts } = recorder();
  g.frame(lcd, now, look);
  const plus = texts.filter((t) => /^\+\d+$/.test(t));
  expect(plus).toHaveLength(1);
  return Number(plus[0].slice(1));
}

/** Leaves the result screen and credits the result like the app does; returns the coins credited by the game. */
function credit(g: MiniGame, now: number, games = 0): number {
  g.press('a', true, now + 1000);
  const r = g.result!;
  expect(r).not.toBeNull();
  const save = newGame(Date.now());
  for (let i = 0; i < games; i++) A.playResult(save, true, 1); // earlier games of the same day
  const ev = A.playResult(save, r.won, r.coins);
  return ev.reduce((s, e) => s + (e.kind === 'coins' && e.why.startsWith('Spiel') ? e.amount : 0), 0);
}

describe('minigame coins: shown = credited', () => {
  it('every game, for raw amounts below, at and above the cap, also after many games a day', () => {
    for (const info of GAMES) {
      for (const raw of [0, 1, 4, 10, 25, GAME_MAX_COINS - 1, GAME_MAX_COINS, GAME_MAX_COINS + 1, 47, 1000, 7.6, -3]) {
        for (const before of [0, 8, 25]) {
          const g = info.create(0);
          (g as unknown as { finish: (w: boolean, c: number, l: string, n: number) => void }).finish(true, raw, 'X', 0);
          const s = shown(g, 100);
          expect(s, `${info.id} ${raw}`).toBe(gameCoins(raw));
          expect(s).toBeLessThanOrEqual(GAME_MAX_COINS);
          expect(credit(g, 100, before), `${info.id} ${raw} after ${before} games`).toBe(s);
        }
      }
    }
  });

  it('every game played through to its result screen pays what it shows', () => {
    for (const info of GAMES) {
      const g = info.create(0);
      const { lcd } = recorder();
      g.press('a', true, 0);
      g.press('a', false, 10);
      let t = 0;
      // buttons now and then (the guessing games need them); a running game ends on its own
      for (; t < 600_000 && !g.over; t += 1000 / 30) {
        if (Math.floor(t / 1500) !== Math.floor((t + 1000 / 30) / 1500)) {
          g.press('a', true, t);
          g.press('a', false, t + 1);
        }
        g.frame(lcd, t, look);
      }
      expect(g.over, info.id).toBe(true);
      const s = shown(g, t);
      expect(credit(g, t, 12), info.id).toBe(s);
    }
  });

  it('the coin formulas stay within the cap', () => {
    expect(roundCoins(5)).toBe(10);
    expect(roundCoins(0)).toBe(0);
    expect(starCoins(17)).toBe(17);
    expect(starCoins(99)).toBe(GAME_MAX_COINS);
    expect(jumpCoins(12)).toBe(12);
    expect(jumpCoins(500)).toBe(GAME_MAX_COINS);
  });
});

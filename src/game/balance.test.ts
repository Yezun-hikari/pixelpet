/** Balancing regression: whole lives with typical daily routines (based on the playtest simulation). */
import { describe, expect, it } from 'vitest';
import * as A from './actions.ts';
import { nextNeed } from './info.ts';
import { BASE_WEIGHT, DAY, GAME_MAX_COINS, gameCoins, GAMES_COUNTED, MIN, OVERWEIGHT, WHIM_MAX } from './rules.ts';
import { advance, newGame, stepMinute } from './sim.ts';
import type { FormId, Game, GameEvent } from './types.ts';

const START = new Date(2026, 11, 7, 9, 0).getTime(); // a Monday, 9:00 local
type Policy = (dow: number, h: number, m: number) => boolean;

function session(g: Game): void {
  const p = g.pet;
  if (p.stage === 'gone' || p.stage === 'egg') return;
  if (p.asleep) {
    if (p.lightsOn) A.toggleLight(g);
    return;
  }
  if (!p.lightsOn) A.toggleLight(g);
  if (p.whim) A.scold(g);
  A.clean(g);
  while (p.sick) A.medicine(g);
  for (let i = 0; i < 6 && p.hunger < 100; i++) A.feed(g, 'meal');
  for (let n = 0; n < 4 && p.happy < 100 && !A.canPlay(g).length; n++) A.playResult(g, true, 6);
  for (let i = 0; i < 6 && p.hunger < 100; i++) A.feed(g, 'meal');
}

function life(policy: Policy, seed: number, days = 30) {
  const g = newGame(START);
  g.rng = seed;
  g.pet.named = true;
  let adult: FormId | null = null;
  let maxWeightOver = 0;
  let t = START;
  for (let i = 0; i < days * 1440 && g.pet.stage !== 'gone'; i++) {
    t += MIN;
    if (i === 3) session(g); // the player is there when the egg hatches
    for (const e of advance(g, t)) if (e.kind === 'evolve' && g.pet.stage === 'adult') adult = g.pet.form;
    const st = g.pet.stage as string;
    if (st !== 'gone' && st !== 'egg') maxWeightOver = Math.max(maxWeightOver, g.pet.weight - BASE_WEIGHT[g.pet.stage]);
    const d = new Date(t);
    if (policy(d.getDay(), d.getHours(), d.getMinutes())) session(g);
  }
  return { g, adult, maxWeightOver };
}

const at = (list: [number, number][]): Policy => (_d, h, m) => list.some(([a, b]) => a === h && b === m);
const weekend = (h: number, m: number) => m === 0 && h >= 9 && h <= 21 && h % 2 === 1;
const school: Policy = (dow, h, m) => (dow === 0 || dow === 6 ? weekend(h, m) : at([[7, 15], [14, 15], [19, 0], [21, 0]])(dow, h, m));
const worker = at([[7, 30], [12, 30], [18, 0], [22, 15]]);
const hourly: Policy = (_d, h, m) => m === 5 && h >= 8 && h <= 22;

describe('balancing over whole lives', () => {
  it('attentive players (4 care times a day) reach Pino or Stella and an old age, without getting fat', () => {
    for (const [name, policy] of [['Schulkind', school], ['Berufstätig', worker]] as const) {
      let good = 0;
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const r = life(policy, seed);
        if (r.adult === 'pino' || r.adult === 'stella') good++;
        expect(r.g.history[0]?.cause ?? 'alter', `${name}/${seed}`).toBe('alter');
        expect(r.g.history[0].ageMin, `${name}/${seed}`).toBeGreaterThan(20 * DAY);
        expect(r.maxWeightOver, `${name}/${seed}`).toBeLessThan(OVERWEIGHT);
      }
      expect(good, name).toBeGreaterThanOrEqual(4);
    }
  });

  it('hourly care raises Stella', () => {
    expect(life(hourly, 3).adult).toBe('stella');
  });

  it('a life is not over after an hour of play', () => {
    const r = life(hourly, 4, 3);
    expect(r.g.pet.stage).toBe('teen');
  });
});

describe('whims and discipline', () => {
  const awakeChild = () => {
    const g = newGame(START);
    Object.assign(g.pet, { stage: 'child', form: 'kiko', weight: 10, hunger: 100, happy: 100, awakeMin: 999 });
    g.lastTick = START + 60 * MIN;
    return g;
  };

  it('a whim waits up to three hours, then passes with a small penalty', () => {
    const g = awakeChild();
    g.pet.whim = true;
    g.pet.discipline = 50;
    const ev: GameEvent[] = [];
    for (let i = 0; i < WHIM_MAX - 1; i++) {
      g.pet.hunger = g.pet.happy = 100;
      stepMinute(g, ev);
    }
    expect(g.pet.whim).toBe(true);
    stepMinute(g, ev);
    expect(g.pet.whim).toBe(false);
    expect(g.pet.discipline).toBe(45);
  });

  it('child and teen get at least one whim per stage', () => {
    const g = awakeChild();
    g.rng = 1;
    g.pet.stageMin = DAY / 2;
    const ev: GameEvent[] = [];
    stepMinute(g, ev);
    expect(ev.some((e) => e.kind === 'whim')).toBe(true);
    expect(A.scold(g).some((e) => e.kind === 'info' && e.text.includes('Disziplin 25 %'))).toBe(true);
  });
});

describe('coins and secret forms', () => {
  it('pays every game in full, also after many games a day (no daily limit)', () => {
    const g = newGame(START);
    Object.assign(g.pet, { stage: 'teen', form: 'flitz' });
    for (let i = 0; i < 30; i++) {
      const ev = A.playResult(g, true, 28);
      const paid = ev.filter((e) => e.kind === 'coins' && e.why === 'Spiel gewonnen');
      expect(paid, `game ${i + 1}`).toEqual([{ kind: 'coins', amount: 28, why: 'Spiel gewonnen' }]);
      expect(ev.some((e) => e.kind === 'info')).toBe(false);
    }
    expect(g.stats.coinsEarned).toBe(30 * 28 + 50); // + the Sparschwein achievement at 500 coins
    expect(g.pet.games).toBe(GAMES_COUNTED);
  });

  it('a single game pays at most the cap, whole coins and never less than 0', () => {
    const g = newGame(START);
    const pay = (raw: number) => {
      const c = g.coins;
      A.playResult(g, true, raw);
      return g.coins - c;
    };
    expect(pay(1e9)).toBe(GAME_MAX_COINS);
    expect(pay(GAME_MAX_COINS + 1)).toBe(GAME_MAX_COINS);
    expect(pay(7.9)).toBe(7);
    expect(pay(-5)).toBe(0);
    expect(pay(NaN)).toBe(0);
    for (const raw of [0, 1, 9, 29, 30, 31, 99, 1e9]) expect(gameCoins(raw)).toBe(Math.min(raw, GAME_MAX_COINS));
  });
});

describe('daily rhythm and texts', () => {
  it('wakes at 7 and the mood falls slowly in the first hours', () => {
    const g = newGame(START);
    Object.assign(g.pet, { stage: 'teen', form: 'flitz', weight: 20, asleep: true, lightsOn: false });
    g.lastTick = new Date(2026, 11, 8, 6, 0).getTime();
    advance(g, new Date(2026, 11, 8, 7, 1).getTime());
    expect(g.pet.asleep).toBe(false);
    g.pet.happy = 100;
    advance(g, new Date(2026, 11, 8, 10, 0).getTime());
    expect(g.pet.happy).toBeGreaterThan(70); // 3 h at half speed of a 6 h drain
  });

  it('a new baby is a little hungry, the diary names it later', () => {
    const g = newGame(START);
    advance(g, START + 3 * MIN);
    expect(g.pet.hunger).toBeLessThan(100);
    expect(g.log.some((l) => l.text === 'Das Ei ist geschlüpft!')).toBe(true);
  });

  it('writes correct farewell sentences and dose hints', () => {
    const g = newGame(START);
    Object.assign(g.pet, { stage: 'senior', form: 'pino', name: 'Momo', sick: 3 });
    const ev = A.medicine(g);
    expect(ev[0]).toMatchObject({ kind: 'info', text: expect.stringContaining('Noch 2 Dosen') });
    A.medicine(g);
    expect(A.medicine(g).some((e) => e.kind === 'heal')).toBe(true);
    expect(nextNeed(Object.assign(g.pet, { lightsOn: false }), g)).toContain('Licht an');
  });
});

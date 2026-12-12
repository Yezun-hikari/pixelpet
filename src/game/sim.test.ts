import { describe, expect, it } from 'vitest';
import { buy, clean, dailyBonus, feed, medicine, playResult, scold, toggleLight } from './actions.ts';
import { DAY, ITEM, MIN } from './rules.ts';
import { advance, newGame, nextForm, normalize, sleepTime, startNextGeneration } from './sim.ts';
import type { Game } from './types.ts';

/** A day-time start (10:00 local) so sleep does not interfere unless wanted. */
const morning = () => {
  const d = new Date(2026, 0, 5, 10, 0, 0);
  return d.getTime();
};

function hatchedGame(): { g: Game; t: number } {
  const t0 = morning();
  const g = newGame(t0);
  g.rng = 42;
  advance(g, t0 + 3 * MIN);
  return { g, t: t0 + 3 * MIN };
}

describe('simulation', () => {
  it('hatches the egg after two minutes', () => {
    const t0 = morning();
    const g = newGame(t0);
    expect(g.pet.stage).toBe('egg');
    const ev = advance(g, t0 + 2 * MIN);
    expect(g.pet.stage).toBe('baby');
    expect(g.pet.form).toBe('pip');
    expect(ev.some((e) => e.kind === 'hatch')).toBe(true);
    expect(g.achievements).toContain('schluepfen');
  });

  it('gets hungry and poops over time', () => {
    const { g, t } = hatchedGame();
    advance(g, t + 2 * 60 * MIN);
    expect(g.pet.hunger).toBeLessThan(50);
    expect(g.pet.poop).toBeGreaterThan(0);
  });

  it('counts unanswered calls as care mistakes', () => {
    const { g, t } = hatchedGame();
    advance(g, t + 4 * 60 * MIN); // baby: empty after 3h, then 15 min grace
    expect(g.pet.totalMistakes).toBeGreaterThan(0);
  });

  it('is deterministic for the same seed', () => {
    const a = hatchedGame();
    const b = hatchedGame();
    advance(a.g, a.t + DAY * MIN);
    advance(b.g, b.t + DAY * MIN);
    const strip = (g: Game) => JSON.stringify({ ...g.pet, id: '', name: '' });
    expect(strip(a.g)).toBe(strip(b.g));
  });

  it('starves when neglected for a long time', () => {
    const { g, t } = hatchedGame();
    advance(g, t + 4 * DAY * MIN);
    expect(g.pet.stage).toBe('gone');
    expect(g.history).toHaveLength(1);
  });

  it('does nothing in daycare', () => {
    const { g, t } = hatchedGame();
    g.daycare = true;
    const before = JSON.stringify(g.pet);
    advance(g, t + 3 * DAY * MIN);
    expect(JSON.stringify(g.pet)).toBe(before);
    expect(g.lastTick).toBe(t + 3 * DAY * MIN);
  });

  it('ignores a clock that went backwards', () => {
    const { g, t } = hatchedGame();
    advance(g, t - DAY * MIN);
    expect(g.pet.stage).toBe('baby');
  });

  it('sleeps at night', () => {
    expect(sleepTime('adult', new Date(2026, 0, 5, 23, 0).getTime())).toBe(true);
    expect(sleepTime('adult', new Date(2026, 0, 5, 9, 0).getTime())).toBe(false);
    expect(sleepTime('child', new Date(2026, 0, 5, 20, 30).getTime())).toBe(true);
    expect(sleepTime('baby', new Date(2026, 0, 5, 23, 0).getTime())).toBe(false);
  });

  it('grows up with good care into a good form', () => {
    const { g, t } = hatchedGame();
    // perfect care: feed, clean, heal every 30 minutes, lights off at night
    let now = t;
    const end = t + 5 * DAY * MIN;
    while (now < end && g.pet.stage !== 'adult') {
      now += 30 * MIN;
      advance(g, now);
      const p = g.pet;
      if (p.asleep) {
        if (p.lightsOn) toggleLight(g);
        continue;
      }
      while (p.hunger < 90 && feed(g, 'meal').some((e) => e.kind === 'eat'));
      if (p.happy < 80 && !p.sick) playResult(g, true, 1);
      if (p.poop) clean(g);
      while (p.sick) medicine(g);
      if (p.whim) scold(g);
    }
    expect(g.pet.stage).toBe('adult');
    expect(['stella', 'pino', 'blubb']).toContain(g.pet.form);
    expect(g.lexicon.length).toBeGreaterThanOrEqual(5);
  });
});

describe('evolution rules', () => {
  it('picks the form from mistakes and discipline', () => {
    const g = newGame(morning());
    const p = g.pet;
    p.stage = 'teen';
    p.form = 'flitz';
    p.mistakes = 0;
    p.discipline = 100;
    expect(nextForm(p)).toBe('stella');
    p.discipline = 50;
    expect(nextForm(p)).toBe('pino');
    p.mistakes = 12;
    expect(nextForm(p)).toBe('schlumpi');
    p.games = 60;
    expect(nextForm(p)).toBe('sprinti');
  });
});

describe('actions', () => {
  it('feeding a meal fills hunger', () => {
    const { g } = hatchedGame();
    g.pet.hunger = 10;
    feed(g, 'meal');
    expect(g.pet.hunger).toBe(35);
  });

  it('refuses medicine when healthy', () => {
    const { g } = hatchedGame();
    const ev = medicine(g);
    expect(ev[0].kind).toBe('refuse');
  });

  it('buys items with coins', () => {
    const { g } = hatchedGame();
    g.coins = ITEM.krone.price - 1;
    expect(buy(g, 'krone')[0].kind).toBe('refuse');
    g.coins = ITEM.krone.price + 50;
    buy(g, 'krone');
    expect(g.coins).toBe(50);
    expect(g.owned).toContain('krone');
    expect(g.hat).toBe('krone');
    expect(buy(g, 'krone')[0].kind).toBe('refuse');
  });

  it('gives a daily bonus once per day with streak', () => {
    const { g, t } = hatchedGame();
    const c = g.coins;
    dailyBonus(g, t);
    expect(g.coins).toBeGreaterThan(c);
    const c2 = g.coins;
    dailyBonus(g, t + MIN);
    expect(g.coins).toBe(c2);
    dailyBonus(g, t + DAY * MIN);
    expect(g.bonusStreak).toBe(2);
  });

  it('starts the next generation with legacy coins after old age', () => {
    const { g } = hatchedGame();
    g.pet.stage = 'gone';
    g.pet.cause = 'alter';
    g.pet.ageMin = 20 * DAY;
    const c = g.coins;
    startNextGeneration(g, []);
    expect(g.pet.generation).toBe(2);
    expect(g.pet.stage).toBe('egg');
    expect(g.coins).toBe(c + 100);
  });

  it('normalizes old saves', () => {
    const { g } = hatchedGame();
    const raw = JSON.parse(JSON.stringify(g));
    delete raw.settings;
    delete raw.stats.visits;
    const n = normalize(raw, Date.now())!;
    expect(n.settings.sound).toBe(true);
    expect(n.stats.visits).toBe(0);
    expect(normalize({ v: 2 }, Date.now())).toBeNull();
  });
});

describe('normalize rejects saves that cannot be drawn', () => {
  it('returns null for an unknown pet form or stage, and drops unknown hats, backgrounds and history forms', () => {
    const now = Date.UTC(2026, 11, 11, 12);
    const good = JSON.parse(JSON.stringify(newGame(now)));
    expect(normalize(good, now)).not.toBeNull();
    expect(normalize({ ...good, pet: { ...good.pet, form: 'quatsch' } }, now)).toBeNull();
    expect(normalize({ ...good, pet: { ...good.pet, stage: 'riesig' } }, now)).toBeNull();
    const g = normalize(
      { ...good, hat: 'krone-xxl', bg: 'apfel', history: [{ ...good.pet, form: 'quatsch' }], lexicon: ['egg', 'quatsch'] },
      now,
    )!;
    expect(g.hat).toBeNull();
    expect(g.bg).toBeNull();
    expect(g.history).toHaveLength(0);
    expect(g.lexicon).toEqual(['egg']);
  });
});

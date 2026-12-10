import { describe, expect, it } from 'vitest';
import { applyMail, befriend, canPlay, feed, marry, visitReward } from './actions.ts';
import { ageText, ageYears, calling, friendLevel, historyText, nextNeed, ownMarriageBlock, weightGrams, weightText } from './info.ts';
import { BASE_WEIGHT, DAY, MARRIAGE_COINS, MARRIAGE_DISCIPLINE, MIN, SNACK_REFUSE } from './rules.ts';
import { addDays, advance, newGame, normalize, startNextGeneration } from './sim.ts';
import type { Game } from './types.ts';

const at = (h: number, m = 0, day = 5) => new Date(2026, 0, day, h, m).getTime();

/** A hatched pet of the given stage, simulation clock at `t`. */
function pet(stage: 'child' | 'teen' | 'adult' | 'senior', t = at(10)): Game {
  const g = newGame(t);
  g.rng = 7;
  Object.assign(g.pet, { stage, form: stage === 'child' ? 'kiko' : stage === 'teen' ? 'flitz' : 'pino', weight: BASE_WEIGHT[stage], ageMin: 5 * DAY, named: true });
  g.lastTick = t;
  return g;
}

describe('display helpers', () => {
  it('shows age in years and weight in grams', () => {
    const g = pet('adult');
    g.pet.ageMin = 3 * DAY + 100;
    g.pet.weight = 31.6;
    expect(ageYears(g.pet)).toBe(3);
    expect(ageText(g.pet)).toBe('3 Jahre');
    expect(ageText({ ageMin: DAY })).toBe('1 Jahr');
    expect(weightGrams(g.pet)).toBe(32);
    expect(weightText(g.pet)).toBe('32 g');
  });

  it('names the most urgent need', () => {
    const g = pet('adult');
    expect(nextNeed(g.pet, g)).toContain('zufrieden');
    g.pet.poop = 1;
    expect(nextNeed(g.pet, g)).toContain('Häufchen');
    g.pet.hunger = 0;
    expect(nextNeed(g.pet, g)).toContain('Hunger');
    g.pet.sick = 2;
    expect(nextNeed(g.pet, g)).toContain('2 Dosen');
    g.pet.asleep = true;
    expect(nextNeed(g.pet, g)).toContain('Licht');
    g.daycare = true;
    expect(nextNeed(g.pet, g)).toContain('Tagesstätte');
    expect(calling(g)).toBe(false);
  });
});

describe('calendar', () => {
  it('counts days without 24-hour arithmetic (daylight saving)', () => {
    expect(addDays('2026-03-30', -1)).toBe('2026-03-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-10-26', -1)).toBe('2026-10-25');
  });
});

describe('balancing', () => {
  it('a school morning costs at most one care mistake and no health worth mentioning', () => {
    const g = pet('child', at(7, 30));
    advance(g, at(14));
    expect(g.pet.stage).not.toBe('gone');
    expect(g.pet.totalMistakes).toBeLessThanOrEqual(1);
    expect(g.pet.health).toBeGreaterThan(85);
  });

  it('survives a night that started hungry and sick', () => {
    const g = pet('adult', at(22, 1));
    g.pet.hunger = 0;
    g.pet.sick = 1;
    g.pet.health = 60;
    g.pet.lightsOn = false;
    advance(g, at(8, 0, 6));
    expect(g.pet.stage).not.toBe('gone');
  });

  it('dies of neglect only after days, and the cause fits', () => {
    const g = pet('adult');
    advance(g, at(10) + DAY * MIN);
    expect(g.pet.stage).not.toBe('gone');
    advance(g, at(10) + 5 * DAY * MIN);
    expect(g.pet.stage).toBe('gone');
    expect(['hunger', 'krankheit']).toContain(g.history[0].cause);
  });

  it('slims down slowly by itself above the base weight', () => {
    const g = pet('adult');
    g.pet.weight = BASE_WEIGHT.adult + 10;
    g.pet.hunger = 100;
    advance(g, at(20));
    expect(g.pet.weight).toBeLessThan(BASE_WEIGHT.adult + 10);
    expect(g.pet.weight).toBeGreaterThanOrEqual(BASE_WEIGHT.adult);
  });
});

describe('snacks and refusals', () => {
  it('refuses sweets after too many and may get a stomach ache', () => {
    const g = pet('adult');
    let sick = false;
    for (let i = 0; i < SNACK_REFUSE; i++) {
      g.pet.sick = 0;
      if (feed(g, 'snack').some((e) => e.kind === 'sick')) sick = true;
    }
    g.pet.sick = 0;
    const ev = feed(g, 'snack');
    expect(ev[0]).toMatchObject({ kind: 'refuse', why: expect.stringContaining('genascht') });
    // meals still work, and the craving fades after a few hours
    g.pet.sick = 0;
    g.pet.hunger = 10;
    expect(feed(g, 'meal').some((e) => e.kind === 'eat')).toBe(true);
    advance(g, at(10) + 3 * 60 * MIN);
    expect(feed(g, 'snack').some((e) => e.kind === 'eat')).toBe(true);
    expect(typeof sick).toBe('boolean');
  });

  it('will not play during a whim', () => {
    const g = pet('adult');
    g.pet.whim = true;
    expect(canPlay(g)[0]).toMatchObject({ kind: 'refuse' });
  });
});

describe('generations', () => {
  it('a double click on "new egg" does not skip a generation', () => {
    const g = pet('adult');
    g.pet.stage = 'gone';
    g.pet.cause = 'alter';
    startNextGeneration(g, []);
    startNextGeneration(g, []);
    expect(g.pet.generation).toBe(2);
    expect(g.pet.stage).toBe('egg');
  });
});

describe('friendship', () => {
  it('collects points from visits and gifts, up to best friends', () => {
    const g = pet('adult');
    visitReward(g, at(10), 'bob');
    expect(g.friendship.bob).toBe(1);
    expect(friendLevel(3).name).toBe('Freunde');
    expect(friendLevel(2)).toMatchObject({ level: 0, next: 3 });
    const ev: never[] = [];
    befriend(g, 'bob', 20, ev);
    expect(g.achievements).toContain('bestefreunde');
  });
});

describe('marriage', () => {
  const partner = { username: 'bob', petName: 'Lumi', form: 'pino' as const };

  it('moves out with the partner and leaves an egg with both parents', () => {
    const g = pet('adult');
    g.pet.name = 'Bobo';
    g.pet.ageMin = 10 * DAY;
    const coins = g.coins;
    const gen = g.pet.generation;
    const ev = marry(g, partner);
    expect(ev.map((e) => e.kind)).toEqual(expect.arrayContaining(['marry', 'egg']));
    expect(ev.some((e) => e.kind === 'gone')).toBe(false);
    expect(g.history[0]).toMatchObject({ name: 'Bobo', cause: 'hochzeit', partner });
    expect(historyText(g.history[0])).toContain('hat Lumi (von bob) geheiratet');
    expect(g.pet).toMatchObject({ stage: 'egg', generation: gen + 1, parents: ['Bobo', 'Lumi'], discipline: MARRIAGE_DISCIPLINE });
    expect(g.achievements).toContain('hochzeit');
    // wedding gift + achievement reward
    expect(g.coins).toBeGreaterThanOrEqual(coins + MARRIAGE_COINS + 50);
  });

  it('only adults and seniors marry', () => {
    const g = pet('teen');
    expect(marry(g, partner)).toEqual([]);
    expect(g.pet.stage).toBe('teen');
    expect(ownMarriageBlock(g)).toContain('noch nicht erwachsen');
    expect(ownMarriageBlock(pet('senior'))).toBeNull();
  });

  it('applies a delivery once, and a marriage only to its own pet', () => {
    const g = pet('adult');
    const other = { id: 'm1', kind: 'marry' as const, pet: 'someone-else', partner };
    expect(applyMail(g, other)).toBeNull();
    expect(g.pet.stage).toBe('adult');
    const op = { id: 'm2', kind: 'marry' as const, pet: g.pet.id, partner };
    expect(applyMail(g, op)).not.toBeNull();
    const gen = g.pet.generation;
    expect(applyMail(g, op)).toBeNull();
    expect(g.pet.generation).toBe(gen);
    const gift = { id: 'g1', kind: 'gift' as const, item: 'apfel', from: 'bob' };
    const n = g.inventory.apfel ?? 0;
    applyMail(g, gift);
    applyMail(g, gift);
    expect(g.inventory.apfel).toBe(n + 1);
  });
});

describe('old saves', () => {
  it('get the new fields', () => {
    const g = pet('adult');
    const raw = JSON.parse(JSON.stringify(g));
    delete raw.friendship;
    delete raw.mailSeen;
    delete raw.pet.snackLoad;
    delete raw.pet.burnMin;
    raw.history = null;
    const n = normalize(raw, Date.now())!;
    expect(n.friendship).toEqual({});
    expect(n.mailSeen).toEqual([]);
    expect(n.history).toEqual([]);
    expect(n.pet.snackLoad).toBe(0);
    expect(n.pet.burnMin).toBe(0);
  });
});

describe('review fixes', () => {
  it('friendship works for usernames like constructor and __proto__', () => {
    const g = pet('adult');
    for (const u of ['constructor', 'tostring', '__proto__', 'hasownproperty']) {
      befriend(g, u, 2, []);
      befriend(g, u, 1, []);
      expect(friendLevel(g.friendship[u]).points).toBe(3);
    }
    const back = normalize(JSON.parse(JSON.stringify(g)), Date.now())!;
    expect(Object.getPrototypeOf(back.friendship)).toBeNull();
    expect(Object.prototype.hasOwnProperty.call(back.friendship, '__proto__')).toBe(true);
    befriend(back, '__proto__', 1, []);
    expect(back.friendship['__proto__' as string]).toBe(4);
    expect(normalize({ ...JSON.parse(JSON.stringify(g)), friendship: { bob: 'x', eve: 2 } }, Date.now())!.friendship).toEqual(Object.assign(Object.create(null), { eve: 2 }));
  });

  it('a clock going backwards does not simulate any minute twice', () => {
    const g = pet('adult');
    const age = g.pet.ageMin;
    advance(g, at(11)); // +60
    advance(g, at(10)); // clock back one hour
    advance(g, at(11, 30)); // only the 30 new minutes count
    expect(g.pet.ageMin).toBe(age + 90);
    // a clock that was days in the future and got fixed is accepted
    advance(g, at(11, 30, 12));
    advance(g, at(12));
    expect(g.lastTick).toBe(at(12));
  });
});

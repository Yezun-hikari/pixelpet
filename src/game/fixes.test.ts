/** Regression tests for praise limit, statistics, the first need after hatching, texts and the dirt call. */
import { describe, expect, it } from 'vitest';
import * as A from './actions.ts';
import { ageText, calling, goneText, nextNeed, whimText } from './info.ts';
import { BASE_WEIGHT, CALL_GRACE, DAY, GAMES_COUNTED, MIN } from './rules.ts';
import { advance, needsCare, newGame, normalize, stepMinute } from './sim.ts';
import type { Game, GameEvent } from './types.ts';

const at = (h: number, m = 0, day = 7) => new Date(2026, 11, day, h, m).getTime();

/** An awake adult at 10:00, all needs fulfilled. */
function adult(): Game {
  const g = newGame(at(10));
  g.rng = 3;
  Object.assign(g.pet, { stage: 'adult', form: 'pino', name: 'Pepe', named: true, weight: BASE_WEIGHT.adult, ageMin: 5 * DAY, awakeMin: 999 });
  g.lastTick = at(10);
  return g;
}

describe('praise without a whim', () => {
  it('lifts the mood at most once per hour, otherwise only a friendly message', () => {
    const g = adult();
    g.pet.discipline = 100; // no whims in between
    g.pet.happy = 50;
    A.praise(g);
    expect(g.pet.happy).toBe(55);
    for (let i = 0; i < 20; i++) {
      const ev = A.praise(g);
      expect(ev).toEqual([{ kind: 'info', text: 'Pepe freut sich, aber gerade gibt es nichts zu loben.' }]);
    }
    expect(g.pet.happy).toBe(55);
    // 59 minutes later: still nothing
    advance(g, at(10, 59));
    let before = g.pet.happy;
    A.praise(g);
    expect(g.pet.happy).toBe(before);
    // an hour later it works again
    advance(g, at(11));
    before = g.pet.happy;
    expect(A.praise(g).some((e) => e.kind === 'happy')).toBe(true);
    expect(g.pet.happy).toBe(before + 5);
  });

  it('praising a whim keeps its rule, also right after a praise', () => {
    const g = adult();
    A.praise(g);
    g.pet.whim = true;
    g.pet.discipline = 50;
    g.pet.happy = 50;
    const h = g.pet.happy;
    expect(A.praise(g)[0]).toMatchObject({ kind: 'refuse', why: 'Pepe freut sich – aber lernt so nichts.' });
    expect(g.pet.whim).toBe(false);
    expect(g.pet.discipline).toBe(40);
    expect(g.pet.happy).toBe(h + 10);
  });

  it('old saves without the praise time can praise at once', () => {
    const raw = JSON.parse(JSON.stringify(adult()));
    delete raw.pet.praisedAt;
    const g = normalize(raw, at(10))!;
    expect(g.pet.praisedAt).toBeNull();
    g.pet.happy = 50;
    A.praise(g);
    expect(g.pet.happy).toBe(55);
  });

  it('a clock set back does not block praise for long', () => {
    const g = adult();
    g.pet.praisedAt = g.lastTick + 3 * DAY * MIN; // praised while the clock was days ahead
    g.pet.happy = 50;
    A.praise(g);
    expect(g.pet.happy).toBe(55);
  });

  it('a new egg can be praised right away', () => {
    const g = newGame(at(10));
    advance(g, at(10, 3));
    expect(g.pet.stage).toBe('baby');
    const h = g.pet.happy;
    A.praise(g);
    expect(g.pet.happy).toBe(h + 5);
  });
});

describe('statistics', () => {
  it('counts every food in "Mahlzeiten & Snacks"', () => {
    const g = adult();
    g.pet.hunger = 0;
    g.inventory = { apfel: 1, eis: 1, suppe: 1, kuchen: 1, sushi: 1 };
    const count = () => g.stats.meals + g.stats.snacks;
    let n = count();
    for (const food of ['meal', 'snack', 'apfel', 'suppe', 'sushi', 'eis', 'kuchen']) {
      g.pet.hunger = 0;
      g.pet.snackLoad = 0;
      g.pet.sick = 0;
      expect(A.feed(g, food).some((e) => e.kind === 'eat'), food).toBe(true);
      expect(count(), food).toBe(++n);
    }
    // sweets count as snacks, the rest as meals
    expect(g.stats).toMatchObject({ meals: 4, snacks: 3 });
    // a refused food is not counted
    expect(A.feed(g, 'apfel')[0].kind).toBe('refuse');
    expect(count()).toBe(n);
  });

  it('counts every game and every win, the daily limit only affects rewards and secret forms', () => {
    const g = adult();
    for (let i = 0; i < GAMES_COUNTED + 10; i++) A.playResult(g, i % 2 === 0, 5);
    expect(g.stats.gamesPlayed).toBe(GAMES_COUNTED + 10);
    expect(g.stats.gamesWon).toBe((GAMES_COUNTED + 10) / 2);
    expect(g.pet.games).toBe(GAMES_COUNTED);
  });

  it('"Spielkind" unlocks exactly at 50 counted wins', () => {
    const g = adult();
    for (let i = 0; i < 49; i++) A.playResult(g, true, 1);
    expect(g.stats.gamesWon).toBe(49);
    expect(g.achievements).not.toContain('spiel50');
    A.playResult(g, false, 1);
    expect(g.achievements).not.toContain('spiel50');
    expect(A.playResult(g, true, 1).some((e) => e.kind === 'achievement' && e.id === 'spiel50')).toBe(true);
    expect(g.stats.gamesWon).toBe(50);
  });
});

describe('first need after hatching', () => {
  it('the new baby asks for food, but no call and no mistake before it is really hungry', () => {
    const g = newGame(at(10));
    g.rng = 1;
    g.pet.discipline = 100; // no whims (they call too, but are not a need)
    const ev = advance(g, at(10, 2));
    expect(g.pet.stage).toBe('baby');
    expect(g.pet.hunger).toBeLessThanOrEqual(25); // the Füttern icon lights up at ≤ 25
    expect(nextNeed(g.pet, g)).toBe(`${g.pet.name} bekommt Hunger.`);
    expect(ev.some((e) => e.kind === 'call')).toBe(false);
    expect(calling(g)).toBe(false);
    const later = advance(g, at(10, 32));
    expect(later.some((e) => e.kind === 'call' || e.kind === 'mistake')).toBe(false);
    expect(g.pet.totalMistakes).toBe(0);
    expect(g.pet.callMin).toBeNull();
  });

  it('one meal right after hatching is enough for the whole baby hour', () => {
    const g = newGame(at(10));
    g.rng = 1;
    g.pet.discipline = 100;
    advance(g, at(10, 2));
    A.feed(g, 'meal');
    const ev = advance(g, at(11, 5));
    expect(g.pet.stage).toBe('child');
    expect(ev.some((e) => e.kind === 'call' || e.kind === 'mistake')).toBe(false);
  });

  it('an ignored baby calls for food only after about 45 minutes, and its one mistake still makes Kiko', () => {
    const g = newGame(at(10));
    g.rng = 1;
    g.pet.discipline = 100;
    advance(g, at(10, 2));
    expect(advance(g, at(10, 45)).some((e) => e.kind === 'call')).toBe(false);
    const ev = advance(g, at(11, 5));
    expect(ev.some((e) => e.kind === 'call')).toBe(true);
    expect(g.pet.totalMistakes).toBeLessThanOrEqual(1);
    expect(g.pet.form).toBe('kiko');
  });
});

describe('texts', () => {
  it('the farewell sentence names the pet, for every cause', () => {
    const g = adult();
    g.pet.stage = 'gone';
    g.pet.cause = 'hunger';
    expect(goneText(g.pet)).toBe('Pepe hatte zu lange Hunger und ist zu den Sternen gereist.');
    g.pet.cause = 'krankheit';
    expect(goneText(g.pet)).toBe('Pepe war zu lange krank und ist zu den Sternen gereist.');
    g.pet.cause = 'alter';
    expect(goneText(g.pet)).toBe('Pepe hatte ein langes, schönes Leben und ist zu den Sternen gereist.');
    for (const c of ['hunger', 'krankheit', 'alter'] as const) expect(goneText({ ...g.pet, cause: c })).not.toMatch(/\bEs\b/);
  });

  it('every whim hint uses the same words', () => {
    const g = adult();
    g.pet.whim = true;
    const text = 'Pepe hat eine Laune – im Menü „Erziehen“ schimpfen hilft.';
    expect(whimText('Pepe')).toBe(text);
    expect(nextNeed(g.pet, g)).toBe(text);
    expect(A.canPlay(g)).toEqual([{ kind: 'refuse', why: text }]);
    g.pet.hunger = 50;
    expect(A.feed(g, 'meal')).toEqual([{ kind: 'refuse', why: text }]);
  });

  it('a pet in its first day is "unter 1 Jahr" old, not "0 Jahre"', () => {
    expect(ageText({ ageMin: 0 })).toBe('unter 1 Jahr');
    expect(ageText({ ageMin: DAY - 1 })).toBe('unter 1 Jahr');
    expect(ageText({ ageMin: DAY })).toBe('1 Jahr');
    expect(ageText({ ageMin: 2 * DAY })).toBe('2 Jahre');
  });

  it('sickness hints say "Medizin geben"', () => {
    const g = adult();
    g.pet.sick = 1;
    expect(nextNeed(g.pet, g)).toContain('Medizin geben');
    expect(A.feed(g, 'meal')[0]).toMatchObject({ kind: 'refuse', why: expect.stringContaining('Medizin geben') });
  });
});

describe('three poops call like hunger does', () => {
  it('calls, and an unanswered dirty floor becomes a care mistake', () => {
    const g = adult();
    g.pet.poop = 2;
    expect(needsCare(g.pet)).toBe(false);
    g.pet.poop = 3;
    expect(needsCare(g.pet)).toBe(true);
    expect(calling(g)).toBe(true);
    g.pet.poopIn = 999;
    const ev: GameEvent[] = [];
    stepMinute(g, ev);
    expect(ev.some((e) => e.kind === 'call')).toBe(true);
    expect(g.pet.callMin).toBe(0);
    for (let i = 0; i < CALL_GRACE; i++) {
      g.pet.hunger = g.pet.happy = 100;
      g.lastTick += MIN;
      stepMinute(g, ev);
    }
    expect(ev.filter((e) => e.kind === 'mistake')).toEqual([{ kind: 'mistake', why: 'Die Häufchen wurden nicht weggemacht.' }]);
    expect(g.pet.mistakes).toBe(1);
  });

  it('cleaning in time ends the call without a mistake', () => {
    const g = adult();
    g.pet.poop = 3;
    g.pet.poopIn = 999;
    const ev: GameEvent[] = [];
    for (let i = 0; i < CALL_GRACE - 1; i++) {
      g.lastTick += MIN;
      stepMinute(g, ev);
    }
    A.clean(g);
    expect(calling(g)).toBe(false);
    g.lastTick += MIN;
    stepMinute(g, ev);
    expect(g.pet.callMin).toBeNull();
    expect(g.pet.needMin).toBe(-1);
    expect(ev.some((e) => e.kind === 'mistake')).toBe(false);
  });

  it('no call at night for poop (the pet sleeps)', () => {
    const g = adult();
    Object.assign(g.pet, { poop: 3, asleep: true, lightsOn: false });
    expect(needsCare(g.pet)).toBe(false);
    expect(calling(g)).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { NOTICE_LENGTH, noticeText, PLAN_DAYS, PLAN_MAX, planNotices, type Notice } from './plan.ts';
import { DAY, MIN } from './rules.ts';
import { advance, hatched, newGame, normalize } from './sim.ts';
import type { Game } from './types.ts';

const at = (day: number, h: number, m = 0) => new Date(2026, 0, day, h, m).getTime();

function game(now: number, seed = 7): Game {
  const g = newGame(now);
  g.rng = seed;
  g.pet.name = 'Bobo';
  return g;
}

function child(now: number, seed = 7): Game {
  const g = game(now, seed);
  Object.assign(g.pet, { stage: 'child', form: 'kiko', named: true, ageMin: 70, stageMin: 5, weight: 10, hunger: 90, happy: 90 });
  return g;
}

/** What the open page would tell: the real game, brought up to date once a minute by the clock. */
function lived(g: Game, now: number, until: number): Notice[] {
  const out: Notice[] = [];
  advance(g, now);
  for (let t = now + 1000; t <= until && out.length < PLAN_MAX; t += 1000 * 60) {
    const b = noticeText(advance(g, t), g.pet);
    if (b !== null) out.push({ t: g.lastTick, b });
  }
  return out;
}

const WEEK = PLAN_DAYS * DAY * MIN;

describe('planNotices', () => {
  it('tells exactly what the game will do, for many pets and times of day', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const now = at(5, (seed * 5) % 24, 13) + 22_000;
      const g = seed % 3 ? child(now, seed * 991) : game(now, seed * 991);
      const plan = planNotices(g, now);
      expect(plan.length).toBeGreaterThan(2);
      expect(lived(g, now, now + WEEK)).toEqual(plan);
    }
  });

  it('is in order, in the future, one per minute, and short enough', () => {
    const now = at(5, 10) + 5000;
    const plan = planNotices(child(now), now);
    expect(plan.length).toBeLessThanOrEqual(PLAN_MAX);
    plan.forEach((n, i) => {
      expect(Number.isInteger(n.t)).toBe(true);
      expect(n.t).toBeGreaterThan(i ? plan[i - 1].t : now);
      expect(n.t).toBeLessThanOrEqual(now + WEEK);
      expect(n.b.length).toBeGreaterThan(0);
      expect(n.b.length).toBeLessThanOrEqual(NOTICE_LENGTH);
    });
  });

  it('leaves the game and its random numbers alone', () => {
    const now = at(5, 10);
    const g = child(now - 3 * 60 * MIN);
    const before = JSON.stringify(g);
    const plan = planNotices(g, now);
    expect(JSON.stringify(g)).toBe(before);
    expect(planNotices(g, now)).toEqual(plan);
  });

  it('knows the night: lights at bedtime, nothing while it sleeps, hungry in the morning', () => {
    const now = at(5, 18);
    const g = child(now);
    g.pet.hunger = 100;
    g.pet.poopIn = 500;
    g.pet.discipline = 100; // no whims
    const plan = planNotices(g, now);
    expect(plan[0]).toEqual({ t: at(5, 20), b: 'Bobo schläft – Licht aus!' });
    expect(plan.filter((n) => n.t > at(5, 20) && n.t < at(6, 7))).toEqual([]);
    expect(plan.some((n) => n.t >= at(6, 7) && n.b === 'Bobo hat Hunger!')).toBe(true);
    // the light is off already: nothing to say at bedtime
    g.pet.lightsOn = false;
    expect(planNotices(g, now).some((n) => n.t === at(5, 20))).toBe(false);
  });

  it('an egg hatches, gets hungry, grows', () => {
    const now = at(5, 12);
    const plan = planNotices(game(now), now);
    expect(plan[0]).toEqual({ t: now + 2 * MIN, b: 'Ein neues Haustier ist geschlüpft!' });
    expect(plan.some((n) => n.b === 'Bobo hat Hunger!')).toBe(true);
    expect(plan.some((n) => /^Bobo hat sich zu .+ entwickelt!$/.test(n.b))).toBe(true);
  });

  it('a neglected pet: the farewell is the last notice', () => {
    const now = at(5, 12);
    const g = child(now);
    g.pet.hunger = 0;
    g.pet.health = 30;
    g.pet.callMin = 5;
    const plan = planNotices(g, now);
    expect(plan.at(-1)!.b).toMatch(/zu den Sternen gereist/);
    const end = plan.at(-1)!.t;
    advance(g, end - 1);
    expect(hatched(g.pet)).toBe(true);
    advance(g, end);
    expect(g.pet.stage).toBe('gone');
  });

  it('says nothing in the daycare or when the pet is gone', () => {
    const now = at(5, 12);
    const g = child(now);
    g.daycare = true;
    expect(planNotices(g, now)).toEqual([]);
    const h = child(now);
    h.pet.stage = 'gone';
    expect(planNotices(h, now)).toEqual([]);
  });

  it('drops what happened before now, and waits for a clock that is behind', () => {
    const t = at(5, 12);
    const g = game(t);
    // the egg hatched while nobody looked: no news any more
    const later = planNotices(g, t + 10 * MIN);
    expect(later.some((n) => n.b.includes('geschlüpft'))).toBe(false);
    const rest = planNotices(g, t).filter((n) => n.t > t + 10 * MIN);
    expect(rest.length).toBeGreaterThan(0);
    expect(later.slice(0, rest.length)).toEqual(rest);
    // the clock is half an hour behind the game
    const behind = planNotices(g, t - 30 * MIN);
    expect(behind[0].t).toBe(t + 2 * MIN);
    expect(lived(structuredClone(g), t - 30 * MIN, t + 5 * MIN)).toEqual([behind[0]]);
    // days behind (a wrong clock was fixed): the game starts from the new time, as advance does
    expect(planNotices(g, t - 5 * DAY * MIN)[0].t).toBe(t - 5 * DAY * MIN + 2 * MIN);
  });

  it('cuts a text that is too long, never through an emoji', () => {
    const p = child(at(5, 12)).pet;
    for (const pad of [0, 1]) {
      p.name = 'x'.repeat(pad) + '🐣'.repeat(200);
      const b = noticeText([{ kind: 'sick' }], p)!;
      expect(b.length).toBeLessThanOrEqual(NOTICE_LENGTH);
      expect(() => encodeURIComponent(b)).not.toThrow(); // (throws on half an emoji)
    }
  });

  it('is fast enough to run on every save', () => {
    const now = at(5, 12);
    const g = child(now);
    g.pet.discipline = 100;
    const t0 = performance.now();
    planNotices(g, now);
    expect(performance.now() - t0).toBeLessThan(500);
  });
});

it('a loaded save has no plan (it belongs to that very save)', () => {
  const g = { ...child(at(5, 12)), push: { rev: 3, items: [{ t: 1, b: 'x' }] } };
  expect(normalize(g, at(5, 12))).not.toHaveProperty('push');
});

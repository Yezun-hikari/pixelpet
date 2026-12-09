/**
 * Real-time simulation in steps of one minute. Pure: all randomness comes from the seeded RNG in the state, so the
 * same save always plays out the same way (reloading the page does not re-roll sickness or poop).
 * Time the page was closed is caught up on the next start (at most 30 days).
 */
import {
  ACHIEVEMENT,
  BASE_WEIGHT,
  CALL_GRACE,
  DAY,
  DRAIN,
  FORM_IDS,
  FORMS,
  LIFESPAN_BASE,
  LIFESPAN_BONUS,
  MAX_POOP,
  NAME_IDEAS,
  MIN,
  OVERWEIGHT,
  SENIOR_AT,
  SLEEP,
  STAGE_MIN,
  STAGE_NAME,
} from './rules.ts';
import type { FormId, Game, GameEvent, Pet, Stage } from './types.ts';

// ---------- rng ----------

/** mulberry32 on the state's seed. Returns [0, 1). */
export function rand(g: Game): number {
  let t = (g.rng = (g.rng + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (g: Game, a: number, b: number) => a + Math.floor(rand(g) * (b - a + 1));
export const clamp = (v: number, lo = 0, hi = 100) => Math.min(hi, Math.max(lo, v));

function randomId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

// ---------- creation ----------

export function newPet(generation: number): Pet {
  return {
    id: randomId(),
    name: NAME_IDEAS[Math.floor(Math.random() * NAME_IDEAS.length)],
    generation,
    stage: 'egg',
    form: 'egg',
    ageMin: 0,
    stageMin: 0,
    lifespanMin: LIFESPAN_BASE,
    hunger: 100,
    happy: 100,
    health: 100,
    discipline: 0,
    weight: 0,
    poop: 0,
    poopIn: 90,
    sick: 0,
    asleep: false,
    lightsOn: true,
    lightMin: 0,
    callMin: null,
    whim: false,
    whimMin: 0,
    mistakes: 0,
    totalMistakes: 0,
    snacks: 0,
    games: 0,
    toyUsed: {},
    cause: null,
    endedAt: null,
  };
}

export function newGame(now: number): Game {
  return {
    v: 1,
    pet: newPet(1),
    coins: 20,
    inventory: { apfel: 2 },
    owned: [],
    hat: null,
    bg: null,
    lexicon: ['egg'],
    achievements: [],
    history: [],
    log: [],
    stats: { meals: 0, snacks: 0, cleaned: 0, healed: 0, gamesPlayed: 0, gamesWon: 0, coinsEarned: 0, visits: 0, giftsSent: 0, giftsReceived: 0 },
    settings: { sound: true, notify: false, listed: true },
    lastTick: Math.floor(now / MIN) * MIN,
    rng: (Math.random() * 2 ** 31) | 0,
    daycare: false,
    bonusDay: '',
    bonusStreak: 0,
    visitRewards: ['', 0],
    savedAt: now,
  };
}

/** Fills fields added after the first release, so old saves keep working. */
export function normalize(raw: unknown, now: number): Game | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Partial<Game>;
  if (g.v !== 1 || !g.pet || typeof g.lastTick !== 'number') return null;
  const base = newGame(now);
  return {
    ...base,
    ...g,
    pet: { ...newPet(g.pet.generation ?? 1), ...g.pet },
    stats: { ...base.stats, ...(g.stats ?? {}) },
    settings: { ...base.settings, ...(g.settings ?? {}) },
  } as Game;
}

// ---------- helpers ----------

export const hearts = (v: number) => Math.ceil(clamp(v) / 25);
export const isAlive = (p: Pet) => p.stage !== 'gone';
export const hatched = (p: Pet) => p.stage !== 'egg' && p.stage !== 'gone';

export function localDay(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function sleepTime(stage: Stage, t: number): boolean {
  const [from, to] = SLEEP[stage];
  if (from > 24) return false;
  const h = new Date(t).getHours();
  return from > to ? h >= from || h < to : h >= from && h < to;
}

/** True while the pet needs the player (hunger, happiness, light at night). Whims are separate. */
export function needsCare(p: Pet): boolean {
  if (!hatched(p)) return false;
  if (p.asleep) return p.lightsOn;
  return p.hunger <= 0 || p.happy <= 0;
}

export function log(g: Game, t: number, text: string): void {
  g.log.unshift({ t, text });
  if (g.log.length > 40) g.log.length = 40;
}

export function earn(g: Game, amount: number, why: string, ev: GameEvent[]): void {
  if (amount <= 0) return;
  g.coins += amount;
  g.stats.coinsEarned += amount;
  ev.push({ kind: 'coins', amount, why });
  if (g.coins >= 500) unlock(g, 'reich', ev);
}

export function unlock(g: Game, id: string, ev: GameEvent[]): void {
  if (g.achievements.includes(id) || !ACHIEVEMENT[id]) return;
  g.achievements.push(id);
  ev.push({ kind: 'achievement', id });
  log(g, g.lastTick, `Erfolg: ${ACHIEVEMENT[id].name}`);
  earn(g, ACHIEVEMENT[id].reward, `Erfolg „${ACHIEVEMENT[id].name}“`, ev);
}

function discover(g: Game, form: FormId, ev: GameEvent[]): void {
  if (!g.lexicon.includes(form)) g.lexicon.push(form);
  if (g.lexicon.length >= 6) unlock(g, 'lexikon6', ev);
  if (FORM_IDS.every((f) => g.lexicon.includes(f))) unlock(g, 'lexikon13', ev);
}

function mistake(g: Game, why: string, ev: GameEvent[]): void {
  const p = g.pet;
  p.mistakes++;
  p.totalMistakes++;
  ev.push({ kind: 'mistake', why });
  log(g, g.lastTick, `Pflegefehler: ${why}`);
}

// ---------- evolution ----------

export function nextForm(p: Pet): FormId {
  switch (p.stage) {
    case 'egg':
      return 'pip';
    case 'baby':
      return p.mistakes <= 1 ? 'kiko' : 'mopsi';
    case 'child':
      return p.mistakes <= 2 ? 'flitz' : 'grummel';
    case 'teen': {
      if (p.games >= 60) return 'sprinti';
      if (p.snacks >= 50) return 'mampf';
      const m = p.mistakes + (p.form === 'grummel' ? 2 : 0);
      if (p.form === 'flitz' && m <= 1 && p.discipline >= 75) return 'stella';
      if (m <= 3 && p.discipline >= 50) return 'pino';
      if (m <= 5) return 'blubb';
      if (m <= 9) return 'knurz';
      return 'schlumpi';
    }
    default:
      return p.form;
  }
}

const NEXT_STAGE: Partial<Record<Stage, Stage>> = { egg: 'baby', baby: 'child', child: 'teen', teen: 'adult' };

function evolve(g: Game, ev: GameEvent[]): void {
  const p = g.pet;
  const from = p.form;
  const to = nextForm(p);
  const stage = NEXT_STAGE[p.stage]!;
  p.stage = stage;
  p.form = to;
  p.stageMin = 0;
  p.mistakes = 0;
  p.snacks = 0;
  p.games = 0;
  p.weight = Math.max(p.weight, BASE_WEIGHT[stage]);
  p.callMin = null;
  discover(g, to, ev);
  if (stage === 'baby') {
    ev.push({ kind: 'hatch' });
    log(g, g.lastTick, `${p.name} ist geschlüpft!`);
    unlock(g, 'schluepfen', ev);
  } else {
    ev.push({ kind: 'evolve', from, to });
    log(g, g.lastTick, `${p.name} ist jetzt ${STAGE_NAME[stage]}: ${FORMS[to].name}`);
    if (stage === 'child') unlock(g, 'kind', ev);
    if (stage === 'teen') unlock(g, 'teen', ev);
    if (stage === 'adult') {
      unlock(g, 'erwachsen', ev);
      if (to === 'stella') unlock(g, 'perfekt', ev);
      // Good care over the whole youth means a longer life.
      const care = 1 - Math.min(p.totalMistakes, 20) / 20;
      p.lifespanMin = LIFESPAN_BASE + Math.round(LIFESPAN_BONUS * care) + Math.floor(rand(g) * 2 * DAY);
    }
  }
}

export function end(g: Game, cause: Pet['cause'] & string, ev: GameEvent[]): void {
  const p = g.pet;
  p.stage = 'gone';
  p.cause = cause;
  p.endedAt = g.lastTick;
  p.asleep = false;
  p.callMin = null;
  p.whim = false;
  g.history.unshift({ name: p.name, form: p.form, generation: p.generation, ageMin: p.ageMin, cause, endedAt: g.lastTick });
  if (g.history.length > 50) g.history.length = 50;
  ev.push({ kind: 'gone', cause });
  const why = { hunger: 'hatte zu lange Hunger', krankheit: 'war zu lange krank', alter: 'ist im hohen Alter' }[cause];
  log(g, g.lastTick, `${p.name} ${why} und ist zu den Sternen gereist.`);
  if (cause === 'alter') unlock(g, 'sterne', ev);
}

// ---------- one minute ----------

export function stepMinute(g: Game, ev: GameEvent[]): void {
  const p = g.pet;
  const t = g.lastTick;
  if (p.stage === 'gone') return;
  p.ageMin++;
  p.stageMin++;

  if (p.stage === 'egg') {
    if (p.stageMin >= STAGE_MIN.egg!) evolve(g, ev);
    return;
  }

  // sleep
  const night = sleepTime(p.stage, t);
  if (night && !p.asleep) {
    p.asleep = true;
    p.lightMin = 0;
    p.whim = false;
    ev.push({ kind: 'sleep' });
  } else if (!night && p.asleep) {
    p.asleep = false;
    p.lightsOn = true;
    ev.push({ kind: 'wake' });
  }

  const drain = DRAIN[p.stage];
  if (p.asleep) {
    if (p.lightsOn) {
      p.lightMin++;
      if (p.lightMin === 30) mistake(g, 'Das Licht blieb beim Schlafen an.', ev);
    }
  } else {
    const dark = !p.lightsOn ? 1.5 : 1;
    p.hunger = clamp(p.hunger - 100 / drain.hunger);
    p.happy = clamp(p.happy - (100 / drain.happy) * dark);

    // poop
    p.poopIn--;
    if (p.poopIn <= 0) {
      p.poop = Math.min(MAX_POOP, p.poop + 1);
      p.poopIn = p.stage === 'baby' ? between(g, 45, 90) : between(g, 120, 240);
      ev.push({ kind: 'poop' });
    }

    // sickness
    if (!p.sick) {
      let risk = 0;
      if (p.poop >= 2) risk += 0.0015 * p.poop;
      if (p.weight > BASE_WEIGHT[p.stage] + OVERWEIGHT) risk += 0.001;
      if (p.health < 30) risk += 0.002;
      if (p.stage === 'senior') risk += 0.0002;
      if (risk > 0 && rand(g) < risk) {
        p.sick = p.stage === 'senior' || p.poop >= 3 ? 2 : 1;
        ev.push({ kind: 'sick' });
        log(g, t, `${p.name} ist krank geworden.`);
      }
    }

    // whims: calls without need, answered by scolding
    if (p.whim) {
      p.whimMin++;
      if (p.whimMin >= CALL_GRACE) {
        p.whim = false;
        p.discipline = clamp(p.discipline - 5);
      }
    } else if (p.stage !== 'senior' && p.discipline < 100 && !needsCare(p) && rand(g) < 1 / 300) {
      p.whim = true;
      p.whimMin = 0;
      ev.push({ kind: 'whim' });
    }
  }

  // health
  let harm = false;
  if (p.hunger <= 0) {
    p.health -= 100 / (18 * 60);
    harm = true;
  }
  if (p.sick) {
    p.health -= 100 / (30 * 60);
    harm = true;
  }
  if (p.poop >= 3) {
    p.health -= 100 / (48 * 60);
    harm = true;
  }
  if (!harm) p.health = clamp(p.health + 100 / (6 * 60));
  if (p.health <= 0) {
    p.health = 0;
    end(g, p.sick && p.hunger > 0 ? 'krankheit' : 'hunger', ev);
    return;
  }

  // calls → care mistakes
  if (needsCare(p) || p.whim) {
    if (p.callMin === null) {
      p.callMin = 0;
      ev.push({ kind: 'call' });
    } else p.callMin++;
    if (needsCare(p) && !p.asleep && p.callMin % 60 === CALL_GRACE) {
      mistake(g, p.hunger <= 0 ? 'Hunger wurde nicht gestillt.' : 'War zu lange traurig.', ev);
    }
  } else p.callMin = null;

  // growing up
  const stageLen = STAGE_MIN[p.stage];
  if (stageLen !== undefined && p.stageMin >= stageLen && !p.asleep) evolve(g, ev);
  else if (p.stage === 'adult' && p.ageMin >= SENIOR_AT && !p.asleep) {
    p.stage = 'senior';
    p.stageMin = 0;
    ev.push({ kind: 'evolve', from: p.form, to: p.form });
    log(g, t, `${p.name} ist jetzt ein Senior.`);
    unlock(g, 'senior', ev);
  } else if (p.stage === 'senior' && p.ageMin >= p.lifespanMin && p.asleep) {
    end(g, 'alter', ev);
  }
}

/** Simulates up to `now` (at most 30 days). Returns the events (offline time included). */
export function advance(g: Game, now: number): GameEvent[] {
  const ev: GameEvent[] = [];
  if (now < g.lastTick) {
    g.lastTick = Math.floor(now / MIN) * MIN; // clock went backwards: no time travel
    return ev;
  }
  const max = 30 * DAY;
  let steps = Math.floor((now - g.lastTick) / MIN);
  if (steps > max) {
    g.lastTick += (steps - max) * MIN;
    steps = max;
  }
  for (let i = 0; i < steps; i++) {
    g.lastTick += MIN;
    if (!g.daycare) stepMinute(g, ev);
  }
  return ev;
}

/** Starts a new egg after the pet has gone. Old pets leave coins behind. */
export function startNextGeneration(g: Game, ev: GameEvent[]): void {
  const old = g.pet;
  const legacy = old.cause === 'alter' ? Math.floor(old.ageMin / DAY) * 5 : 0;
  g.pet = newPet(old.generation + 1);
  g.daycare = false;
  if (g.pet.generation >= 3) unlock(g, 'gen3', ev);
  if (legacy) earn(g, legacy, `Erbe von ${old.name}`, ev);
}

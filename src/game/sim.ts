/**
 * Real-time simulation in steps of one minute. Pure: all randomness comes from the seeded RNG in the state, so the
 * same save always plays out the same way (reloading the page does not re-roll sickness or poop).
 * Time the page was closed is caught up on the next start (at most 30 days).
 */
import {
  ACHIEVEMENT,
  BASE_WEIGHT,
  CALL_GRACE,
  CALL_REPEAT,
  DAY,
  DIRTY_POOP,
  DRAIN,
  FORM_IDS,
  ITEM,
  HARM,
  HARM_MAX,
  HUNGRY,
  FORMS,
  LIFESPAN_BASE,
  LIFESPAN_BONUS,
  LIGHT_GRACE,
  MAX_DOSES,
  MAX_POOP,
  NAME_IDEAS,
  MIN,
  OVERWEIGHT,
  SENIOR_AT,
  SLEEP,
  SLEEP_HARM,
  STAGE_MIN,
  STAGE_NAME,
  MORNING_MIN,
  MORNING_SLOW,
  WEIGHT_BURN,
  WEIGHT_BURN_FAST,
  WEIGHT_FAST,
  WHIM_CHANCE,
  WHIM_GUARANTEE,
  WHIM_MAX,
  DISCIPLINE_IGNORE,
  DISCIPLINE_PINO,
  DISCIPLINE_STELLA,
} from './rules.ts';
import type { EndCause, FormId, Game, GameEvent, Partner, Pet, Stage } from './types.ts';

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
  // UUID v4 format (the server stores pet ids as uuid)
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 3) | 8).toString(16);
  });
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
    snackLoad: 0,
    burnMin: 0,
    awakeMin: MORNING_MIN,
    needMin: -1,
    whims: 0,
    toyUsed: {},
    praisedAt: null,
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
    gamesToday: ['', 0],
    friendship: friendMap({}),
    mailSeen: [],
    savedAt: now,
  };
}

/** Fills fields added after the first release, so old saves keep working. */
export function normalize(raw: unknown, now: number): Game | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Partial<Game>;
  if (g.v !== 1 || !g.pet || typeof g.lastTick !== 'number') return null;
  // a pet must have a known form and stage, otherwise nothing can be drawn (hand-edited or damaged files)
  if (!isForm(g.pet.form) || !STAGES.includes(g.pet.stage as Stage)) return null;
  const base = newGame(now);
  const obj = <T>(v: T | undefined, d: T): T => (v && typeof v === 'object' && !Array.isArray(v) ? v : d);
  const arr = <T>(v: T[] | undefined, d: T[]): T[] => (Array.isArray(v) ? v : d);
  const pet = { ...newPet(g.pet.generation ?? 1), ...g.pet };
  if (typeof pet.praisedAt !== 'number' || !Number.isFinite(pet.praisedAt)) pet.praisedAt = null;
  const out = {
    ...base,
    ...g,
    pet,
    inventory: obj(g.inventory, base.inventory),
    owned: arr(g.owned, []),
    lexicon: arr(g.lexicon, base.lexicon).filter(isForm),
    achievements: arr(g.achievements, []),
    history: arr(g.history, []).filter((h) => h && isForm(h.form)),
    log: arr(g.log, []),
    stats: { ...base.stats, ...(g.stats ?? {}) },
    settings: { ...base.settings, ...(g.settings ?? {}) },
    friendship: friendMap(g.friendship),
    mailSeen: arr(g.mailSeen, []),
    visitRewards: Array.isArray(g.visitRewards) && g.visitRewards.length === 2 ? g.visitRewards : base.visitRewards,
    gamesToday: Array.isArray(g.gamesToday) && g.gamesToday.length === 2 ? g.gamesToday : base.gamesToday,
    hat: typeof g.hat === 'string' && ITEM[g.hat]?.kind === 'hat' ? g.hat : null,
    bg: typeof g.bg === 'string' && ITEM[g.bg]?.kind === 'bg' ? g.bg : null,
  } as Game & { push?: unknown; upload?: unknown };
  // the planned notices and the id of an upload belong to that very cloud save (see online/sync.ts), not to the game
  delete out.push;
  delete out.upload;
  return out;
}

// ---------- helpers ----------

const STAGES: Stage[] = ['egg', 'baby', 'child', 'teen', 'adult', 'senior', 'gone'];

function isForm(f: unknown): f is FormId {
  return typeof f === 'string' && (FORM_IDS as readonly string[]).includes(f);
}

/** Own value of a key (usernames like "constructor" or "__proto__" must not hit Object.prototype). */
export function ownNumber(o: Record<string, number>, k: string): number {
  const v = Object.prototype.hasOwnProperty.call(o, k) ? o[k] : 0;
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/** Sets an own property, also for keys like "__proto__". */
export function setOwn(o: Record<string, number>, k: string, v: number): void {
  Object.defineProperty(o, k, { value: v, writable: true, enumerable: true, configurable: true });
}

/** Friendship points as a prototype-free map with finite numbers only. */
function friendMap(raw: unknown): Record<string, number> {
  const m = Object.create(null) as Record<string, number>;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw)) if (typeof v === 'number' && Number.isFinite(v) && v > 0) setOwn(m, k, v);
  }
  return m;
}

export const hearts = (v: number) => Math.ceil(clamp(v) / 25);
export const isAlive = (p: Pet) => p.stage !== 'gone';
export const hatched = (p: Pet) => p.stage !== 'egg' && p.stage !== 'gone';

export function localDay(t: number): string {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Calendar arithmetic on a YYYY-MM-DD day (independent of time zones and daylight saving). */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function sleepTime(stage: Stage, t: number): boolean {
  const [from, to] = SLEEP[stage];
  if (from > 24) return false;
  const h = new Date(t).getHours();
  return from > to ? h >= from || h < to : h >= from && h < to;
}

/** True while the pet needs the player (hunger, happiness, a dirty floor, light at night). Whims are separate. */
export function needsCare(p: Pet): boolean {
  if (!hatched(p)) return false;
  if (p.asleep) return p.lightsOn;
  return p.hunger <= 0 || p.happy <= 0 || p.poop >= DIRTY_POOP;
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
      if (p.form === 'flitz' && m <= 1 && p.discipline >= DISCIPLINE_STELLA) return 'stella';
      if (m <= 3 && p.discipline >= DISCIPLINE_PINO) return 'pino';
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
  p.whims = 0;
  p.weight = Math.max(p.weight, BASE_WEIGHT[stage]);
  p.callMin = null;
  discover(g, to, ev);
  if (stage === 'baby') {
    ev.push({ kind: 'hatch' });
    // a little hungry (the Füttern icon lights up), so there is something to do right away – the first call for
    // food only comes when the stomach is empty (about 45 minutes later)
    p.hunger = HUNGRY;
    p.happy = 75;
    log(g, g.lastTick, 'Das Ei ist geschlüpft!'); // the name follows after the naming dialog (app.maybeName)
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

/** The pet's life here ends. `partner` only for cause 'hochzeit' (then a 'marry' event instead of 'gone'). */
export function end(g: Game, cause: EndCause, ev: GameEvent[], partner?: Partner): void {
  const p = g.pet;
  const at = g.lastTick;
  p.stage = 'gone';
  p.cause = cause === 'hochzeit' ? null : cause;
  p.endedAt = at;
  p.asleep = false;
  p.callMin = null;
  p.whim = false;
  p.sick = 0;
  g.history.unshift({ name: p.name, form: p.form, generation: p.generation, ageMin: p.ageMin, cause, endedAt: at, ...(partner ? { partner } : {}) });
  if (g.history.length > 50) g.history.length = 50;
  if (cause === 'hochzeit' && partner) {
    ev.push({ kind: 'marry', partner });
    log(g, at, `${p.name} und ${partner.petName} (von ${partner.username}) haben geheiratet und sind zusammen ausgezogen.`);
    unlock(g, 'hochzeit', ev);
    return;
  }
  ev.push({ kind: 'gone', cause });
  const text = {
    hunger: `${p.name} hatte zu lange Hunger und ist zu den Sternen gereist.`,
    krankheit: `${p.name} war zu lange krank und ist zu den Sternen gereist.`,
    alter: `${p.name} ist im hohen Alter zu den Sternen gereist.`,
    hochzeit: `${p.name} ist ausgezogen.`,
  }[cause];
  log(g, at, text);
  if (cause === 'alter') unlock(g, 'sterne', ev);
}

/** Medicine doses a new sickness needs (1..MAX_DOSES). */
function doses(p: Pet): number {
  let n = 1;
  if (p.stage === 'senior' || p.poop >= 3) n++;
  if (p.health < 30) n++;
  return Math.min(MAX_DOSES, n);
}

/** Makes the pet sick (no-op if it already is). */
export function fallSick(g: Game, ev: GameEvent[], why: string, n = doses(g.pet)): void {
  const p = g.pet;
  if (p.sick) return;
  p.sick = Math.min(MAX_DOSES, Math.max(1, n));
  ev.push({ kind: 'sick' });
  log(g, g.lastTick, `${p.name} ist krank geworden (${why}).`);
}

// ---------- one minute ----------

export function stepMinute(g: Game, ev: GameEvent[]): void {
  const p = g.pet;
  const t = g.lastTick;
  if (p.stage === 'gone') return;
  p.ageMin++;
  p.stageMin++;
  if (p.snackLoad > 0) p.snackLoad = Math.max(0, p.snackLoad - 1 / 60);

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
    p.awakeMin = 0;
    ev.push({ kind: 'wake' });
  }

  const drain = DRAIN[p.stage];
  if (p.asleep) {
    if (p.lightsOn) {
      p.lightMin++;
      if (p.lightMin === LIGHT_GRACE) mistake(g, 'Das Licht blieb beim Schlafen an.', ev);
    }
  } else {
    const dark = !p.lightsOn ? 1.5 : 1;
    const morning = p.awakeMin < MORNING_MIN ? MORNING_SLOW : 1;
    p.awakeMin++;
    p.hunger = clamp(p.hunger - (100 / drain.hunger) * morning);
    p.happy = clamp(p.happy - (100 / drain.happy) * dark * morning);

    // metabolism: above the base weight of the stage the pet slowly slims down again
    if (p.weight > BASE_WEIGHT[p.stage]) {
      if (++p.burnMin >= (p.weight > BASE_WEIGHT[p.stage] + WEIGHT_FAST ? WEIGHT_BURN_FAST : WEIGHT_BURN)) {
        p.burnMin = 0;
        p.weight = Math.max(BASE_WEIGHT[p.stage], p.weight - 1);
      }
    } else p.burnMin = 0;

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
        const why = p.poop >= 2 ? 'zu viele Häufchen' : p.weight > BASE_WEIGHT[p.stage] + OVERWEIGHT ? 'Übergewicht' : 'geschwächt';
        fallSick(g, ev, why);
      }
    }

    // whims: calls without need, answered by scolding. A whim waits for the player (up to WHIM_MAX); child and
    // teen get at least one per stage, so discipline can always be learned.
    if (p.whim) {
      p.whimMin++;
      if (p.whimMin >= WHIM_MAX) {
        p.whim = false;
        p.discipline = clamp(p.discipline - DISCIPLINE_IGNORE);
        log(g, t, `${p.name} hat sich von selbst beruhigt – aber nichts gelernt.`);
      }
    } else if (p.stage !== 'senior' && p.discipline < 100 && !needsCare(p) && !p.sick) {
      const len = STAGE_MIN[p.stage];
      const due = len !== undefined && p.stage !== 'baby' && p.whims === 0 && p.stageMin >= len * WHIM_GUARANTEE;
      if (due || rand(g) < WHIM_CHANCE) {
        p.whim = true;
        p.whimMin = 0;
        p.whims++;
        ev.push({ kind: 'whim' });
      }
    }
  }

  // health (asleep everything hurts only half as much: a night alone is never deadly on its own)
  // Several problems at once add up, but never faster than HARM_MAX: from full health a pet survives at least
  // 16 awake hours of total neglect (a forgotten evening plus the night is never the end).
  let harm = 0;
  if (p.hunger <= 0) harm += HARM.hunger;
  if (p.sick) harm += HARM.sick;
  if (p.poop >= DIRTY_POOP) harm += HARM.dirt;
  if (harm) p.health -= Math.min(harm, HARM_MAX) * (p.asleep ? SLEEP_HARM : 1);
  else p.health = clamp(p.health + 100 / (6 * 60));
  if (p.health <= 0) {
    p.health = 0;
    end(g, p.hunger <= 0 && !p.sick ? 'hunger' : 'krankheit', ev);
    return;
  }

  // calls → care mistakes
  if (needsCare(p) || p.whim) {
    if (p.callMin === null) {
      p.callMin = 0;
      ev.push({ kind: 'call' });
    } else p.callMin++;
  } else p.callMin = null;
  // a need counts from its own start (not from an earlier whim call)
  if (needsCare(p) && !p.asleep) {
    p.needMin++;
    // already calling because of a whim: still announce the real need (notification)
    if (p.needMin === 0 && !ev.some((e) => e.kind === 'call')) ev.push({ kind: 'call' });
    if (p.needMin % CALL_REPEAT === CALL_GRACE)
      mistake(g, p.hunger <= 0 ? 'Hunger wurde nicht gestillt.' : p.poop >= DIRTY_POOP ? 'Die Häufchen wurden nicht weggemacht.' : 'War zu lange traurig.', ev);
  } else if (!p.asleep) p.needMin = -1;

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
    // Clock went backwards (another device, time zone or manual change): wait until it passes lastTick again, so
    // no minute is simulated twice. Only a jump of more than two days (a wrong clock was fixed) is accepted.
    if (g.lastTick - now > 2 * DAY * MIN) g.lastTick = Math.floor(now / MIN) * MIN;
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

/**
 * Starts a new egg after the pet has gone (no-op while it is still there, so a double click cannot skip a
 * generation). Old pets leave coins behind; `wedding` = the egg of a marriage (see actions.marry).
 */
export function startNextGeneration(g: Game, ev: GameEvent[], wedding?: { parents: [string, string]; coins: number; discipline: number }): void {
  const old = g.pet;
  if (old.stage !== 'gone') return;
  const legacy = wedding ? wedding.coins : old.cause === 'alter' ? Math.floor(old.ageMin / DAY) * 5 : 0;
  g.pet = newPet(old.generation + 1);
  g.daycare = false;
  if (wedding) {
    g.pet.parents = wedding.parents;
    g.pet.discipline = wedding.discipline;
  }
  ev.push({ kind: 'egg', ...(wedding ? { parents: wedding.parents } : {}) });
  if (g.pet.generation >= 3) unlock(g, 'gen3', ev);
  if (legacy) earn(g, legacy, wedding ? `Hochzeitsgeschenk für das Ei von ${wedding.parents[0]} und ${wedding.parents[1]}` : `Erbe von ${old.name}`, ev);
}

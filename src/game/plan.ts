/**
 * What the pet will have to say: the texts of the notifications, and a look ahead. The simulation is deterministic, so
 * a copy of the game played forward tells when the pet will call if nobody comes. The cloud save carries this plan and
 * the server sends the notices when they are due (Web Push, also while the page is closed; see README).
 */
import { goneText, whimText } from './info.ts';
import { DAY, DIRTY_POOP, FORMS, MIN } from './rules.ts';
import { advance, stepMinute } from './sim.ts';
import type { Game, GameEvent, Pet } from './types.ts';

/** One upcoming notice: when (epoch ms) and its text. */
export interface Notice {
  t: number;
  b: string;
}

export const PLAN_MAX = 24;
export const PLAN_DAYS = 7;
/** Longest text the server accepts. */
export const NOTICE_LENGTH = 160;

/**
 * The one notification for the events of a minute (null = nothing worth a notification), most important first.
 * `p` is the pet after them. Used for the notifications of the open page and for the plan, so both say the same.
 */
export function noticeText(ev: GameEvent[], p: Pet): string | null {
  const text = notice(ev, p);
  if (text === null || text.length <= NOTICE_LENGTH) return text;
  // (only a hand-edited save has such a long name; half an emoji at the end would be no valid text for the database)
  return `${text.slice(0, NOTICE_LENGTH - 1).replace(/[\ud800-\udbff]$/, '')}…`;
}

function notice(ev: GameEvent[], p: Pet): string | null {
  const has = (k: GameEvent['kind']) => ev.some((e) => e.kind === k);
  if (has('gone')) return goneText(p);
  if (has('sick')) return `${p.name} ist krank!`;
  if (has('sleep') && p.lightsOn) return `${p.name} schläft – Licht aus!`;
  if (has('call')) {
    if (p.hunger <= 0) return `${p.name} hat Hunger!`;
    if (p.happy <= 0) return `${p.name} ist traurig.`;
    if (p.poop >= DIRTY_POOP) return `${p.name} braucht ein sauberes Zuhause.`;
  }
  if (has('hatch')) return 'Ein neues Haustier ist geschlüpft!';
  for (const e of ev) if (e.kind === 'evolve') return e.from === e.to ? `${p.name} ist jetzt ein Senior.` : `${p.name} hat sich zu ${FORMS[e.to].name} entwickelt!`;
  if (has('whim')) return whimText(p.name);
  return null;
}

/**
 * The notices of the next days if nobody looks after the pet: exactly what `advance` will bring, minute by minute, in
 * this device's time zone (bedtime). The game itself (and its random numbers) stays untouched.
 */
export function planNotices(game: Game, now: number): Notice[] {
  const g = JSON.parse(JSON.stringify(game)) as Game;
  const out: Notice[] = [];
  // up to now: not news any more. (A clock behind the game's waits until it has caught up, see advance.)
  advance(g, now);
  if (g.daycare) return out;
  const until = now + PLAN_DAYS * DAY * MIN;
  while (out.length < PLAN_MAX && g.pet.stage !== 'gone' && g.lastTick + MIN <= until) {
    g.lastTick += MIN;
    const ev: GameEvent[] = [];
    stepMinute(g, ev);
    const b = noticeText(ev, g.pet);
    if (b !== null) out.push({ t: g.lastTick, b });
  }
  return out;
}

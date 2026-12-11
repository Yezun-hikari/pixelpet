/** Read-only helpers for the display (status pages, panel, banner). Pure, no side effects. */
import { BASE_WEIGHT, DAY, FRIEND_LEVELS, HUNGRY, MARRIAGE_FRIENDSHIP, MARRY_STAGES, OVERWEIGHT, SNACK_REFUSE } from './rules.ts';
import { hatched, needsCare, ownNumber } from './sim.ts';
import type { EndCause, Game, HistoryEntry, Pet } from './types.ts';

/** Age in "years": one real day is one year (egg and baby time count, so a pet turns 1 on its first day). */
export const ageYears = (p: Pet): number => Math.floor(Math.max(0, p.ageMin) / DAY);

export const ageText = (p: Pet | { ageMin: number }): string => {
  const y = Math.floor(Math.max(0, p.ageMin) / DAY);
  return y < 1 ? 'unter 1 Jahr' : y === 1 ? '1 Jahr' : `${y} Jahre`;
};

/** Weight in grams (one weight unit = one gram). */
export const weightGrams = (p: Pet): number => Math.max(0, Math.round(p.weight));
export const weightText = (p: Pet): string => `${weightGrams(p)} g`;

export const overweight = (p: Pet): boolean => hatched(p) && p.weight > BASE_WEIGHT[p.stage] + OVERWEIGHT;

/** The call symbol should blink (needs care, a whim or sickness), not while in daycare. */
export const calling = (g: Game): boolean => !g.daycare && hatched(g.pet) && (needsCare(g.pet) || g.pet.whim || (g.pet.sick > 0 && !g.pet.asleep));

/** Short reason for the history / ancestor gallery. */
export const CAUSE_TEXT: Record<EndCause, string> = {
  hunger: 'Hunger',
  krankheit: 'Krankheit',
  alter: 'hohes Alter',
  hochzeit: 'Hochzeit',
};

/** One sentence for an ancestor: "Gen. 2: Lumi – 21 Jahre, hat Bobo (von alice) geheiratet". */
export function historyText(e: HistoryEntry): string {
  const why =
    e.cause === 'hochzeit'
      ? e.partner
        ? `hat ${e.partner.petName} (von ${e.partner.username}) geheiratet`
        : 'hat geheiratet'
      : e.cause === 'alter'
        ? 'im hohen Alter zu den Sternen gereist'
        : e.cause === 'hunger'
          ? 'zu lange hungrig'
          : 'zu lange krank';
  return `Gen. ${e.generation}: ${e.name} – ${ageText(e)}, ${why}`;
}

/** Sentence for the "gone" banner (names the pet, no pronoun). */
export function goneText(p: Pet): string {
  const n = p.name;
  return {
    hunger: `${n} hatte zu lange Hunger und ist zu den Sternen gereist.`,
    krankheit: `${n} war zu lange krank und ist zu den Sternen gereist.`,
    alter: `${n} hatte ein langes, schönes Leben und ist zu den Sternen gereist.`,
  }[p.cause ?? 'alter'];
}

/** The one hint for a whim (Laune): it ends by scolding in the Erziehen menu. */
export const whimText = (name: string): string => `${name} hat eine Laune – im Menü „Erziehen“ schimpfen hilft.`;

/** What the pet needs right now, most urgent first (one short German sentence). */
export function nextNeed(p: Pet, g?: Game): string {
  if (p.stage === 'gone') return `${p.name} ist nicht mehr da. Zeit für ein neues Ei.`;
  if (p.stage === 'egg') return 'Das Ei wird gleich schlüpfen.';
  if (g?.daycare) return `${p.name} ist in der Tagesstätte – die Zeit steht still.`;
  if (p.asleep) return p.lightsOn ? `${p.name} schläft – mach das Licht aus!` : `${p.name} schläft tief und fest.`;
  if (p.sick) return `${p.name} ist krank: Medizin geben (noch ${p.sick} ${p.sick === 1 ? 'Dosis' : 'Dosen'}).`;
  if (p.hunger <= 0) return `${p.name} hat großen Hunger – gib eine Mahlzeit!`;
  if (p.poop >= 2) return 'Hier muss dringend geputzt werden.';
  if (p.happy <= 0) return `${p.name} ist traurig – spiel mit ihm!`;
  if (p.whim) return whimText(p.name);
  if (!p.lightsOn) return `Es ist dunkel – mach das Licht an, sonst wird ${p.name} schneller traurig.`;
  if (p.poop) return 'Ein Häufchen wartet aufs Wegmachen.';
  if (p.hunger <= HUNGRY) return `${p.name} bekommt Hunger.`;
  if (p.happy <= 25) return `${p.name} langweilt sich.`;
  if (p.snackLoad >= SNACK_REFUSE - 1) return `${p.name} hat genug genascht.`;
  if (overweight(p)) return `${p.name} ist zu schwer – Spielen hält fit.`;
  if (p.health < 50) return `${p.name} ist geschwächt – Suppe und Ruhe tun gut.`;
  return `${p.name} ist rundum zufrieden.`;
}

// ---------- friendship ----------

export interface FriendLevel {
  level: number;
  name: string;
  points: number;
  /** Points needed for the next level (null at the top). */
  next: number | null;
}

export function friendLevel(points: number): FriendLevel {
  let level = 0;
  for (let i = 0; i < FRIEND_LEVELS.length; i++) if (points >= FRIEND_LEVELS[i].min) level = i;
  return { level, name: FRIEND_LEVELS[level].name, points, next: FRIEND_LEVELS[level + 1]?.min ?? null };
}

export const friendship = (g: Game, username: string): FriendLevel => friendLevel(ownNumber(g.friendship, username));

/** Why the own pet cannot marry right now (null = it could). */
export function ownMarriageBlock(g: Game): string | null {
  const p = g.pet;
  if (p.stage === 'gone' || p.stage === 'egg') return 'Du brauchst ein Haustier, das erwachsen ist.';
  if (!MARRY_STAGES.includes(p.stage)) return `${p.name} ist noch nicht erwachsen.`;
  if (g.daycare) return `${p.name} ist in der Tagesstätte.`;
  return null;
}

export const marriageFriendshipMissing = (g: Game, username: string): number =>
  Math.max(0, MARRIAGE_FRIENDSHIP - ownNumber(g.friendship, username));

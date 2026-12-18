import type { FormId, Stage } from './types.ts';

export const MIN = 60_000;
export const HOUR = 60;
export const DAY = 24 * HOUR;

/** Minutes a stage lasts before the next evolution (adult → senior and senior → end use the lifespan). */
export const STAGE_MIN: Partial<Record<Stage, number>> = {
  egg: 2,
  baby: 60,
  child: DAY,
  teen: 3 * DAY,
};
/** Adults become seniors at this age (minutes). */
export const SENIOR_AT = 14 * DAY;
/** Base lifespan; good care adds up to LIFESPAN_BONUS. */
export const LIFESPAN_BASE = 18 * DAY;
export const LIFESPAN_BONUS = 10 * DAY;

/** Minutes until hunger / happiness drop from full to empty while awake. */
export const DRAIN: Record<Stage, { hunger: number; happy: number }> = {
  egg: { hunger: Infinity, happy: Infinity },
  baby: { hunger: 3 * HOUR, happy: 2.5 * HOUR },
  child: { hunger: 6 * HOUR, happy: 5.5 * HOUR },
  teen: { hunger: 6 * HOUR, happy: 6 * HOUR },
  adult: { hunger: 7 * HOUR, happy: 6 * HOUR },
  senior: { hunger: 6 * HOUR, happy: 6 * HOUR },
  gone: { hunger: Infinity, happy: Infinity },
};

/** After waking up hunger and mood drop only this fast for MORNING_MIN minutes (time for school / work). */
export const MORNING_SLOW = 0.5;
export const MORNING_MIN = 3 * HOUR;

/** Sleep window in local time [from, to) hours. Babies nap from 20:00. */
export const SLEEP: Record<Stage, [number, number]> = {
  egg: [99, 99],
  baby: [99, 99], // the first hour after hatching: always awake
  child: [20, 7],
  teen: [21, 7],
  adult: [22, 7],
  senior: [21, 8],
  gone: [99, 99],
};

export const BASE_WEIGHT: Record<Stage, number> = {
  egg: 0,
  baby: 5,
  child: 10,
  teen: 20,
  adult: 30,
  senior: 30,
  gone: 0,
};
export const OVERWEIGHT = 20;

/** An unanswered call becomes a care mistake after this many minutes … */
export const CALL_GRACE = 15;
/** … and again every CALL_REPEAT minutes while it stays unanswered (a school morning costs one mistake, not five). */
export const CALL_REPEAT = 3 * HOUR;
/** Lights left on while asleep become a care mistake after this many minutes. */
export const LIGHT_GRACE = 90;
/** From this many poops the floor is dirty: it hurts health (HARM.dirt) and the pet calls like it does when hungry. */
export const DIRTY_POOP = 3;
/** Hunger at or below this is shown as a need (Füttern icon, "bekommt Hunger"); a new baby hatches with it. */
export const HUNGRY = 25;
/** Health lost per minute (100 = all) from an empty stomach, sickness and a dirty floor (DIRTY_POOP); together at most HARM_MAX. */
export const HARM = { hunger: 100 / (24 * HOUR), sick: 100 / (36 * HOUR), dirt: 100 / (72 * HOUR) };
export const HARM_MAX = 100 / (16 * HOUR);
/** Harm to health while asleep, relative to awake (nothing drains at night, but sickness still hurts a little). */
export const SLEEP_HARM = 0.5;
/** Recent snacks (decaying by one per hour) from which the pet refuses more / may get a stomach ache. */
export const SNACK_ACHE = 4;
export const SNACK_REFUSE = 6;
/** Awake minutes per gram of weight lost by itself while above the base weight of the stage … */
export const WEIGHT_BURN = 150;
/** … and while more than WEIGHT_FAST grams above it (so steady feeding settles near base + WEIGHT_FAST). */
export const WEIGHT_BURN_FAST = 60;
export const WEIGHT_FAST = 10;

// ---------- discipline ----------

/** Chance per awake minute of a whim (≈ 3–4 per day while discipline < 100); a whim waits up to WHIM_MAX minutes for an answer. */
export const WHIM_CHANCE = 1 / 240;
export const WHIM_MAX = 3 * HOUR;
/** Discipline: + for scolding a whim, − for ignoring it until it passes, − for praising it. */
export const DISCIPLINE_SCOLD = 25;
export const DISCIPLINE_IGNORE = 5;
/** Praise without a whim lifts the mood only once per this many minutes (otherwise it would replace playing). */
export const PRAISE_COOLDOWN = HOUR;
/** Discipline needed for the best adult forms (Stella also needs Flitz and at most one mistake as a teen). */
export const DISCIPLINE_STELLA = 75;
export const DISCIPLINE_PINO = 40;
/** Child and teen get at least one whim per stage, at the latest after this share of the stage. */
export const WHIM_GUARANTEE = 0.5;

// ---------- minigames ----------

/** Games per local day that count for the secret form Sprinti (so it needs several days). The statistics count every game. */
export const GAMES_COUNTED = 20;
/** Highest coin reward of a single game. */
export const GAME_MAX_COINS = 30;

/**
 * The coins a minigame pays for a raw amount: whole, not negative, at most GAME_MAX_COINS. The result screen shows
 * this and playResult credits this – every game, with no daily limit – so the shown and the paid amount are the same.
 */
export function gameCoins(raw: number): number {
  return raw > 0 ? Math.min(GAME_MAX_COINS, Math.floor(raw)) : 0;
}
/** Wohin? and Hoch/Tief: 2 coins per right answer (5 rounds: 0–10). */
export const roundCoins = (right: number): number => gameCoins(right * 2);
/** Sternenfang: 1 coin per star caught (endless). */
export const starCoins = (stars: number): number => gameCoins(stars);
/** Hüpfen (endless): 1 coin per obstacle passed. */
export const jumpCoins = (score: number): number => gameCoins(score);

/** Most medicine doses a sickness can need. */
export const MAX_DOSES = 3;
export const MAX_POOP = 4;
export const DAILY_BONUS = 10;
/** Coins for the first visit of the day at a pet, for at most VISIT_REWARDS_PER_DAY visits a day. */
export const VISIT_COINS = 5;
export const VISIT_REWARDS_PER_DAY = 10;
/** Coins for a duel with a friend: win, draw, loss – for the first DUEL_REWARDS_PER_DAY duels per day and friend. */
export const DUEL_COINS = { win: 8, draw: 5, lose: 3 } as const;
export const DUEL_REWARDS_PER_DAY = 3;
export const DUEL_MAX_COINS = 8;

export interface FormInfo {
  name: string;
  stage: Stage;
  hint: string;
}

/** All forms, in lexicon order. */
export const FORMS: Record<FormId, FormInfo> = {
  egg: { name: 'Ei', stage: 'egg', hint: 'Jedes Leben beginnt hier.' },
  pip: { name: 'Pip', stage: 'baby', hint: 'Frisch geschlüpft.' },
  kiko: { name: 'Kiko', stage: 'child', hint: 'Ein gut umsorgtes Baby.' },
  mopsi: { name: 'Mopsi', stage: 'child', hint: 'Ein Baby, das öfter warten musste.' },
  flitz: { name: 'Flitz', stage: 'teen', hint: 'Ein gut umsorgtes Kind.' },
  grummel: { name: 'Grummel', stage: 'teen', hint: 'Ein Kind mit ein paar Pflegefehlern.' },
  stella: { name: 'Stella', stage: 'adult', hint: 'Als Flitz fast keine Fehler und gut erzogen (Disziplin ab 75 %).' },
  pino: { name: 'Pino', stage: 'adult', hint: 'Wenige Fehler und ordentlich erzogen (Disziplin ab 40 %).' },
  blubb: { name: 'Blubb', stage: 'adult', hint: 'Ganz normal aufgewachsen.' },
  knurz: { name: 'Knurz', stage: 'adult', hint: 'Viele Pflegefehler.' },
  schlumpi: { name: 'Schlumpi', stage: 'adult', hint: 'Sehr viele Pflegefehler.' },
  sprinti: { name: 'Sprinti', stage: 'adult', hint: 'Geheim: als Teenager jeden Tag sehr viel gespielt (60 Spiele, höchstens 20 am Tag zählen).' },
  mampf: { name: 'Mampf', stage: 'adult', hint: 'Geheim: als Teenager sehr viele Snacks (50).' },
};
export const FORM_IDS = Object.keys(FORMS) as FormId[];

export const STAGE_NAME: Record<Stage, string> = {
  egg: 'Ei',
  baby: 'Baby',
  child: 'Kind',
  teen: 'Teenager',
  adult: 'Erwachsen',
  senior: 'Senior',
  gone: 'Sternenreise',
};

// ---------- items ----------

export type ItemKind = 'food' | 'toy' | 'hat' | 'bg';

export interface Item {
  id: string;
  kind: ItemKind;
  name: string;
  price: number;
  desc: string;
  /** food: stat changes */
  hunger?: number;
  happy?: number;
  health?: number;
  weight?: number;
  /** toy: cooldown in minutes */
  cooldown?: number;
}

export const ITEMS: Item[] = [
  { id: 'apfel', kind: 'food', name: 'Apfel', price: 10, desc: 'Sättigt ein wenig, ohne dick zu machen.', hunger: 15, happy: 5, weight: 0 },
  { id: 'eis', kind: 'food', name: 'Eis', price: 15, desc: 'Sehr lecker. Macht froh – und rund.', hunger: 5, happy: 35, weight: 2 },
  { id: 'suppe', kind: 'food', name: 'Suppe', price: 20, desc: 'Warm und gesund. Stärkt die Gesundheit.', hunger: 30, happy: 0, health: 15, weight: 1 },
  { id: 'kuchen', kind: 'food', name: 'Kuchen', price: 25, desc: 'Für besondere Tage.', hunger: 15, happy: 50, weight: 3 },
  { id: 'sushi', kind: 'food', name: 'Sushi', price: 30, desc: 'Macht richtig satt.', hunger: 55, happy: 10, weight: 1 },
  { id: 'ball', kind: 'toy', name: 'Ball', price: 150, desc: 'Spielzeug: macht froh und hält fit. Einmal pro Stunde.', happy: 30, weight: -1, cooldown: 60 },
  { id: 'kreisel', kind: 'toy', name: 'Kreisel', price: 250, desc: 'Spielzeug: dreht sich und dreht sich. Alle 30 Minuten.', happy: 25, cooldown: 30 },
  { id: 'teddy', kind: 'toy', name: 'Teddy', price: 400, desc: 'Spielzeug: zum Kuscheln. Alle 2 Stunden, sehr viel Freude.', happy: 50, cooldown: 120 },
  { id: 'trampolin', kind: 'toy', name: 'Trampolin', price: 1200, desc: 'Spielzeug: hüpfen macht froh und schlank. Alle 90 Minuten.', happy: 40, weight: -2, cooldown: 90 },
  { id: 'schleife', kind: 'hat', name: 'Schleife', price: 150, desc: 'Ein hübsches Accessoire.' },
  { id: 'blume', kind: 'hat', name: 'Blume', price: 250, desc: 'Duftet nach Frühling.' },
  { id: 'muetze', kind: 'hat', name: 'Mütze', price: 300, desc: 'Warm für den Winter.' },
  { id: 'zylinder', kind: 'hat', name: 'Zylinder', price: 500, desc: 'Sehr vornehm.' },
  { id: 'krone', kind: 'hat', name: 'Krone', price: 800, desc: 'Für Königinnen und Könige.' },
  { id: 'diadem', kind: 'hat', name: 'Diadem', price: 1800, desc: 'Funkelt bei jedem Schritt.' },
  { id: 'punkte', kind: 'bg', name: 'Punkte', price: 150, desc: 'Hintergrund mit Tupfen.' },
  { id: 'sterne', kind: 'bg', name: 'Sternenhimmel', price: 300, desc: 'Hintergrund mit Sternen.' },
  { id: 'wiese', kind: 'bg', name: 'Wiese', price: 400, desc: 'Hintergrund mit Gras und Blumen.' },
  { id: 'wellen', kind: 'bg', name: 'Strand', price: 400, desc: 'Hintergrund am Meer mit Sand und Wellen.' },
  { id: 'schloss', kind: 'bg', name: 'Schloss', price: 2200, desc: 'Ein eigenes Schloss mit Türmen und Fahnen.' },
];
export const ITEM = Object.fromEntries(ITEMS.map((i) => [i.id, i])) as Record<string, Item>;

/** Items that may be sent as gifts (must match the database check in the migration). */
export const GIFT_ITEMS = ['apfel', 'eis', 'suppe', 'kuchen', 'sushi'];

export const MEAL = { hunger: 25, happy: 0, weight: 1 };
// ---------- friends & marriage ----------

/** Friendship points: own first visit of the day, a received visit, a sent or received gift each give one. */
export const FRIEND_LEVELS: { min: number; name: string }[] = [
  { min: 0, name: 'Bekannte' },
  { min: 3, name: 'Freunde' },
  { min: 8, name: 'Gute Freunde' },
  { min: 15, name: 'Beste Freunde' },
];
/** Points needed before two pets may marry. */
export const MARRIAGE_FRIENDSHIP = 3;
/** Stages that may marry. */
export const MARRY_STAGES: Stage[] = ['adult', 'senior'];
/** A proposal is valid this many days (the server uses the same). */
export const PROPOSAL_DAYS = 7;
/** Wedding gift for the new egg: coins (plus 5 per year of age) and a head start in discipline. */
export const MARRIAGE_COINS = 30;
export const MARRIAGE_DISCIPLINE = 20;
export const SNACK = { hunger: 5, happy: 20, weight: 2 };

// ---------- achievements ----------

export interface Achievement {
  id: string;
  name: string;
  desc: string;
  reward: number;
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'schluepfen', name: 'Hallo Welt', desc: 'Ein Ei ist geschlüpft.', reward: 10 },
  { id: 'kind', name: 'Erste Schritte', desc: 'Ein Haustier ist zum Kind geworden.', reward: 10 },
  { id: 'teen', name: 'Wilde Jahre', desc: 'Ein Haustier ist Teenager geworden.', reward: 20 },
  { id: 'erwachsen', name: 'Groß geworden', desc: 'Ein Haustier ist erwachsen geworden.', reward: 40 },
  { id: 'senior', name: 'Weise', desc: 'Ein Haustier ist Senior geworden.', reward: 80 },
  { id: 'sterne', name: 'Ein volles Leben', desc: 'Ein Haustier ist im hohen Alter zu den Sternen gereist.', reward: 100 },
  { id: 'perfekt', name: 'Perfekte Pflege', desc: 'Stella aufgezogen.', reward: 100 },
  { id: 'gen3', name: 'Familienchronik', desc: 'Die dritte Generation erreicht.', reward: 50 },
  { id: 'lexikon6', name: 'Sammler', desc: '6 Formen im Lexikon.', reward: 50 },
  { id: 'lexikon13', name: 'Alle gefunden', desc: 'Alle Formen im Lexikon.', reward: 300 },
  { id: 'putz100', name: 'Blitzblank', desc: '100 Mal saubergemacht.', reward: 50 },
  { id: 'spiel50', name: 'Spielkind', desc: '50 Spiele gewonnen.', reward: 50 },
  { id: 'reich', name: 'Sparschwein', desc: '500 Münzen auf einmal besessen.', reward: 50 },
  { id: 'freund', name: 'Gesellig', desc: 'Die erste Freundschaft geschlossen.', reward: 20 },
  { id: 'besuch', name: 'Auf Besuch', desc: 'Zum ersten Mal ein anderes Haustier besucht.', reward: 20 },
  { id: 'geschenk', name: 'Großzügig', desc: 'Das erste Geschenk verschickt.', reward: 20 },
  { id: 'treue7', name: 'Treue Seele', desc: '7 Tage in Folge vorbeigeschaut.', reward: 70 },
  { id: 'hochzeit', name: 'Für immer', desc: 'Zwei Haustiere haben geheiratet und sind zusammen ausgezogen.', reward: 50 },
  { id: 'bestefreunde', name: 'Beste Freunde', desc: 'Mit einem Freund die höchste Freundschaftsstufe erreicht.', reward: 40 },
];
export const ACHIEVEMENT = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a])) as Record<string, Achievement>;

/** Pet names: letters, digits, umlauts, space, _ and -, 3..16 characters (same rule as the server). */
export const PET_NAME_RE = /^[A-Za-z0-9äöüÄÖÜß_\- ]{3,16}$/;
export const NAME_IDEAS = ['Bobo', 'Lumi', 'Kiki', 'Momo', 'Pepe', 'Nala', 'Tofu', 'Mochi', 'Fips', 'Rubi', 'Zuzu', 'Olli', 'Pünktchen', 'Krümel', 'Wolke'];

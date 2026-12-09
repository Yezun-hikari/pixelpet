/** Game state. Everything is plain JSON (localStorage + cloud save). Times are epoch milliseconds. */

export type Stage = 'egg' | 'baby' | 'child' | 'teen' | 'adult' | 'senior' | 'gone';

export type FormId =
  | 'egg'
  | 'pip'
  | 'kiko'
  | 'mopsi'
  | 'flitz'
  | 'grummel'
  | 'stella'
  | 'pino'
  | 'blubb'
  | 'knurz'
  | 'schlumpi'
  | 'sprinti'
  | 'mampf';

export type EndCause = 'hunger' | 'krankheit' | 'alter';

export interface Pet {
  /** Random id, new for every egg. */
  id: string;
  name: string;
  /** The player confirmed the name (asked once after hatching). */
  named?: boolean;
  generation: number;
  stage: Stage;
  form: FormId;
  /** Minutes lived (without daycare), egg time included. */
  ageMin: number;
  /** Minutes in the current stage. */
  stageMin: number;
  /** Total lifetime in minutes, fixed at hatching and adjusted by care. */
  lifespanMin: number;

  // 0..100
  hunger: number;
  happy: number;
  health: number;
  discipline: number;
  weight: number;

  poop: number;
  /** Minutes until the next poop. */
  poopIn: number;
  /** Medicine doses still needed (0 = healthy). */
  sick: number;

  asleep: boolean;
  lightsOn: boolean;
  /** Minutes the lights stayed on while asleep tonight. */
  lightMin: number;

  /** Minutes of the current unanswered call (null = not calling). */
  callMin: number | null;
  /** Pet calls without need ("Laune"): scolding helps. */
  whim: boolean;
  whimMin: number;

  /** Care mistakes in the current stage / over the whole life. */
  mistakes: number;
  totalMistakes: number;
  /** Counters of the current stage for secret evolutions. */
  snacks: number;
  games: number;

  /** Toy id → sim time (ms) of the last use (cooldown). */
  toyUsed: Record<string, number>;
  cause: EndCause | null;
  endedAt: number | null;
}

export interface HistoryEntry {
  name: string;
  form: FormId;
  generation: number;
  ageMin: number;
  cause: EndCause;
  endedAt: number;
}

export interface LogEntry {
  t: number;
  text: string;
}

export interface Stats {
  meals: number;
  snacks: number;
  cleaned: number;
  healed: number;
  gamesPlayed: number;
  gamesWon: number;
  coinsEarned: number;
  visits: number;
  giftsSent: number;
  giftsReceived: number;
}

export interface Settings {
  sound: boolean;
  notify: boolean;
  /** Show the pet on the public leaderboard / to friends (registered accounts only). */
  listed: boolean;
}

export interface Game {
  v: 1;
  pet: Pet;
  coins: number;
  /** Consumable items (food) → count. */
  inventory: Record<string, number>;
  /** Owned permanent items (toys, hats, backgrounds). */
  owned: string[];
  hat: string | null;
  bg: string | null;
  /** Discovered forms (across generations). */
  lexicon: FormId[];
  achievements: string[];
  history: HistoryEntry[];
  log: LogEntry[];
  stats: Stats;
  settings: Settings;
  /** Simulation clock: the last minute that was simulated. */
  lastTick: number;
  rng: number;
  /** Daycare: time stands still for the pet. */
  daycare: boolean;
  /** Local date (YYYY-MM-DD) of the last daily bonus. */
  bonusDay: string;
  bonusStreak: number;
  /** Visit rewards collected today: [date, count]. */
  visitRewards: [string, number];
  /** Bumped on every change, for the cloud save. */
  savedAt: number;
}

/** Things that happened during simulation or actions, for animations, sounds and the log. */
export type GameEvent =
  | { kind: 'hatch' }
  | { kind: 'evolve'; from: FormId; to: FormId }
  | { kind: 'sleep' }
  | { kind: 'wake' }
  | { kind: 'poop' }
  | { kind: 'sick' }
  | { kind: 'call' }
  | { kind: 'mistake'; why: string }
  | { kind: 'whim' }
  | { kind: 'gone'; cause: EndCause }
  | { kind: 'eat'; item: string }
  | { kind: 'refuse'; why: string }
  | { kind: 'happy' }
  | { kind: 'sad' }
  | { kind: 'clean' }
  | { kind: 'heal' }
  | { kind: 'achievement'; id: string }
  | { kind: 'coins'; amount: number; why: string };

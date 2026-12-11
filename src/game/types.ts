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

/** Why a pet's life on this device ended. 'hochzeit' = moved out with a partner (online marriage). */
export type EndCause = 'hunger' | 'krankheit' | 'alter' | 'hochzeit';
/** Causes that leave the pet on screen as 'gone' (after a marriage the new egg follows right away). */
export type DeathCause = Exclude<EndCause, 'hochzeit'>;

/** The other half of a marriage, as stored with the pet / in the history. */
export interface Partner {
  username: string;
  petName: string;
  form: FormId;
}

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

  /** Snacks eaten recently (decays by one per hour): too many at once upset the stomach. */
  snackLoad: number;
  /** Awake minutes since the weight last went down by itself (metabolism). */
  burnMin: number;
  /** Awake minutes since the pet woke up (the first hours are calmer). */
  awakeMin: number;
  /** Awake minutes the current need (hunger, sadness) is unanswered (-1 = none); mistakes count from here. */
  needMin: number;
  /** Whims in the current stage (child and teen get at least one). */
  whims: number;

  /** Toy id → sim time (ms) of the last use (cooldown). */
  toyUsed: Record<string, number>;
  /** Sim time (ms) of the last praise without a whim that lifted the mood (null = never; see PRAISE_COOLDOWN). */
  praisedAt: number | null;
  cause: DeathCause | null;
  endedAt: number | null;
  /** Names of the parents, when the egg came from a marriage. */
  parents?: [string, string];
}

export interface HistoryEntry {
  name: string;
  form: FormId;
  generation: number;
  ageMin: number;
  cause: EndCause;
  endedAt: number;
  /** Marriage: who the pet moved out with. */
  partner?: Partner;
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
  /** Minigames played today: [date, count] (rewards and counters drop after a few). */
  gamesToday: [string, number];
  /** Friendship points per friend's username (visits and gifts in both directions). */
  friendship: Record<string, number>;
  /** Ids of mailbox deliveries (gifts, visits, marriages) already applied – never twice (see online/sync.ts). */
  mailSeen: string[];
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
  | { kind: 'marry'; partner: Partner }
  | { kind: 'egg'; parents?: [string, string] }
  | { kind: 'info'; text: string }
  | { kind: 'eat'; item: string }
  | { kind: 'refuse'; why: string }
  | { kind: 'happy' }
  | { kind: 'sad' }
  | { kind: 'clean' }
  | { kind: 'heal' }
  | { kind: 'achievement'; id: string }
  | { kind: 'coins'; amount: number; why: string };

/** Player actions. Each mutates the game and returns events for the UI (animation, sound, message). */
import {
  DAILY_BONUS,
  DAY,
  DISCIPLINE_SCOLD,
  DUEL_MAX_COINS,
  FRIEND_LEVELS,
  GAME_MAX_COINS,
  GAMES_COUNTED,
  GAMES_FULL_REWARD,
  ITEM,
  MARRIAGE_COINS,
  MARRIAGE_DISCIPLINE,
  MARRY_STAGES,
  MEAL,
  MIN,
  PET_NAME_RE,
  PRAISE_COOLDOWN,
  SNACK,
  SNACK_ACHE,
  SNACK_REFUSE,
  VISIT_REWARDS_PER_DAY,
} from './rules.ts';
import { whimText } from './info.ts';
import { addDays, clamp, earn, end, fallSick, hatched, localDay, log, ownNumber, rand, setOwn, startNextGeneration, unlock } from './sim.ts';
import type { Game, GameEvent, Partner } from './types.ts';

function touch(g: Game): void {
  g.savedAt = Date.now();
}

function canInteract(g: Game, ev: GameEvent[]): boolean {
  const p = g.pet;
  if (!hatched(p)) {
    ev.push({ kind: 'refuse', why: p.stage === 'egg' ? 'Das Ei muss erst schlüpfen.' : 'Hier ist niemand mehr.' });
    return false;
  }
  if (g.daycare) {
    ev.push({ kind: 'refuse', why: `${p.name} ist in der Tagesstätte.` });
    return false;
  }
  return true;
}

function awake(g: Game, ev: GameEvent[]): boolean {
  if (g.pet.asleep) {
    ev.push({ kind: 'refuse', why: `${g.pet.name} schläft.` });
    return false;
  }
  return true;
}

export type Food = 'meal' | 'snack' | string;

export function feed(g: Game, food: Food): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  if (!canInteract(g, ev) || !awake(g, ev)) return ev;
  if (p.sick && food !== 'suppe') {
    ev.push({ kind: 'refuse', why: `${p.name} ist krank und mag nichts essen – Medizin geben hilft, oder Suppe.` });
    return ev;
  }
  if (p.whim && food === 'meal') {
    ev.push({ kind: 'refuse', why: whimText(p.name) });
    return ev;
  }
  const item = food === 'meal' || food === 'snack' ? null : ITEM[food];
  const sweet = food === 'snack' || (!!item && (item.happy ?? 0) > (item.hunger ?? 0));
  if (sweet && p.snackLoad >= SNACK_REFUSE) {
    ev.push({ kind: 'refuse', why: `${p.name} hat genug genascht und dreht sich weg.` });
    return ev;
  }
  let fx: { hunger?: number; happy?: number; health?: number; weight?: number };
  if (food === 'meal') {
    if (p.hunger >= 100) {
      ev.push({ kind: 'refuse', why: `${p.name} ist schon satt.` });
      return ev;
    }
    fx = MEAL;
    g.stats.meals++;
  } else if (food === 'snack') {
    fx = SNACK;
    g.stats.snacks++;
  } else {
    if (!item || item.kind !== 'food' || !(g.inventory[food] > 0)) {
      ev.push({ kind: 'refuse', why: 'Davon ist nichts mehr da.' });
      return ev;
    }
    g.inventory[food]--;
    if (!g.inventory[food]) delete g.inventory[food];
    fx = item;
    // shop food counts in the statistics too: sweets as snacks, the rest as meals
    if (sweet) g.stats.snacks++;
    else g.stats.meals++;
  }
  if (sweet) {
    p.snacks++;
    p.snackLoad++;
  }
  p.hunger = clamp(p.hunger + (fx.hunger ?? 0));
  p.happy = clamp(p.happy + (fx.happy ?? 0));
  p.health = clamp(p.health + (fx.health ?? 0));
  p.weight = Math.max(1, p.weight + (fx.weight ?? 0));
  if (food === 'suppe' && p.sick) {
    p.sick = Math.max(0, p.sick - 1);
    if (!p.sick) {
      g.stats.healed++;
      ev.push({ kind: 'heal' });
    }
  }
  ev.push({ kind: 'eat', item: food });
  // too many sweets in a short time: stomach ache
  if (sweet && p.snackLoad >= SNACK_ACHE && !p.sick && rand(g) < 0.35) fallSick(g, ev, 'Bauchweh vom Naschen', 1);
  touch(g);
  return ev;
}

export function clean(g: Game): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  if (!canInteract(g, ev)) return ev;
  if (!p.poop) {
    ev.push({ kind: 'refuse', why: 'Es ist schon alles sauber.' });
    return ev;
  }
  g.stats.cleaned += p.poop;
  p.poop = 0;
  ev.push({ kind: 'clean' });
  if (g.stats.cleaned >= 100) unlock(g, 'putz100', ev);
  touch(g);
  return ev;
}

export function medicine(g: Game): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  if (!canInteract(g, ev)) return ev;
  if (!p.sick) {
    p.happy = clamp(p.happy - 5);
    ev.push({ kind: 'refuse', why: `${p.name} ist gesund und mag keine Medizin.` });
    touch(g);
    return ev;
  }
  p.sick--;
  if (!p.sick) {
    g.stats.healed++;
    ev.push({ kind: 'heal' });
    log(g, Date.now(), `${p.name} ist wieder gesund.`);
  } else ev.push({ kind: 'info', text: `Das hilft schon. Noch ${p.sick} ${p.sick === 1 ? 'Dosis' : 'Dosen'} nötig.` });
  touch(g);
  return ev;
}

export function toggleLight(g: Game): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  if (!canInteract(g, ev)) return ev;
  p.lightsOn = !p.lightsOn;
  touch(g);
  return ev;
}

export function scold(g: Game): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  if (!canInteract(g, ev) || !awake(g, ev)) return ev;
  if (p.whim) {
    p.whim = false;
    p.discipline = clamp(p.discipline + DISCIPLINE_SCOLD);
    ev.push({ kind: 'happy' });
    ev.push({ kind: 'info', text: `${p.name} hat verstanden! Disziplin ${Math.round(p.discipline)} %` });
    log(g, Date.now(), `${p.name} hat sich benommen. Disziplin: ${Math.round(p.discipline)} %`);
  } else {
    p.happy = clamp(p.happy - 15);
    ev.push({ kind: 'sad' });
    ev.push({ kind: 'refuse', why: `${p.name} hat nichts angestellt und ist jetzt traurig.` });
  }
  touch(g);
  return ev;
}

export function praise(g: Game): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  if (!canInteract(g, ev) || !awake(g, ev)) return ev;
  if (p.whim) {
    // praising a tantrum spoils the pet
    p.whim = false;
    p.discipline = clamp(p.discipline - 10);
    p.happy = clamp(p.happy + 10);
    ev.push({ kind: 'refuse', why: `${p.name} freut sich – aber lernt so nichts.` });
  } else {
    // without a whim praise lifts the mood only once per PRAISE_COOLDOWN (a clock set back does not block it)
    const t = g.lastTick;
    const last = p.praisedAt;
    if (last !== null && t >= last && t - last < PRAISE_COOLDOWN * MIN) {
      ev.push({ kind: 'info', text: `${p.name} freut sich, aber gerade gibt es nichts zu loben.` });
      return ev;
    }
    p.praisedAt = t;
    p.happy = clamp(p.happy + 5);
    ev.push({ kind: 'happy' });
    ev.push({ kind: 'info', text: `${p.name} freut sich.` });
  }
  touch(g);
  return ev;
}

/**
 * Result of a minigame. Only the first GAMES_FULL_REWARD games of a day pay the full coins (then 1 coin), and only
 * the first GAMES_COUNTED count for the secret form Sprinti – so it takes several days. The statistics (games played
 * and won) and the spiel50 achievement count every game.
 */
export function playResult(g: Game, won: boolean, coins: number): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  const today = localDay(g.lastTick);
  if (g.gamesToday[0] !== today) g.gamesToday = [today, 0];
  const n = ++g.gamesToday[1];
  p.happy = clamp(p.happy + (won ? 25 : 10));
  p.hunger = clamp(p.hunger - 5);
  p.weight = Math.max(1, p.weight - 1);
  g.stats.gamesPlayed++;
  if (won) {
    g.stats.gamesWon++;
    if (g.stats.gamesWon >= 50) unlock(g, 'spiel50', ev);
  }
  if (n <= GAMES_COUNTED) p.games++;
  const pay = Math.max(0, Math.min(GAME_MAX_COINS, Math.floor(coins)));
  coins = n <= GAMES_FULL_REWARD ? pay : Math.min(pay, 1);
  if (n === GAMES_FULL_REWARD + 1) ev.push({ kind: 'info', text: `${p.name} ist schon ganz erschöpft vom Spielen – heute gibt es nur noch 1 Münze pro Spiel.` });
  earn(g, coins, won ? 'Spiel gewonnen' : 'Spiel', ev);
  ev.push({ kind: won ? 'happy' : 'sad' });
  touch(g);
  return ev;
}

export function canPlay(g: Game): GameEvent[] {
  const ev: GameEvent[] = [];
  if (!canInteract(g, ev) || !awake(g, ev)) return ev;
  if (g.pet.sick) ev.push({ kind: 'refuse', why: `${g.pet.name} ist krank und mag nicht spielen.` });
  else if (g.pet.hunger <= 0) ev.push({ kind: 'refuse', why: `${g.pet.name} hat zu großen Hunger zum Spielen.` });
  else if (g.pet.whim) ev.push({ kind: 'refuse', why: whimText(g.pet.name) });
  return ev;
}

export function useToy(g: Game, id: string, now: number): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  const item = ITEM[id];
  if (!item || item.kind !== 'toy' || !g.owned.includes(id)) return ev;
  if (!canInteract(g, ev) || !awake(g, ev)) return ev;
  const left = (p.toyUsed[id] ?? 0) + (item.cooldown ?? 60) * 60_000 - now;
  if (left > 0) {
    ev.push({ kind: 'refuse', why: `${item.name} geht erst wieder in ${Math.ceil(left / 60_000)} Min.` });
    return ev;
  }
  p.toyUsed[id] = now;
  p.happy = clamp(p.happy + (item.happy ?? 0));
  p.weight = Math.max(1, p.weight + (item.weight ?? 0));
  ev.push({ kind: 'happy' });
  ev.push({ kind: 'info', text: `${p.name} spielt mit dem ${item.name}.` });
  touch(g);
  return ev;
}

export function buy(g: Game, id: string): GameEvent[] {
  const ev: GameEvent[] = [];
  const item = ITEM[id];
  if (!item) return ev;
  if (item.kind !== 'food' && g.owned.includes(id)) {
    ev.push({ kind: 'refuse', why: 'Hast du schon.' });
    return ev;
  }
  if (g.coins < item.price) {
    ev.push({ kind: 'refuse', why: `Zu wenig Münzen (${item.price} nötig).` });
    return ev;
  }
  g.coins -= item.price;
  if (item.kind === 'food') g.inventory[id] = (g.inventory[id] ?? 0) + 1;
  else {
    g.owned.push(id);
    if (item.kind === 'hat') g.hat = id;
    if (item.kind === 'bg') g.bg = id;
  }
  ev.push({ kind: 'happy' });
  touch(g);
  return ev;
}

export function equip(g: Game, kind: 'hat' | 'bg', id: string | null): void {
  if (id !== null && !g.owned.includes(id)) return;
  g[kind] = id;
  touch(g);
}

export function rename(g: Game, name: string): string | null {
  const n = name.trim().replace(/\s+/g, ' ');
  if (!PET_NAME_RE.test(n)) return 'Der Name braucht 3 bis 16 Zeichen: Buchstaben, Ziffern, Leerzeichen, _ oder -.';
  g.pet.name = n;
  touch(g);
  return null;
}

export function setDaycare(g: Game, on: boolean): GameEvent[] {
  const ev: GameEvent[] = [];
  if (!hatched(g.pet)) return ev;
  g.daycare = on;
  log(g, Date.now(), on ? `${g.pet.name} ist in der Tagesstätte. Die Zeit steht still.` : `${g.pet.name} ist zurück aus der Tagesstätte.`);
  touch(g);
  return ev;
}

/** Daily login bonus, streak of consecutive days. */
export function dailyBonus(g: Game, now: number): GameEvent[] {
  const ev: GameEvent[] = [];
  const today = localDay(now);
  if (g.bonusDay === today) return ev;
  const yesterday = addDays(today, -1); // not now − 24 h: days around daylight saving have 23 or 25 hours
  g.bonusStreak = g.bonusDay === yesterday ? g.bonusStreak + 1 : 1;
  g.bonusDay = today;
  earn(g, DAILY_BONUS + Math.min(g.bonusStreak - 1, 6) * 2, `Tagesbonus, Tag ${g.bonusStreak}`, ev);
  if (g.bonusStreak >= 7) unlock(g, 'treue7', ev);
  touch(g);
  return ev;
}

/** Friendship points with a friend (by username). */
export function befriend(g: Game, username: string | undefined, points: number, ev: GameEvent[]): void {
  if (!username || points <= 0) return;
  const n = ownNumber(g.friendship, username) + points;
  setOwn(g.friendship, username, n);
  if (n >= FRIEND_LEVELS[FRIEND_LEVELS.length - 1].min) unlock(g, 'bestefreunde', ev);
  touch(g);
}

/** Reward for visiting a friend for the first time today (the server decides "first"). */
export function visitReward(g: Game, now: number, friend?: string): GameEvent[] {
  const ev: GameEvent[] = [];
  const today = localDay(now);
  if (g.visitRewards[0] !== today) g.visitRewards = [today, 0];
  g.stats.visits++;
  unlock(g, 'besuch', ev);
  befriend(g, friend, 1, ev);
  if (g.visitRewards[1] >= VISIT_REWARDS_PER_DAY) return ev;
  g.visitRewards[1]++;
  if (hatched(g.pet)) g.pet.happy = clamp(g.pet.happy + 10);
  earn(g, 5, 'Besuch', ev);
  touch(g);
  return ev;
}

/** Someone visited this pet (`from` = the visitors' usernames, for friendship). */
export function visitedBy(g: Game, count: number, from: string[] = []): GameEvent[] {
  const ev: GameEvent[] = [];
  if (count <= 0) return ev;
  for (const u of from) befriend(g, u, 1, ev);
  if (hatched(g.pet)) g.pet.happy = clamp(g.pet.happy + 10 * Math.min(count, 5));
  ev.push({ kind: 'happy' });
  touch(g);
  return ev;
}

export function receiveGift(g: Game, item: string, from?: string): GameEvent[] {
  const ev: GameEvent[] = [];
  if (!ITEM[item] || ITEM[item].kind !== 'food') return ev;
  g.inventory[item] = (g.inventory[item] ?? 0) + 1;
  g.stats.giftsReceived++;
  befriend(g, from, 1, ev);
  touch(g);
  return ev;
}

/** A gift went out (`to` = the friend's username, for friendship). */
export function giftSent(g: Game, item: string, to?: string): GameEvent[] {
  const ev: GameEvent[] = [];
  if (!(g.inventory[item] > 0)) return ev;
  g.inventory[item]--;
  if (!g.inventory[item]) delete g.inventory[item];
  g.stats.giftsSent++;
  unlock(g, 'geschenk', ev);
  befriend(g, to, 1, ev);
  touch(g);
  return ev;
}

/**
 * Marriage: the pet moves out together with `partner` (history entry with the partner's name), and a new egg of the
 * next generation arrives right away, with both parents' names, a wedding gift of coins and a head start in
 * discipline. Only for adult or senior pets; anything else is a no-op.
 */
export function marry(g: Game, partner: Partner): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  if (!MARRY_STAGES.includes(p.stage)) return ev;
  const name = p.name;
  const coins = MARRIAGE_COINS + Math.floor(p.ageMin / DAY) * 5;
  g.daycare = false;
  end(g, 'hochzeit', ev, partner);
  startNextGeneration(g, ev, { parents: [name, partner.petName], coins, discipline: MARRIAGE_DISCIPLINE });
  log(g, g.lastTick, `Ein Ei von ${name} und ${partner.petName} ist da – Generation ${g.pet.generation}.`);
  touch(g);
  return ev;
}

/** A duel with a friend is over: both pets are happy afterwards, the loser too. */
export function duelPlayed(g: Game): GameEvent[] {
  if (hatched(g.pet)) g.pet.happy = clamp(g.pet.happy + 15);
  touch(g);
  return [];
}

/** Coins for a duel (the server said this one is paid; applied once per duel id through the mailbox). */
export function duelReward(g: Game, coins: number): GameEvent[] {
  const ev: GameEvent[] = [];
  earn(g, Math.max(0, Math.min(DUEL_MAX_COINS, Math.floor(coins))), 'Duell', ev);
  touch(g);
  return ev;
}

// ---------- mailbox (online deliveries) ----------

/**
 * Something that arrived from the server. Each has a unique id and is applied at most once per game (ids are kept
 * in `mailSeen`), so online/sync.ts can safely re-apply deliveries on top of a save loaded from another device.
 */
export type MailOp =
  | { id: string; kind: 'gift'; item: string; from: string }
  | { id: string; kind: 'visits'; from: string[] }
  | { id: string; kind: 'marry'; pet: string; partner: Partner }
  | { id: string; kind: 'duel'; coins: number };

/** Applies a delivery once. Returns null if it was applied before (or no longer fits, e.g. another pet). */
export function applyMail(g: Game, op: MailOp): GameEvent[] | null {
  if (g.mailSeen.includes(op.id)) return null;
  let ev: GameEvent[];
  switch (op.kind) {
    case 'gift':
      ev = receiveGift(g, op.item, op.from);
      break;
    case 'visits':
      ev = visitedBy(g, op.from.length, op.from);
      break;
    case 'marry':
      // only the very pet the proposal was made for, and only while it is still here
      if (g.pet.id !== op.pet || !MARRY_STAGES.includes(g.pet.stage)) return null;
      ev = marry(g, op.partner);
      break;
    case 'duel':
      ev = duelReward(g, op.coins);
      break;
    default:
      return null;
  }
  g.mailSeen.push(op.id);
  if (g.mailSeen.length > 200) g.mailSeen.splice(0, g.mailSeen.length - 200);
  touch(g);
  return ev;
}

export function unlockFriend(g: Game, ev: GameEvent[]): void {
  unlock(g, 'freund', ev);
  touch(g);
}

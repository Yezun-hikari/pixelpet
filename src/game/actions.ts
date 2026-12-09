/** Player actions. Each mutates the game and returns events for the UI (animation, sound, message). */
import { ITEM, MEAL, PET_NAME_RE, SNACK, DAILY_BONUS, VISIT_REWARDS_PER_DAY } from './rules.ts';
import { clamp, earn, hatched, localDay, log, unlock } from './sim.ts';
import type { Game, GameEvent } from './types.ts';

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
    ev.push({ kind: 'refuse', why: `${p.name} ist krank und mag nichts essen. Medizin hilft – oder Suppe.` });
    return ev;
  }
  if (p.whim && food === 'meal') {
    ev.push({ kind: 'refuse', why: `${p.name} hat eine Laune und schüttelt den Kopf.` });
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
    p.snacks++;
    g.stats.snacks++;
  } else {
    const item = ITEM[food];
    if (!item || item.kind !== 'food' || !(g.inventory[food] > 0)) {
      ev.push({ kind: 'refuse', why: 'Davon ist nichts mehr da.' });
      return ev;
    }
    g.inventory[food]--;
    if (!g.inventory[food]) delete g.inventory[food];
    fx = item;
    if ((item.happy ?? 0) > (item.hunger ?? 0)) p.snacks++;
  }
  p.hunger = clamp(p.hunger + (fx.hunger ?? 0));
  p.happy = clamp(p.happy + (fx.happy ?? 0));
  p.health = clamp(p.health + (fx.health ?? 0));
  p.weight = Math.max(1, p.weight + (fx.weight ?? 0));
  if (food === 'suppe' && p.sick) p.sick = Math.max(0, p.sick - 1);
  ev.push({ kind: 'eat', item: food });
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
  } else ev.push({ kind: 'refuse', why: 'Noch eine Dosis nötig.' });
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
    p.discipline = clamp(p.discipline + 25);
    ev.push({ kind: 'happy' });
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
    p.happy = clamp(p.happy + 5);
    ev.push({ kind: 'happy' });
  }
  touch(g);
  return ev;
}

/** Result of a minigame. */
export function playResult(g: Game, won: boolean, coins: number): GameEvent[] {
  const ev: GameEvent[] = [];
  const p = g.pet;
  p.happy = clamp(p.happy + (won ? 25 : 10));
  p.hunger = clamp(p.hunger - 5);
  p.weight = Math.max(1, p.weight - 1);
  p.games++;
  g.stats.gamesPlayed++;
  if (won) {
    g.stats.gamesWon++;
    if (g.stats.gamesWon >= 50) unlock(g, 'spiel50', ev);
  }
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
  const yesterday = localDay(now - 86_400_000);
  g.bonusStreak = g.bonusDay === yesterday ? g.bonusStreak + 1 : 1;
  g.bonusDay = today;
  earn(g, DAILY_BONUS + Math.min(g.bonusStreak - 1, 6) * 2, `Tagesbonus (Tag ${g.bonusStreak})`, ev);
  if (g.bonusStreak >= 7) unlock(g, 'treue7', ev);
  touch(g);
  return ev;
}

/** Reward for visiting a friend for the first time today (the server decides "first"). */
export function visitReward(g: Game, now: number): GameEvent[] {
  const ev: GameEvent[] = [];
  const today = localDay(now);
  if (g.visitRewards[0] !== today) g.visitRewards = [today, 0];
  g.stats.visits++;
  unlock(g, 'besuch', ev);
  if (g.visitRewards[1] >= VISIT_REWARDS_PER_DAY) return ev;
  g.visitRewards[1]++;
  if (hatched(g.pet)) g.pet.happy = clamp(g.pet.happy + 10);
  earn(g, 5, 'Besuch', ev);
  touch(g);
  return ev;
}

/** Someone visited this pet. */
export function visitedBy(g: Game, count: number): GameEvent[] {
  const ev: GameEvent[] = [];
  if (count <= 0) return ev;
  if (hatched(g.pet)) g.pet.happy = clamp(g.pet.happy + 10 * Math.min(count, 5));
  ev.push({ kind: 'happy' });
  touch(g);
  return ev;
}

export function receiveGift(g: Game, item: string): void {
  if (!ITEM[item] || ITEM[item].kind !== 'food') return;
  g.inventory[item] = (g.inventory[item] ?? 0) + 1;
  g.stats.giftsReceived++;
  touch(g);
}

export function giftSent(g: Game, item: string): GameEvent[] {
  const ev: GameEvent[] = [];
  g.inventory[item]--;
  if (!g.inventory[item]) delete g.inventory[item];
  g.stats.giftsSent++;
  unlock(g, 'geschenk', ev);
  touch(g);
  return ev;
}

export function unlockFriend(g: Game, ev: GameEvent[]): void {
  unlock(g, 'freund', ev);
  touch(g);
}

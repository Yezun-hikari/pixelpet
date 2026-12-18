/**
 * The messages of a live visit (Realtime broadcast on the host's channel) and the presence of the players in it.
 * Every incoming message is checked here; anything malformed, from another protocol version or not meant for this
 * player is dropped (null). Version 1.
 *
 * Duels have a version of their own (DUEL_VERSION, in the presence and in invitations): a game whose rules changed
 * is only played between devices that both run them (older pages still open on a phone would get out of step). The
 * message version stays 1, so visits, greetings and gifts still work with older pages.
 */
import type { Look, PetMood } from '../art/scene.ts';
import { HATS } from '../art/sprites.ts';
import { FORM_IDS, GIFT_ITEMS, ITEM } from '../game/rules.ts';
import type { FormId } from '../game/types.ts';
import { isGameId, MAX_PLAY_MS, MAX_ROUNDS, type GameId, type Move } from '../minigames/duel.ts';

export const PROTOCOL = 1;
/**
 * The version of the duel rules. 2: Hüpfen is endless, with birds (B: duck); its inputs are numbered.
 * 3: Hüpfen: varied gaps, double stones; stones hit a fixed-width body box (the same window for every form).
 */
export const DUEL_VERSION = 3;
/** The duel version that brought a game's current rules: older devices cannot play it with this one. */
export const GAME_SINCE: Record<GameId, number> = { richtung: 1, hochtief: 1, sterne: 1, huepfen: 3 };
/**
 * Can this device play `game` with a device of duel version `other`? Not if the other one is older than the game's
 * current rules. A newer device knows its own rules better and says no itself if they differ (answer with `dv`).
 */
export const duelFits = (game: GameId, other: number): boolean => other >= GAME_SINCE[game];
/** The broadcast event all messages use. */
export const EVENT = 'pp';
/** The private Realtime topic of a host's room. */
export const visitTopic = (host: string): string => `pixelpet:visit:${host}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const USERNAME = /^[a-z0-9_]{3,20}$/;
export const isUuid = (x: unknown): x is string => typeof x === 'string' && UUID.test(x);

/** What one player says to another (`to`) in a host's room. */
export type Body =
  /** waves (both animate the greeting) */
  | { k: 'hallo' }
  /** the guest sent the host a gift (the server has it already; the host claims it from the mailbox) */
  | { k: 'gift'; item: string }
  /** an invitation to a duel: game and seed for both, the inviting device's duel version (missing: 1) */
  | { k: 'invite'; duel: string; game: GameId; seed: number; dv?: number }
  /**
   * the answer to an invitation or a Revanche (`busy`: already playing with someone else; `dv`: a no because the
   * game's rules differ between the two devices, with the answering device's duel version)
   */
  | { k: 'answer'; duel: string; yes: boolean; busy?: boolean; dv?: number }
  /** a Revanche after duel `prev`: a new duel (both must want it) */
  | { k: 'again'; duel: string; game: GameId; seed: number; prev: string; dv?: number }
  /** the invitation is withdrawn / the duel is cancelled */
  | { k: 'cancel'; duel: string }
  /** still here (during a duel) */
  | { k: 'ping'; duel: string }
  /** a move in the duel */
  | { k: 'move'; duel: string; m: Move }
  /** the guest goes home */
  | { k: 'bye' }
  /** the host ended the visit (you are no friends any more): the guest goes home (older clients drop it) */
  | { k: 'end' };

export type Msg = Body & { v: number; from: string; to: string };

const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const int = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= lo && x <= hi;
const num = (x: unknown, lo: number, hi: number): x is number => typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi;
const dir = (x: unknown): x is -1 | 1 => x === -1 || x === 1;
/** A duel version: older devices send none (1). */
const version = (x: unknown): number => (int(x, 1, 1000) ? x : 1);
/** The most inputs of one Hüpfen run (keys of a whole duel). */
export const MAX_INPUTS = 100_000;

export function parseMove(x: unknown): Move | null {
  if (!obj(x)) return null;
  switch (x.k) {
    case 'guess':
      return int(x.r, 0, MAX_ROUNDS - 1) && dir(x.g) ? { k: 'guess', r: x.r, g: x.g } : null;
    case 'score':
    case 'final':
      return int(x.n, 0, 1000) ? { k: x.k, n: x.n } : null;
    case 'jump':
    case 'duck':
    case 'rise':
      return num(x.t, 0, MAX_PLAY_MS) && int(x.n, 0, MAX_INPUTS) ? { k: x.k, t: x.t, n: x.n } : null;
    case 'at':
      return num(x.t, 0, MAX_PLAY_MS) ? { k: 'at', t: x.t } : null;
  }
  return null;
}

/** A message for `me`, or null (malformed, other version, someone else's, or my own). */
export function parseMsg(x: unknown, me: string): Msg | null {
  if (!obj(x) || x.v !== PROTOCOL || !isUuid(x.from) || x.to !== me || x.from === me) return null;
  const head = { v: PROTOCOL, from: x.from, to: me };
  switch (x.k) {
    case 'hallo':
    case 'bye':
    case 'end':
      return { ...head, k: x.k };
    case 'gift':
      return typeof x.item === 'string' && GIFT_ITEMS.includes(x.item) ? { ...head, k: 'gift', item: x.item } : null;
    case 'invite':
      return isUuid(x.duel) && isGameId(x.game) && int(x.seed, 0, 0xffffffff)
        ? { ...head, k: 'invite', duel: x.duel, game: x.game, seed: x.seed, dv: version(x.dv) }
        : null;
    case 'again':
      return isUuid(x.duel) && isUuid(x.prev) && isGameId(x.game) && int(x.seed, 0, 0xffffffff)
        ? { ...head, k: 'again', duel: x.duel, game: x.game, seed: x.seed, prev: x.prev, dv: version(x.dv) }
        : null;
    case 'answer':
      if (!isUuid(x.duel) || typeof x.yes !== 'boolean') return null;
      return x.dv === undefined
        ? { ...head, k: 'answer', duel: x.duel, yes: x.yes, busy: x.busy === true }
        : { ...head, k: 'answer', duel: x.duel, yes: x.yes, busy: x.busy === true, dv: version(x.dv) };
    case 'cancel':
    case 'ping':
      return isUuid(x.duel) ? { ...head, k: x.k, duel: x.duel } : null;
    case 'move': {
      const m = parseMove(x.m);
      return isUuid(x.duel) && m ? { ...head, k: 'move', duel: x.duel, m } : null;
    }
  }
  return null;
}

/** A message from `from` to `to`. */
export const msg = (from: string, to: string, body: Body): Msg => ({ v: PROTOCOL, from, to, ...body });

// ---------- presence: who is in the room ----------

/** What a player shows of itself in a host's room (Realtime presence, keyed by user id). */
export interface PeerMeta {
  v: number;
  /** The host is in its own room; a guest is visiting. */
  role: 'host' | 'guest';
  /** username */
  name: string;
  /** pet name */
  pet: string;
  look: Look;
  mood: PetMood;
  /** duel version (older devices send none: 1) */
  dv: number;
}

/** A player in the room (checked presence). */
export interface Peer extends PeerMeta {
  id: string;
}

export function parseMeta(id: string, x: unknown): Peer | null {
  if (!isUuid(id) || !obj(x) || x.v !== PROTOCOL || (x.role !== 'host' && x.role !== 'guest')) return null;
  if (typeof x.name !== 'string' || !USERNAME.test(x.name)) return null;
  if (typeof x.pet !== 'string') return null;
  const pet = x.pet.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (!pet || pet.length > 24) return null;
  const l = x.look;
  if (!obj(l) || typeof l.form !== 'string' || !(FORM_IDS as string[]).includes(l.form)) return null;
  const hat = typeof l.hat === 'string' && HATS[l.hat] ? l.hat : null;
  const bg = typeof l.bg === 'string' && ITEM[l.bg]?.kind === 'bg' ? l.bg : null;
  const md = obj(x.mood) ? x.mood : {};
  return {
    id,
    v: PROTOCOL,
    role: x.role,
    name: x.name,
    pet,
    look: { form: l.form as FormId, hat, bg, senior: l.senior === true },
    mood: { asleep: md.asleep === true, sick: md.sick === true, sad: md.sad === true },
    dv: version(x.dv),
  };
}

/** The players in a channel's presence state (the latest entry of each key; malformed ones left out). */
export function peersOf(state: Record<string, unknown[]>): Map<string, Peer> {
  const out = new Map<string, Peer>();
  for (const [key, metas] of Object.entries(state)) {
    if (!Array.isArray(metas) || !metas.length) continue;
    const p = parseMeta(key, metas[metas.length - 1]);
    if (p) out.set(key, p);
  }
  return out;
}

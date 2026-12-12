/**
 * The messages of a live visit (Realtime broadcast on the host's channel) and the presence of the players in it.
 * Every incoming message is checked here; anything malformed, from another protocol version or not meant for this
 * player is dropped (null). Version 1.
 */
import type { Look, PetMood } from '../art/scene.ts';
import { HATS } from '../art/sprites.ts';
import { FORM_IDS, GIFT_ITEMS, ITEM } from '../game/rules.ts';
import type { FormId } from '../game/types.ts';
import { isGameId, MAX_PLAY_MS, MAX_ROUNDS, type GameId, type Move } from '../minigames/duel.ts';

export const PROTOCOL = 1;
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
  /** an invitation to a duel: game and seed for both */
  | { k: 'invite'; duel: string; game: GameId; seed: number }
  /** the answer to an invitation or a Revanche (`busy`: already playing with someone else) */
  | { k: 'answer'; duel: string; yes: boolean; busy?: boolean }
  /** a Revanche after duel `prev`: a new duel (both must want it) */
  | { k: 'again'; duel: string; game: GameId; seed: number; prev: string }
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

export function parseMove(x: unknown): Move | null {
  if (!obj(x)) return null;
  switch (x.k) {
    case 'guess':
      return int(x.r, 0, MAX_ROUNDS - 1) && dir(x.g) ? { k: 'guess', r: x.r, g: x.g } : null;
    case 'score':
    case 'final':
      return int(x.n, 0, 1000) ? { k: x.k, n: x.n } : null;
    case 'jump':
    case 'at':
      return num(x.t, 0, MAX_PLAY_MS) ? { k: x.k, t: x.t } : null;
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
      return isUuid(x.duel) && isGameId(x.game) && int(x.seed, 0, 0xffffffff) ? { ...head, k: 'invite', duel: x.duel, game: x.game, seed: x.seed } : null;
    case 'again':
      return isUuid(x.duel) && isUuid(x.prev) && isGameId(x.game) && int(x.seed, 0, 0xffffffff)
        ? { ...head, k: 'again', duel: x.duel, game: x.game, seed: x.seed, prev: x.prev }
        : null;
    case 'answer':
      return isUuid(x.duel) && typeof x.yes === 'boolean' ? { ...head, k: 'answer', duel: x.duel, yes: x.yes, busy: x.busy === true } : null;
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

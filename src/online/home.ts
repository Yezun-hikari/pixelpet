/**
 * Is a friend at home? Only then can the own pet go over. A friend is at home while its game shows its pet in its own
 * room: the host is in its room's Realtime channel with the role "host". It leaves that (untrack) while its pet is out
 * visiting, in daycare or not hatched, and the channel closes when it goes offline or its page is hidden for long.
 */
import type { Peer } from './protocol.ts';

/** The host `host` is in its room (`peers`: the room's presence, checked already). */
export const hostAt = (peers: Map<string, Peer>, host: string): boolean => peers.get(host)?.role === 'host';

/** What is known about a friend before going over. */
export interface FriendNow {
  /** Online by its last heartbeat (only if the heartbeats are known: `known`). */
  online: boolean;
  /** The heartbeats of the friends have been asked for (else nothing is known about being online). */
  known: boolean;
  /** The friend's pet is in the own room right now (a guest here). */
  visitingMe: boolean;
}

/**
 * Before going over: "offline" (nobody at home: no visit), "here" (the friend's pet is visiting the own room: not at
 * home either), or "check" (online or not known: ask the friend's room).
 */
export function beforeVisit(f: FriendNow): 'offline' | 'here' | 'check' {
  if (f.visitingMe) return 'here';
  if (f.known && !f.online) return 'offline';
  return 'check';
}

/**
 * During a visit, every second: the host is in its room (`home`) or not since `since`. Returns the new `since` and
 * whether the guest goes home now (gone for `graceMs`, not a short hiccup of the connection).
 */
export function hostGone(home: boolean, since: number | null, now: number, graceMs: number): { since: number | null; gone: boolean } {
  if (home) return { since: null, gone: false };
  if (since === null) return { since: now, gone: false };
  return { since, gone: now - since >= graceMs };
}

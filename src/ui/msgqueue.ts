/**
 * The order of the message line, without any DOM (unit-tested in msgqueue.test.ts):
 * the answer to a new tap replaces what is shown at once; news queue up and, when pushed aside before their time,
 * come back first with the time they had left; errors win over everything else; several waiting: each one briefly.
 */
import type { IconName } from './icons.ts';

/** say: short feedback of the device (replaceable); event: news (queued); error: stays longer, announced assertively. */
export type MsgKind = 'say' | 'event' | 'error';

export interface Msg {
  text: string;
  icon: IconName;
  kind: MsgKind;
  /** The input (tap, key) this answers; 0 = not caused by the player (news, time passing). */
  input: number;
  /** Messages of one group follow each other into one ("3 Sachen gekauft"). */
  group?: string;
  merge?: (n: number) => string;
  n: number;
  /** Time still owed on screen (news pushed aside by an answer). */
  rest?: number;
}

export interface PostOpts {
  /** Same group within a few seconds: merged into one message, its text from `merge(count)`. */
  group?: string;
  merge?: (n: number) => string;
}

/** How long an event stays: 3.5 s, a bit longer for long texts, errors 6.5 s and more. */
export function showMs(text: string, kind: MsgKind): number {
  const extra = Math.max(0, text.length - 40) * 40;
  return kind === 'error' ? Math.min(9000, 6500 + extra) : Math.min(6000, 3500 + extra);
}
/** Minimum time on screen before a waiting message may take over. */
export const MIN_MS: Record<MsgKind, number> = { say: 1200, event: 1800, error: 3000 };
const QUEUE_MAX = 6;
/** With two or more waiting, each one gets this long. */
export const BUSY_MS = 1500;
/** Merging a group only while its last message is this young. */
const MERGE_MS = 6000;
/** Feedback of the device this young stays readable before news replace it (e.g. "Mampf!" before the coins). */
const SAY_FRESH_MS = 400;
/** News pushed aside come back with what they had left, but at least this long (readable). */
const REST_MIN_MS = 1500;
/** "Erfolg: X" and "+60 Münzen (… Erfolg „X“)" say the same: only the coins are kept. */
const ACHIEVED = /^Erfolg: (.+)$/;
const achievedIn = (text: string) => [...text.matchAll(/Erfolg „([^“]+)“/g)].map((x) => x[1]);

export class MsgQueue {
  current: Msg | null = null;
  shownAt = 0;
  /** When the current message makes room (for the next one or the default). */
  until = 0;
  readonly queue: Msg[] = [];
  /** While a minigame runs, only errors show: everything else waits until it is over (its rules stay readable). */
  private held = false;

  /** Hold (or release) everything but errors. True if what is shown changed. */
  setHold(on: boolean, now: number): boolean {
    if (on === this.held) return false;
    this.held = on;
    if (on) {
      const cur = this.current;
      if (!cur || cur.kind === 'error') return false;
      // the message on screen waits too (with the time it had left); device chatter is dropped
      if (cur.kind !== 'say') {
        cur.rest = Math.max(REST_MIN_MS, this.until - now);
        this.queue.unshift(cur);
      }
      this.current = null;
      this.next(now);
      return true;
    }
    if (this.current) return false;
    this.next(now);
    return !!this.current;
  }

  /** `input`: id of the tap / key press this answers (0: none). */
  post(text: string, kind: MsgKind, icon: IconName, input: number, opts: PostOpts, now: number): void {
    text = text.trim();
    if (!text) return;
    const m: Msg = { text, kind, icon, input, group: opts.group, merge: opts.merge, n: 1 };
    const cur = this.current;

    // an achievement already named in the coins message (or the other way round) is said once
    const ach = ACHIEVED.exec(text)?.[1];
    const all = cur ? [cur, ...this.queue] : [...this.queue];
    if (ach && all.some((q) => achievedIn(q.text).includes(ach))) return;
    for (const name of achievedIn(text)) {
      const qi = this.queue.findIndex((q) => ACHIEVED.exec(q.text)?.[1] === name);
      if (qi >= 0) this.queue.splice(qi, 1);
      if (cur && ACHIEVED.exec(cur.text)?.[1] === name) {
        this.show(m, now);
        return;
      }
    }

    // the same text again: keep it on screen a little longer instead of repeating it
    if (cur && cur.text === m.text && cur.kind === m.kind) {
      this.until = Math.max(this.until, now + showMs(m.text, m.kind));
      return;
    }
    if (this.queue.some((q) => q.text === m.text)) return;

    // one more of a group (purchases): merged into the one on screen / waiting
    if (m.group && m.merge) {
      const g = cur?.group === m.group && now - this.shownAt < MERGE_MS ? cur : this.queue.find((q) => q.group === m.group);
      if (g) {
        g.n++;
        g.text = m.merge(g.n);
        g.icon = m.icon;
        g.input = m.input || g.input;
        if (g === cur) this.show(g, now);
        return;
      }
    }

    if (this.held && m.kind !== 'error') {
      // an answer to the player (e.g. the game's coins) goes before older news once the game is over
      if (m.input) {
        const i = this.queue.findIndex((q) => q.kind !== 'error');
        this.queue.splice(i < 0 ? this.queue.length : i, 0, m);
      } else this.enqueue(m);
      this.trim();
      return;
    }
    if (!cur) {
      this.show(m, now);
      return;
    }
    if (m.kind === 'error') {
      if (cur.kind === 'error') this.queue.unshift(m);
      else {
        this.keep(cur, now);
        this.show(m, now);
        return;
      }
    } else if (cur.kind === 'error') {
      this.enqueue(m);
    } else if (m.input && m.input !== cur.input) {
      // the answer to a new tap: right away; older answers and device chatter are stale now
      for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].kind === 'say' || (this.queue[i].input && this.queue[i].kind !== 'error')) this.queue.splice(i, 1);
      this.keep(cur, now);
      this.show(m, now);
      return;
    } else if (cur.kind === 'say' && !this.queue.length && (m.kind === 'say' || now - this.shownAt > SAY_FRESH_MS)) {
      // device feedback is replaced by the next message (news); only a fresh one stays a moment
      this.show(m, now);
      return;
    } else this.enqueue(m);

    this.trim();
    // the current message makes room soon, but stays readable for a moment (shorter while several wait)
    const min = cur.kind === 'error' ? MIN_MS.error : this.queue.length >= 2 ? Math.min(BUSY_MS, MIN_MS[cur.kind]) : MIN_MS[cur.kind];
    this.until = Math.min(this.until, Math.max(now, this.shownAt + min));
  }

  /** The current message's time is up: the next one, or none (the default shows). While held: the next error only. */
  next(now: number): void {
    const i = this.held ? this.queue.findIndex((q) => q.kind === 'error') : 0;
    const m = i >= 0 ? this.queue.splice(i, 1)[0] : undefined;
    if (m) this.show(m, now);
    else this.current = null;
  }

  /** Too many waiting: drop the least important (device feedback first, never errors). */
  private trim(): void {
    while (this.queue.length > QUEUE_MAX) {
      const i = this.queue.findIndex((q) => q.kind === 'say');
      const j = i >= 0 ? i : this.queue.findIndex((q) => q.kind === 'event');
      if (j < 0) break;
      this.queue.splice(j, 1);
    }
  }

  /** A minigame starts: device chatter (on screen or waiting) would cover its rules. */
  dropSays(now: number): void {
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].kind === 'say') this.queue.splice(i, 1);
    if (this.current?.kind === 'say') this.next(now);
  }

  /** New input on the device: device feedback on screen makes room. True if something changed. */
  dropSay(now: number): boolean {
    if (this.current?.kind !== 'say') return false;
    this.next(now);
    return true;
  }

  private show(m: Msg, now: number): void {
    this.current = m;
    this.shownAt = now;
    const full = m.rest ?? showMs(m.text, m.kind);
    m.rest = undefined;
    // several waiting: each one briefly (errors keep their minimum)
    this.until = now + (this.queue.length >= 2 ? Math.max(m.kind === 'error' ? MIN_MS.error : 0, Math.min(BUSY_MS, full)) : full);
  }

  private enqueue(m: Msg): void {
    const last = this.queue[this.queue.length - 1];
    if (m.kind === 'say' && last?.kind === 'say') this.queue[this.queue.length - 1] = m;
    else this.queue.push(m);
  }

  /** News (not an answer, not device chatter) pushed aside before their time come back first, with the time left. */
  private keep(cur: Msg, now: number): void {
    if (cur.input || cur.kind === 'say') return;
    const left = this.until - now;
    if (left <= 300) return;
    cur.rest = Math.max(REST_MIN_MS, left);
    this.queue.unshift(cur);
  }
}

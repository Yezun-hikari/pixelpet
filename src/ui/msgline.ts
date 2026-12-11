/**
 * The message line: one fixed, one-line slot under the device.
 * By default it says what the pet needs right now (or a banner such as "Neues Ei" with its button).
 * Events (coins, purchases, errors, feedback of the device) show in the same slot for a few seconds,
 * one after another, then the default comes back. The height never changes.
 * User data only ever goes in via textContent.
 */
import { h } from './dom.ts';
import { icon, type IconName } from './icons.ts';

/** say: short feedback of the device (replaceable); event: news (queued); error: stays longer, announced assertively. */
export type MsgKind = 'say' | 'event' | 'error';

export interface LineState {
  text: string;
  icon: IconName;
  /** Muted addition after the text, e.g. "C: Uhr". */
  hint?: string;
  /** A button at the right end (banners: "Neues Ei", "Abholen"). */
  action?: { label: string; run: () => void };
  /** Changes when the content changes (also for an action with the same label). */
  key?: string;
}

interface Msg {
  text: string;
  icon: IconName;
  kind: MsgKind;
  /** The input (tap, key) this answers; 0 = not caused by the player (news, time passing). */
  input: number;
  /** Messages of one group follow each other into one ("3 Sachen gekauft"). */
  group?: string;
  merge?: (n: number) => string;
  n: number;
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
const MIN_MS: Record<MsgKind, number> = { say: 1200, event: 1800, error: 3000 };
const QUEUE_MAX = 6;
/** With two or more waiting, each one gets this long. */
const BUSY_MS = 1500;
/** A message this soon after a tap or key press answers it (and may replace older ones at once). */
const INPUT_MS = 1500;
/** Merging a group only while its last message is this young. */
const MERGE_MS = 6000;
/** "Erfolg: X" and "+60 Münzen (… Erfolg „X“)" say the same: only the coins are kept. */
const ACHIEVED = /^Erfolg: (.+)$/;
const achievedIn = (text: string) => [...text.matchAll(/Erfolg „([^“]+)“/g)].map((x) => x[1]);
let inputSeq = 0;
let inputAt = 0;
if (typeof window !== 'undefined') {
  const mark = () => {
    inputSeq++;
    inputAt = Date.now();
  };
  window.addEventListener('pointerdown', mark, true);
  window.addEventListener('keydown', (e) => !e.repeat && mark(), true);
}
/** Feedback of the device this young stays readable before news replace it (e.g. "Mampf!" before the coins). */
const SAY_FRESH_MS = 400;

export class MessageLine {
  readonly el: HTMLElement;
  private readonly live: HTMLElement;
  private readonly ico: HTMLElement;
  private readonly text: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly actionBox: HTMLElement;
  private current: Msg | null = null;
  private shownAt = 0;
  private until = 0;
  private timer = 0;
  private readonly queue: Msg[] = [];
  private deviceState: LineState = { text: '', icon: 'heart' };
  private banner: LineState | null = null;
  private shownKey = '';
  private actionKey = '';

  constructor() {
    this.ico = h('span', { class: 'msg-ico', 'aria-hidden': 'true' });
    this.text = h('span', { class: 'msg-text' });
    this.hint = h('span', { class: 'msg-hint' });
    this.live = h('div', { class: 'msg-live', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, this.ico, h('span', { class: 'msg-body' }, this.text, this.hint));
    this.actionBox = h('div', { class: 'msg-action' });
    this.el = h('div', { class: 'msgline', id: 'msgline' }, this.live, this.actionBox);
    // a new width (rotation, layout change) can change whether the text fits on one line
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.fit()).observe(this.el);
  }

  /** What the device would say when nothing else happens (needs, hints). */
  setDevice(s: LineState): void {
    this.deviceState = s;
    if (!this.current) this.paint();
  }

  /** A banner (pet gone, daycare) replaces the device default and adds its button. */
  setBanner(b: LineState | null): void {
    this.banner = b;
    this.paintAction();
    this.paint();
  }

  /**
   * Show a message for a few seconds. The answer to a new tap or key press replaces what is shown at once;
   * news queue up (shorter while several wait); errors win over everything else.
   */
  post(text: string, kind: MsgKind = 'event', ico?: IconName, opts: PostOpts = {}): void {
    text = text.trim();
    if (!text) return;
    const now = Date.now();
    const input = now - inputAt < INPUT_MS ? inputSeq : 0;
    const m: Msg = { text, kind, icon: ico ?? (kind === 'error' ? 'alert' : kind === 'say' ? 'info' : 'check'), input, group: opts.group, merge: opts.merge, n: 1 };
    const cur = this.current;

    // an achievement already named in the coins message (or the other way round) is said once
    const ach = ACHIEVED.exec(text)?.[1];
    const all = cur ? [cur, ...this.queue] : [...this.queue];
    if (ach && all.some((q) => achievedIn(q.text).includes(ach))) return;
    for (const name of achievedIn(text)) {
      const qi = this.queue.findIndex((q) => ACHIEVED.exec(q.text)?.[1] === name);
      if (qi >= 0) this.queue.splice(qi, 1);
      if (cur && ACHIEVED.exec(cur.text)?.[1] === name) {
        this.show(m);
        return;
      }
    }

    // the same text again: keep it on screen a little longer instead of repeating it
    if (cur && cur.text === m.text && cur.kind === m.kind) {
      this.until = Math.max(this.until, now + showMs(m.text, m.kind));
      this.schedule();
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
        if (g === cur) this.show(g);
        return;
      }
    }

    if (!cur) {
      this.show(m);
      return;
    }
    if (m.kind === 'error') {
      if (cur.kind === 'error') this.queue.unshift(m);
      else {
        this.keep(cur, now);
        this.show(m);
        return;
      }
    } else if (cur.kind === 'error') {
      this.enqueue(m);
    } else if (m.input && m.input !== cur.input) {
      // the answer to a new tap: right away; older answers and device chatter are stale now
      for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].kind === 'say' || (this.queue[i].input && this.queue[i].kind !== 'error')) this.queue.splice(i, 1);
      this.keep(cur, now);
      this.show(m);
      return;
    } else if (cur.kind === 'say' && !this.queue.length && (m.kind === 'say' || now - this.shownAt > SAY_FRESH_MS)) {
      // device feedback is replaced by the next message (news); only a fresh one stays a moment
      this.show(m);
      return;
    } else this.enqueue(m);

    // too many waiting: drop the least important (device feedback first, never errors)
    while (this.queue.length > QUEUE_MAX) {
      const i = this.queue.findIndex((q) => q.kind === 'say');
      const j = i >= 0 ? i : this.queue.findIndex((q) => q.kind === 'event');
      if (j < 0) break;
      this.queue.splice(j, 1);
    }
    // the current message makes room soon, but stays readable for a moment (shorter while several wait)
    const min = cur.kind === 'error' ? MIN_MS.error : this.queue.length >= 2 ? Math.min(BUSY_MS, MIN_MS[cur.kind]) : MIN_MS[cur.kind];
    this.until = Math.min(this.until, Math.max(now, this.shownAt + min));
    this.schedule();
  }

  private enqueue(m: Msg): void {
    const last = this.queue[this.queue.length - 1];
    if (m.kind === 'say' && last?.kind === 'say') this.queue[this.queue.length - 1] = m;
    else this.queue.push(m);
  }

  /** A message pushed aside right after it appeared (news, not an answer) comes back after the new one. */
  private keep(cur: Msg, now: number): void {
    if (!cur.input && cur.kind !== 'say' && now - this.shownAt < 1000) this.queue.unshift(cur);
  }

  /** A minigame starts: device chatter (on screen or waiting) would cover its rules. */
  dropSays(): void {
    for (let i = this.queue.length - 1; i >= 0; i--) if (this.queue[i].kind === 'say') this.queue.splice(i, 1);
    if (this.current?.kind === 'say') this.next();
  }

  /** New input on the device: older device feedback makes room for the default (hints for the new selection). */
  dropSay(): void {
    if (this.current?.kind === 'say') this.next();
    else if (!this.current) this.paint();
  }

  /** Text shown right now (tests, debugging). */
  get shown(): string {
    return this.text.textContent ?? '';
  }

  private show(m: Msg): void {
    this.current = m;
    this.shownAt = Date.now();
    // several waiting: each one briefly (errors keep their minimum)
    this.until = this.shownAt + (this.queue.length >= 2 ? Math.max(m.kind === 'error' ? MIN_MS.error : 0, BUSY_MS) : showMs(m.text, m.kind));
    this.paint();
    this.schedule();
  }

  private schedule(): void {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.next(), Math.max(0, this.until - Date.now()));
  }

  private next(): void {
    const m = this.queue.shift();
    if (m) {
      this.show(m);
      return;
    }
    this.current = null;
    this.paint();
  }

  private paint(): void {
    const m = this.current;
    // the banner's button only next to the banner's own text
    const act = !m && !!this.banner?.action;
    this.actionBox.hidden = !act;
    this.el.classList.toggle('has-action', act);
    const base = this.banner ?? this.deviceState;
    const state: LineState = m ? { text: m.text, icon: m.icon } : base;
    const kind = m ? m.kind : this.banner ? 'banner' : 'idle';
    const key = `${kind}|${state.icon}|${state.text}|${state.hint ?? ''}|${m ? this.shownAt : ''}`;
    if (key === this.shownKey) return;
    this.shownKey = key;
    // errors are announced right away, everything else politely
    this.live.setAttribute('aria-live', m?.kind === 'error' ? 'assertive' : 'polite');
    this.el.dataset.kind = kind;
    this.ico.replaceChildren(icon(state.icon));
    this.text.textContent = state.text;
    this.hint.textContent = state.hint ? ` · ${state.hint}` : '';
    this.el.title = state.text + (state.hint ? ` · ${state.hint}` : '');
    if (m) {
      // restart the small slide-in
      this.live.classList.remove('pop');
      void this.live.offsetWidth;
      this.live.classList.add('pop');
    }
    this.fit();
  }

  private paintAction(): void {
    const a = this.banner?.action;
    const key = a ? `${this.banner?.key ?? ''}|${a.label}` : '';
    if (key === this.actionKey) return;
    this.actionKey = key;
    if (!a) {
      this.actionBox.replaceChildren();
      return;
    }
    const b = h('button', { type: 'button', class: 'btn primary small', text: a.label });
    b.addEventListener('click', () => {
      a.run();
      // the button is usually gone now: the focus goes to the device (not the page body)
      setTimeout(() => {
        if (!b.isConnected || this.actionBox.hidden) this.onActionDone?.();
      }, 0);
    });
    this.actionBox.replaceChildren(b);
  }

  /** Called after a banner button did its job and disappeared (focus handling of the page). */
  onActionDone: (() => void) | null = null;

  /** One line if it fits, otherwise two smaller lines (same height); the full text is in the title. */
  private fit(): void {
    const body = this.text.parentElement!;
    body.classList.remove('two');
    if (body.scrollWidth > body.clientWidth + 1) body.classList.add('two');
  }
}

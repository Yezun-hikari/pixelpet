/**
 * The message line: one fixed, one-line slot under the device.
 * By default it says what the pet needs right now (or a banner such as "Neues Ei" with its button).
 * Events (coins, purchases, errors, feedback of the device) show in the same slot for a few seconds,
 * one after another, then the default comes back. The height never changes.
 * User data only ever goes in via textContent.
 */
import { h } from './dom.ts';
import { icon, type IconName } from './icons.ts';
import { Meters } from './meters.ts';
import { MsgQueue, type MsgKind, type PostOpts } from './msgqueue.ts';

export type { MsgKind } from './msgqueue.ts';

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

/** A message this soon after a tap or key press answers it (and may replace older ones at once). */
const INPUT_MS = 1500;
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

export class MessageLine {
  readonly el: HTMLElement;
  /** Hunger, mood and health at the end of the line. */
  readonly meters = new Meters();
  private readonly live: HTMLElement;
  private readonly ico: HTMLElement;
  private readonly text: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly actionBox: HTMLElement;
  private readonly q = new MsgQueue();
  private timer = 0;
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
    this.el = h('div', { class: 'msgline', id: 'msgline' }, this.live, this.meters.el, this.actionBox);
    // a new width (rotation, gauges or button coming and going) can change whether the text fits on one line
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.fit()).observe(this.live);
  }

  /** What the device would say when nothing else happens (needs, hints). */
  setDevice(s: LineState): void {
    this.deviceState = s;
    if (!this.q.current) this.paint();
  }

  /** A banner (pet gone, daycare) replaces the device default and adds its button. */
  setBanner(b: LineState | null): void {
    this.banner = b;
    this.paintAction();
    this.paint();
  }

  /**
   * Show a message for a few seconds. The answer to a new tap or key press replaces what is shown at once;
   * news queue up (shorter while several wait); errors win over everything else (order: MsgQueue).
   */
  post(text: string, kind: MsgKind = 'event', ico?: IconName, opts: PostOpts = {}): void {
    const now = Date.now();
    const input = now - inputAt < INPUT_MS ? inputSeq : 0;
    this.q.post(text, kind, ico ?? (kind === 'error' ? 'alert' : kind === 'say' ? 'info' : 'check'), input, opts, now);
    this.sync();
  }

  /** A minigame starts: device chatter (on screen or waiting) would cover its rules. */
  dropSays(): void {
    this.q.dropSays(Date.now());
    this.sync();
  }

  /** New input on the device: older device feedback makes room for the default (hints for the new selection). */
  dropSay(): void {
    this.q.dropSay(Date.now());
    this.sync();
  }

  /** Forget every message shown or waiting (a visit ends at once: its news are out of date). */
  clear(): void {
    this.q.current = null;
    this.q.queue.length = 0;
    this.sync();
  }

  /** A minigame runs (title, countdown, play): news wait until it is over, errors still show. */
  setHold(on: boolean): void {
    if (this.q.setHold(on, Date.now())) this.sync();
  }

  /** Paint what the queue shows now and wake up when it changes. */
  private sync(): void {
    this.paint();
    clearTimeout(this.timer);
    if (this.q.current)
      this.timer = window.setTimeout(() => {
        this.q.next(Date.now());
        this.sync();
      }, Math.max(0, this.q.until - Date.now()));
  }

  /** Text shown right now (tests, debugging). */
  get shown(): string {
    return this.text.textContent ?? '';
  }

  private paint(): void {
    const m = this.q.current;
    // the banner's button only next to the banner's own text
    const act = !m && !!this.banner?.action;
    this.actionBox.hidden = !act;
    this.el.classList.toggle('has-action', act);
    const base = this.banner ?? this.deviceState;
    const state: LineState = m ? { text: m.text, icon: m.icon } : base;
    const kind = m ? m.kind : this.banner ? 'banner' : 'idle';
    const key = `${kind}|${state.icon}|${state.text}|${state.hint ?? ''}|${m ? this.q.shownAt : ''}`;
    if (key === this.shownKey) return;
    this.shownKey = key;
    // errors are announced right away, everything else politely
    this.live.setAttribute('aria-live', m?.kind === 'error' ? 'assertive' : 'polite');
    this.el.dataset.kind = kind;
    this.ico.replaceChildren(icon(state.icon));
    this.text.replaceChildren(...withGains(state.text));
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

  private fit(): void {
    fitLine(this.el);
  }
}

/**
 * One line if it fits, otherwise two or three smaller lines (same height; the gauges stay where they are). Only a text
 * that does not even fit then borrows their room.
 */
export function fitLine(line: HTMLElement): void {
  const body = line.querySelector('.msg-body')!;
  body.classList.remove('two');
  line.classList.remove('long', 'over');
  if (body.scrollWidth <= body.clientWidth + 1) return;
  body.classList.add('two');
  for (const cls of ['long', 'over']) if (body.scrollHeight > body.clientHeight + 1) line.classList.add(cls);
}

/** "Hunger +25": what an action changed is set apart from the sentence. */
function withGains(text: string): (Node | string)[] {
  return text.split(/((?:Hunger|Laune|Gesundheit|Disziplin) [+−]\d+)/).map((t, i) => (i % 2 ? h('span', { class: t.includes('+') ? 'gain' : 'gain less', text: t }) : t));
}

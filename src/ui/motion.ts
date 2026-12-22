/** Shared pieces for movement. Everything here is decoration: nothing may wait for it, and with "reduced motion" it is skipped. */

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
/** The player asked for less movement: show the end state right away. */
export const calm = (): boolean => reduce.matches;

/** What just happened to the pet, for things outside the device (room, header, panel) that want to react. */
export type Moment =
  | 'happy'
  | 'sad'
  | 'refuse'
  | 'eat'
  | 'clean'
  | 'heal'
  | 'sick'
  | 'call'
  | 'coins'
  | 'achievement'
  | 'hatch'
  | 'evolve'
  | 'marry'
  | 'gone'
  | 'sleep'
  | 'wake'
  | 'lights-on'
  | 'lights-off'
  | 'nudge'; // the player pushed the device itself
export interface MomentInfo {
  /** Coins earned, or the achievement's id. */
  amount?: number;
  id?: string;
}

const subs = new Set<(m: Moment, i: MomentInfo) => void>();
export function onMoment(cb: (m: Moment, i: MomentInfo) => void): void {
  subs.add(cb);
}
export function moment(m: Moment, i: MomentInfo = {}): void {
  for (const cb of subs) cb(m, i);
}

/** Restarts a CSS animation class; it is removed when the animation ends (`ms` as a fallback). */
export function play(el: Element, cls: string, ms = 1200): void {
  if (calm()) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  setTimeout(() => el.classList.remove(cls), ms);
}

/**
 * Throws a copy of a thing (coin, bought item) in an arc from one place to another, above everything.
 * Resolves when it lands – at once with reduced motion or when a place is not on the screen.
 */
export async function toss(thing: Element, from: Element, to: Element, opts: { size?: number; ms?: number; delay?: number; lift?: number } = {}): Promise<void> {
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (calm() || document.hidden || !a.width || !b.width) return;
  const { size = 28, ms = 620, delay = 0, lift = 90 } = opts;
  const el = document.createElement('div');
  el.className = 'tossed';
  el.setAttribute('aria-hidden', 'true');
  el.style.width = el.style.height = `${size}px`;
  el.append(thing);
  // an open modal dialog is in the top layer: the thing has to fly inside it to be seen
  (document.querySelector('dialog[open]') ?? document.body).append(el);
  const x0 = a.left + a.width / 2 - size / 2;
  const y0 = a.top + a.height / 2 - size / 2;
  const x1 = b.left + b.width / 2 - size / 2;
  const y1 = b.top + b.height / 2 - size / 2;
  const at = (k: number, s: number) => `translate(${x0 + (x1 - x0) * k}px, ${y0 + (y1 - y0) * k - lift * 4 * k * (1 - k)}px) scale(${s}) rotate(${k * 40 - 10}deg)`;
  const steps = 8;
  const frames = Array.from({ length: steps + 1 }, (_, i) => ({ transform: at(i / steps, 1 - 0.45 * (i / steps) ** 2) }));
  try {
    await el.animate(frames, { duration: ms, delay, easing: 'cubic-bezier(0.35, 0.1, 0.6, 1)', fill: 'both' }).finished;
  } catch {
    /* cancelled */
  } finally {
    el.remove();
  }
}

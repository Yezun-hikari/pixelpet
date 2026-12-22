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

const playing = new WeakMap<Element, Map<string, number>>();
/** Restarts a CSS animation class; it is removed after `ms`. */
export function play(el: Element, cls: string, ms = 1200): void {
  if (calm()) return;
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
  // (the timer of an earlier start must not cut this one short)
  const timers = playing.get(el) ?? new Map<string, number>();
  playing.set(el, timers);
  clearTimeout(timers.get(cls));
  timers.set(cls, window.setTimeout(() => el.classList.remove(cls), ms));
}

/**
 * Things in the air. When the page is laid out anew (section, rotation), their places are wrong: they are gone at once.
 * So they are when a section slides over the page (change.ts): the picture of the old one would show them a second time.
 * On wide screens sections change under them: where they fly to stays. While the light changes they stand still.
 */
const flights = new Set<Animation>();
const land = (): void => flights.forEach((a) => a.finish());
new MutationObserver((list) => {
  const { layout, change } = document.documentElement.dataset;
  const moved = (m: MutationRecord): boolean => (m.attributeName === 'data-change' ? !!change && change !== 'lamp' : layout !== 'wide');
  if (list.some((m) => m.attributeName === 'data-layout' || moved(m))) land();
}).observe(document.documentElement, { attributeFilter: ['data-view', 'data-layout', 'data-change'] });
window.addEventListener('resize', land);

/**
 * Throws a copy of a thing (coin, bought item) in an arc from one place to another, above everything.
 * Resolves when it lands – at once with reduced motion or when a place is not on the screen.
 */
export async function toss(thing: Element, from: Element, to: Element, opts: { size?: number; ms?: number; delay?: number; lift?: number; /** First up, then to the side: over the device to the shelf, not across the panel. */ steep?: boolean } = {}): Promise<void> {
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (calm() || document.hidden || !a.width || !b.width) return;
  const { size = 28, ms = 620, delay = 0, steep = false, lift = steep ? 0 : 90 } = opts;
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
  const at = (k: number, s: number) => `translate(${x0 + (x1 - x0) * (steep ? k ** 2.8 : k)}px, ${y0 + (y1 - y0) * (steep ? 1 - (1 - k) ** 2.8 : k) - lift * 4 * k * (1 - k)}px) scale(${s}) rotate(${k * 30}deg)`;
  const steps = steep ? 16 : 8;
  const frames = Array.from({ length: steps + 1 }, (_, i) => ({ visibility: 'visible', transform: at(i / steps, 1 - 0.45 * (i / steps) ** 2) }));
  // (not to be seen before it takes off)
  el.style.visibility = 'hidden';
  const flight = el.animate(frames, { duration: ms, delay, easing: 'cubic-bezier(0.35, 0.1, 0.6, 1)', fill: 'forwards' });
  flights.add(flight);
  await flight.finished.catch(() => undefined);
  flights.delete(flight);
  el.remove();
}

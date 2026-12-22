/**
 * Day or night in the room: follows the device's colour scheme until the player chooses (lamp or options).
 * data-time on <html>; index.html sets it before the first paint. Own localStorage key, not in the game save.
 */
import { settle, swap } from './change.ts';

export type Time = 'day' | 'night';
export type TimeChoice = Time | 'auto';

const KEY = 'pixelpet-time';
const dark = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<(t: Time) => void>();
let choice: TimeChoice = 'auto';
let playing = (): boolean => false;

export const getTimeChoice = (): TimeChoice => choice;
export const getTime = (): Time => (choice === 'auto' ? (dark.matches ? 'night' : 'day') : choice);

/** `from`: the control that was used. The new light spreads from the lamp, or from there if the lamp is out of sight. */
export function setTime(c: TimeChoice, from: Element): void {
  choice = c;
  try {
    if (c === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, c);
  } catch {
    /* storage blocked: still apply for this visit */
  }
  const root = document.documentElement;
  if (root.dataset.time === getTime()) return apply();
  const lamp = document.querySelector('.lamp-switch')?.getClientRects().length ? document.querySelector('.scene .lamp-lit') : null;
  const r = (lamp ?? from).getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  root.style.setProperty('--lamp-x', `${x}px`);
  root.style.setProperty('--lamp-y', `${y}px`);
  // as far as the farthest corner
  root.style.setProperty('--lamp-r', `${Math.ceil(Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y)))}px`);
  root.toggleAttribute('data-game', playing());
  swap(() => 'lamp', apply);
}

/** Called whenever day turns to night or back, or the choice changes. */
export function onTime(cb: (t: Time) => void): void {
  listeners.add(cb);
}

function apply(): void {
  const t = getTime();
  const root = document.documentElement;
  root.dataset.time = t;
  // the pet's light fades (roomLights), the time of day never does: everything changes at the same moment
  root.classList.remove('lights-fade');
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', t === 'night' ? '#2a2038' : '#7dc4b8');
  for (const cb of listeners) cb(t);
}

/** `game`: something that must not stand still is on the device's screen. */
export function initTime(game: () => boolean): void {
  playing = game;
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'day' || v === 'night') choice = v;
  } catch {
    /* storage blocked */
  }
  dark.addEventListener('change', () => {
    settle();
    apply();
  });
  apply();
}

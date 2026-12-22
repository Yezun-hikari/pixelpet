/**
 * Day or night in the room: follows the device's colour scheme until the player chooses (lamp or options).
 * data-time on <html>; index.html sets it before the first paint. Own localStorage key, not in the game save.
 */
import { calm } from './motion.ts';

export type Time = 'day' | 'night';
export type TimeChoice = Time | 'auto';

const KEY = 'pixelpet-time';
const dark = matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<(t: Time) => void>();
let choice: TimeChoice = 'auto';
let turned = 0;

export const getTimeChoice = (): TimeChoice => choice;
export const getTime = (): Time => (choice === 'auto' ? (dark.matches ? 'night' : 'day') : choice);

export function setTime(c: TimeChoice): void {
  choice = c;
  try {
    if (c === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, c);
  } catch {
    /* storage blocked: still apply for this visit */
  }
  apply();
}

/** Called whenever day turns to night or back, or the choice changes. */
export function onTime(cb: (t: Time) => void): void {
  listeners.add(cb);
}

function apply(): void {
  const t = getTime();
  const root = document.documentElement;
  if (root.dataset.time !== t && !calm()) {
    // the night fades in or out over the room (scene.css)
    root.classList.add('turning');
    clearTimeout(turned);
    turned = window.setTimeout(() => root.classList.remove('turning'), 700);
  }
  root.dataset.time = t;
  document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')?.setAttribute('content', t === 'night' ? '#2a2038' : '#7dc4b8');
  for (const cb of listeners) cb(t);
}

export function initTime(): void {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'day' || v === 'night') choice = v;
  } catch {
    /* storage blocked */
  }
  dark.addEventListener('change', apply);
  apply();
}

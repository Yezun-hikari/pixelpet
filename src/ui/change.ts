/**
 * Changes of the whole picture: day to night, one section to another. One rule for all of them: every pixel shows
 * either the old picture or the new one, and there is only one change at a time. Whatever comes next (a tap, a turned
 * phone, a dialog) finishes the running one at once and goes on from there. The new state is complete and usable from
 * the first moment, the old one is only a picture that leaves.
 */
import { calm } from './motion.ts';

/** `up`, `down`: a sheet covers the device or uncovers it. `next`, `prev`: neighbours, side by side. `lamp`: day or night. */
export type Way = 'up' | 'down' | 'next' | 'prev' | 'lamp';

const root = document.documentElement;
let running: (() => void) | null = null;

/** Finish the running change now. */
export function settle(): void {
  const end = running;
  running = null;
  end?.();
}

/** A change has started; `end` finishes it early. Returns what to call when it ended by itself. */
export function begin(end: () => void): () => void {
  settle();
  running = end;
  return () => {
    if (running === end) running = null;
  };
}

/** Is it wanted and possible to show a change? (An open dialog lies above everything and must not move along.) */
export const visible = (): boolean => !calm() && !document.hidden && !document.querySelector('dialog[open]');

/**
 * What moves on its own way across the room stands still until the new light is everywhere: the old picture cannot
 * follow it, it would be cut in two at the edge of the light. (The device: swing.ts.) Returns what lets it go on.
 */
const MOVING = '.tossed, .fete *, :is(.scene, .shelf-row) :is([data-thing], [data-thing] *)';
function holdStill(): () => void {
  const held = document.getAnimations().filter((a) => a.playState === 'running' && (a.effect as KeyframeEffect).target?.matches(MOVING));
  for (const a of held) a.pause();
  return () => {
    for (const a of held) if (a.playState === 'paused') a.play();
  };
}

/**
 * Changes the whole page with `commit`, visibly where the browser can (nav.css has the movements). `commit` runs a frame
 * later, or at once if nothing is to be seen. `way` is asked again then: meanwhile the player may have chosen something else.
 */
export function swap(way: () => Way | null, commit: () => void): void {
  settle();
  const kind = way();
  if (!kind || !visible() || !document.startViewTransition) {
    commit();
    return;
  }
  root.dataset.change = kind;
  const goOn = kind === 'lamp' ? holdStill() : () => undefined;
  const t = document.startViewTransition(() => {
    const as = way();
    commit();
    if (as !== kind) t.skipTransition();
  });
  const end = () => {
    delete root.dataset.change;
    goOn();
    t.skipTransition();
  };
  const ended = begin(end);
  const done = () => {
    if (running === end) {
      delete root.dataset.change;
      goOn();
    }
    ended();
  };
  t.ready.catch(() => undefined);
  t.finished.then(done, done);
}

addEventListener('resize', settle);
document.addEventListener('visibilitychange', settle);
// (a dialog that opens)
document.addEventListener('beforetoggle', settle, true);

/**
 * While browsers move pictures of the page, a touch does not find what lies under it (it ends at <html>). So a touch
 * finishes the change first and is handed on to the thing at that place in the new state.
 */
let pressed: Element | null = null;
addEventListener(
  'pointerdown',
  (e) => {
    const moving = root.dataset.change !== undefined;
    settle();
    const missed = moving && e.target === root;
    const at = missed ? document.elementFromPoint(e.clientX, e.clientY) : (e.target as Element);
    pressed = at;
    if (!missed) return;
    e.stopImmediatePropagation();
    at?.dispatchEvent(new PointerEvent('pointerdown', e));
  },
  true,
);
addEventListener(
  'click',
  (e) => {
    const at = pressed;
    if (e.target !== root || !at || at === root) return;
    // (pressed there and let go somewhere else: no click)
    if (!at.contains(document.elementFromPoint(e.clientX, e.clientY))) return;
    e.stopImmediatePropagation();
    at.closest<HTMLElement>('input, select')?.focus();
    at.dispatchEvent(new MouseEvent('click', e));
  },
  true,
);

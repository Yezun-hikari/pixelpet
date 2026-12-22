/**
 * One section to another. One rule: every place shows either the old view or the new one, and there is only one change
 * at a time – the next one finishes the running one at once and goes on from there. The new view is complete and usable
 * from the first moment. Only what is there anyway moves: the browser's own page pictures (view transitions) need more
 * memory than a web view on a phone has, and the screen turned black.
 */
import { calm } from './motion.ts';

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

/** Moves things together. They wait in their first place for two frames: until then they are painted. */
export function glide(moves: [el: Element, from: string, to: string][], ms: number, done: () => void): void {
  const going = moves.map(([el, from, to]) => {
    const a = el.animate({ transform: [from, to] }, { duration: ms, easing: 'cubic-bezier(0.3, 0.1, 0.2, 1)', fill: 'both' });
    a.pause();
    return a;
  });
  const end = () => {
    for (const a of going) a.cancel();
    done();
  };
  const ended = begin(end);
  requestAnimationFrame(() => requestAnimationFrame(() => going.forEach((a) => a.playState === 'paused' && a.play())));
  going[0].finished.then(
    () => {
      ended();
      end();
    },
    () => undefined,
  );
}

addEventListener('resize', settle);
document.addEventListener('visibilitychange', settle);
// (a dialog that opens)
document.addEventListener('beforetoggle', settle, true);

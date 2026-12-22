/**
 * The child's room behind everything: wall, window and lamp (top), desk with a few things (bottom), the shelf the
 * device hangs from (header). Drawings coloured by CSS (src/styles/scene.css): the wall follows the shell colour, the
 * night is the same room with the lamp on. x = 0 of all drawings is the middle of the device (--cx).
 * What moves: scene/things.ts (things to tap), scene/life.ts (slow life, answers to the pet).
 */
import bird from './scene/bird.svg?raw';
import cloud from './scene/cloud.svg?raw';
import comet from './scene/comet.svg?raw';
import desk from './scene/desk.svg?raw';
import front from './scene/room.svg?raw';
import hills from './scene/hills.svg?raw';
import lamp from './scene/lamp.svg?raw';
import moth from './scene/moth.svg?raw';
import shelf from './scene/shelf.svg?raw';
import sky from './scene/sky.svg?raw';
import sun from './scene/sun.svg?raw';
import wall from './scene/wall.svg?raw';
import { h } from './dom.ts';
import { calm } from './motion.ts';
import { swingLamp } from './scene/things.ts';
import { sfx } from './sound.ts';
import { getTime, onTime, setTime } from './time.ts';

/** Our own static drawings only – never anything a player typed. */
function drawing(src: string): SVGElement {
  const svg = document.importNode(new DOMParser().parseFromString(src, 'image/svg+xml').documentElement, true) as unknown as SVGElement;
  svg.setAttribute('focusable', 'false');
  return svg;
}

/** Small guests of the room that come and go (scene/life.ts). */
export const guest = (kind: 'bird' | 'comet' | 'moth'): SVGElement => drawing({ bird, comet, moth }[kind]);

/** The clouds are layers of their own: they drift without the room being painted again. */
export function room(): HTMLElement {
  const clouds = [1, 2, 3].map((n) => h('div', { class: `drift drift-${n}` }, drawing(cloud)));
  const outside = h('div', { class: 'window' }, drawing(sky), ...clouds, h('div', { class: 'dusk' }), h('div', { class: 'air' }), drawing(hills));
  const el = h(
    'div',
    { class: 'scene', 'aria-hidden': 'true', 'data-time': getTime() },
    h('div', { class: 'scene-wall' }, drawing(sun), drawing(wall), outside, drawing(front)),
    drawing(desk),
    h('div', { class: 'scene-wall scene-lamp' }, drawing(lamp)),
    h('div', { class: 'dim' }),
  );
  onTime((t) => {
    if (t === el.dataset.time) return;
    if (!calm() && !document.hidden) leaveBehind(el);
    el.dataset.time = t;
  });
  return el;
}

let past: HTMLElement | null = null;
/**
 * Day turns to night or back: a copy of the room as it was lies over the new one and fades away. In the copy the lamp
 * has already been switched – so first the lamp goes on, then it gets dark (or it goes off, and then the day comes).
 * Only the room does this; device and panel have changed already and can be used all the time.
 */
function leaveBehind(el: HTMLElement): void {
  past?.remove();
  const old = (past = el.cloneNode(true) as HTMLElement);
  old.dataset.lamp = el.dataset.time === 'day' ? 'on' : 'off';
  // the colours of the wood belong to the time (tokens.css): keep the old ones
  const root = document.documentElement;
  const now = root.dataset.time;
  root.dataset.time = el.dataset.time;
  const css = getComputedStyle(root);
  for (const v of ['--wood', '--wood-lit', '--wood-edge', '--wood-front', '--wood-dark']) old.style.setProperty(v, css.getPropertyValue(v));
  root.dataset.time = now;
  // the clouds go on where they are
  const drift = (e: Element) => [...e.querySelectorAll('.drift')].map((c) => c.getAnimations()[0]);
  const at = drift(el).map((a) => a?.currentTime);
  el.after(old);
  drift(old).forEach((a, i) => a && at[i] && (a.currentTime = at[i]));
  const gone = () => old.remove();
  void old.animate({ opacity: [1, 0] }, { duration: 520, delay: 120, easing: 'ease-in-out' }).finished.then(gone, gone);
}

/** What stands on the shelf next to the name (wide screens). */
export const shelfThings = (): HTMLElement => h('div', { class: 'shelf-row', 'aria-hidden': 'true' }, drawing(shelf));

/** The lamp at the shelf is a real switch: day or night in the room. It lies invisibly over the drawn lamp. */
export function lampSwitch(): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'lamp-switch' });
  const label = () => {
    const text = `Licht im Zimmer: auf ${getTime() === 'day' ? 'Nacht' : 'Tag'} stellen`;
    b.setAttribute('aria-label', text);
    b.title = text;
  };
  onTime(label);
  label();
  b.addEventListener('click', () => {
    sfx.lamp();
    swingLamp();
    setTime(getTime() === 'day' ? 'night' : 'day');
  });
  return b;
}

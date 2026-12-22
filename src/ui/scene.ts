/**
 * The child's room behind everything: wall, window and lamp (top), desk with a few things (bottom), the shelf the
 * device hangs from (header). Static SVG, coloured by CSS (src/styles/scene.css): the wall follows the shell colour,
 * the dark scheme is the same room at night. x = 0 of both drawings is the middle of the device (--cx).
 */
import desk from './scene/desk.svg?raw';
import shelf from './scene/shelf.svg?raw';
import wall from './scene/wall.svg?raw';
import { h } from './dom.ts';

/** Our own static drawings only – never anything a player typed. */
function drawing(src: string): Node {
  const svg = document.importNode(new DOMParser().parseFromString(src, 'image/svg+xml').documentElement, true);
  svg.setAttribute('focusable', 'false');
  return svg;
}

export const room = (): HTMLElement => h('div', { class: 'scene', 'aria-hidden': 'true' }, drawing(wall), drawing(desk));

/** What stands on the shelf next to the name (wide screens). */
export const shelfThings = (): HTMLElement => h('div', { class: 'shelf-row', 'aria-hidden': 'true' }, drawing(shelf));

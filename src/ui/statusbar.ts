/**
 * The phone's status bar has the colour the page shows right below it: wall (shell colour, day or night, the pet's
 * light) or section. statusbar.css works it out, here it goes into <meta name="theme-color">.
 * (The navigation bar at the bottom cannot be changed by a page: Android takes theme_color of the installed manifest.
 * It is the colour of the tab bar at night, --wood-dark in tokens.css.)
 */
import { h } from './dom.ts';
import { colorHex } from './colorhex.ts';

/** When the lamp is tapped the night fades in or out; the name on the shelf turns at the same moment (scene.css). */
const TURN = 380;

export function initStatusBar(): void {
  const root = document.documentElement;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!meta) return;
  const probe = h('i', { class: 'top-probe', 'aria-hidden': 'true' });
  document.body.append(probe);
  let frame = 0;
  let turning = 0;

  const paint = (): void => {
    frame = 0;
    const c = colorHex(getComputedStyle(probe).color);
    if (c && meta.content !== c) meta.content = c;
  };
  const soon = (): void => {
    clearTimeout(turning);
    turning = 0;
    frame ||= requestAnimationFrame(paint);
  };
  const wallOnTop = (): boolean => root.dataset.layout !== 'phone' || ['geraet', 'mehr'].includes(root.dataset.view ?? 'geraet');

  new MutationObserver((list) => {
    const changed = new Set(list.map((m) => m.attributeName));
    if (changed.has('data-time') && root.classList.contains('turning') && wallOnTop()) {
      clearTimeout(turning);
      turning = window.setTimeout(soon, TURN);
    } else if (!turning || [...changed].some((a) => a !== 'class')) soon();
    // (`class`: a new wall colour is painted over slowly, `repaint` goes when it is done)
  }).observe(root, { attributeFilter: ['data-time', 'data-lights', 'data-shell', 'data-layout', 'data-view', 'class'] });
  // a dialog dims the page
  document.addEventListener('beforetoggle', soon, true);
  paint();
}

/**
 * Rare, big moments (hatching, growing up, achievements, wedding, farewell): a card is let down from the shelf on two
 * strings, above the LCD. One at a time, the others wait. It never takes the focus or blocks anything, goes by itself, by
 * a tap or with Escape, and waits while a game, a duel, a dialog or the scene on the LCD is running (`busy`) and while a
 * section covers the device (phones).
 * Screen readers hear the same news from the message line, so the card itself is no live region.
 */
import type { Look } from '../art/scene.ts';
import { h } from './dom.ts';
import { coinMark, icon } from './icons.ts';
import { calm } from './motion.ts';
import { sfx } from './sound.ts';
import { patch, petShape, petSticker } from './stickers.ts';

export interface Card {
  kind: 'badge' | 'form' | 'wedding' | 'farewell';
  title: string;
  text: string;
  /** A last, smaller line. */
  note?: string;
  /** Coins that came with it. */
  coins?: number;
  picture: HTMLElement;
}

const TICK = 200;
/** How long a card stays; shorter while others wait. */
const STAY: Record<Card['kind'], number> = { badge: 5200, form: 5600, wedding: 6500, farewell: 10_000 };
const STAY_BUSY = 3600;
/** A card interrupted this early comes again. */
const SEEN_MS = 2000;
/** The section leaves first, then a card may come. */
const SETTLE_MS = 700;

interface Waiting {
  make: () => Card | null;
  later?: () => boolean;
}

/** The device (and with it the place for cards) is on the screen. */
const atHome = (): boolean => {
  const { layout, view, sheet } = document.documentElement.dataset;
  return layout === 'wide' || (view === 'geraet' && !sheet);
};

export class Celebrations {
  readonly el = h('div', { class: 'fete' });
  private readonly queue: Waiting[] = [];
  private open: { el: HTMLElement; kind: Card['kind']; shown: number; hold: boolean; from: Waiting } | null = null;
  private timer = 0;
  private back: HTMLElement | null = null;
  private movedAt = -SETTLE_MS;

  constructor(private readonly busy: () => boolean) {
    // before the device's C key and the way back from a subpage
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || !this.open || document.querySelector('dialog[open]')) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close(true);
      },
      true,
    );
    // another section or a turned screen: its place is gone at once, and so is the card (wide screens: sections change next to it)
    new MutationObserver((changes) => {
      if (document.documentElement.dataset.layout === 'wide' && changes.every((c) => c.attributeName === 'data-view')) return;
      this.movedAt = performance.now();
      this.close();
      this.el.replaceChildren();
    }).observe(document.documentElement, { attributeFilter: ['data-view', 'data-layout', 'data-sheet'] });
  }

  /** `make` runs when the card is shown (the pet may have got its name by then); while `later` is true others go first. */
  add(make: () => Card | null, later?: () => boolean): void {
    this.queue.push({ make, later });
    this.timer ||= window.setInterval(() => this.tick(), TICK);
  }

  private tick(): void {
    const o = this.open;
    const wait = this.busy() || document.hidden || !atHome() || document.querySelector('dialog[open]') !== null;
    if (o) {
      if (wait && !document.hidden) this.close();
      else if (!wait && !o.hold) {
        o.shown += TICK;
        if (o.shown >= (this.queue.length ? Math.min(STAY_BUSY, STAY[o.kind]) : STAY[o.kind])) this.close();
      }
      return;
    }
    if (wait || this.el.childElementCount || performance.now() - this.movedAt < SETTLE_MS) return;
    if (!this.queue.length) {
      clearInterval(this.timer);
      this.timer = 0;
      return;
    }
    const i = this.queue.findIndex((q) => !q.later?.());
    if (i < 0) return;
    const from = this.queue.splice(i, 1)[0];
    const card = from.make();
    if (card) this.show(card, from);
  }

  private show(c: Card, from: Waiting): void {
    const x = h('button', { type: 'button', class: 'fete-close', 'aria-label': 'Schließen', title: 'Schließen' }, icon('close'));
    const el = h(
      'div',
      { class: `fete-card ${c.kind}${calm() ? ' still' : ''}`, role: 'group', 'aria-label': c.title },
      c.picture,
      h(
        'div',
        { class: 'fete-body' },
        h('p', { class: 'fete-title', text: c.title }),
        h('p', { class: 'fete-text', text: c.text }),
        c.note ? h('p', { class: 'fete-note', text: c.note }) : null,
        c.coins ? h('p', { class: 'fete-coins' }, coinMark(), h('span', { text: `+${c.coins}` }, h('span', { class: 'sr-only', text: ' Münzen' }))) : null,
      ),
      x,
    );
    const open = { el, kind: c.kind, shown: 0, hold: false, from };
    // whoever aims at it or has the focus in it gets the time for it (a mouse that just happens to rest there does not)
    el.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && (open.shown = Math.min(open.shown, SEEN_MS)));
    el.addEventListener('focusin', (e) => {
      open.hold = true;
      if (e.relatedTarget instanceof HTMLElement && !el.contains(e.relatedTarget)) this.back = e.relatedTarget;
    });
    el.addEventListener('focusout', () => (open.hold = false));
    el.addEventListener('click', () => this.close(true));
    this.open = open;
    this.el.append(el);
    if (c.kind === 'badge') sfx.badge();
    else if (c.kind === 'form') sfx.stick();
  }

  /** `wanted`: the player closed it (else it comes again if there was no time to read it). */
  private close(wanted = false): void {
    const o = this.open;
    if (!o) return;
    const { el } = o;
    this.open = null;
    if (!wanted && o.shown < SEEN_MS) this.queue.unshift(o.from);
    if (el.contains(document.activeElement)) this.back?.focus({ preventScroll: true });
    if (calm()) return el.remove();
    // pulled up again from where it is now
    el.style.transform = getComputedStyle(el).transform;
    el.classList.add('out');
    const gone = () => el.remove();
    void Promise.all(el.getAnimations().map((a) => a.finished)).then(gone, gone);
  }
}

// ---------- pictures ----------

const NS = 'http://www.w3.org/2000/svg';
const node = (tag: string, attrs: Record<string, string | number>): SVGElement => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
};
const pic = (cls: string, ...kids: (Node | null)[]) => h('div', { class: `fete-pic ${cls}`, 'aria-hidden': 'true' }, ...kids);

const STITCHES = 30;
const SEW_DELAY = 420;
const SEW_MS = 1300;

/** The patch lands on the denim and is sewn on, stitch by stitch. */
export function badgePicture(id: string): HTMLElement {
  const p = patch(id, true);
  const seam = p.querySelector<SVGPathElement>('.patch-seam');
  if (seam && !calm()) {
    const g = node('g', { transform: seam.getAttribute('transform') ?? '' });
    const len = seam.getTotalLength();
    const at = (l: number) => seam.getPointAtLength(((l % len) + len) % len);
    const path: Keyframe[] = [];
    for (let i = 0; i < STITCHES; i++) {
      const a = at((i / STITCHES) * len);
      const b = at(((i + 0.58) / STITCHES) * len);
      const s = node('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'stitch' });
      s.style.animationDelay = `${SEW_DELAY + (i / STITCHES) * SEW_MS}ms`;
      g.append(s);
      path.push({ transform: `translate(${a.x}px, ${a.y}px)` }, { transform: `translate(${b.x + 5}px, ${b.y - 7}px)` });
    }
    const needle = node('g', { class: 'needle' });
    needle.append(node('path', { d: 'M0 0L20 -27A2.6 2.6 0 0 1 24.500 -24Z' }), node('path', { d: 'M20.200 -23.400l1.500 -2', class: 'needle-eye' }));
    g.append(needle);
    seam.replaceWith(g);
    needle.animate(path, { delay: SEW_DELAY, duration: SEW_MS, fill: 'backwards' }).finished.then(
      () => needle.remove(),
      () => undefined,
    );
  }
  return pic('denim', p);
}

const plain = (form: Look['form'], senior = false): Look => ({ form, hat: null, bg: null, senior });

/** A page of the lexicon: the old sticker makes room, the new one is pressed onto its shape. */
export function formPicture(from: Look['form'] | null, to: Look['form'], senior: boolean): HTMLElement {
  const old = from && !calm() ? h('span', { class: 'fete-old' }, petSticker(plain(from), 4)) : null;
  return pic('page', h('span', { class: 'fete-slot' }, petShape(to, 4)), old, h('span', { class: 'fete-new' }, petSticker(plain(to, senior), 4)));
}

/** The two that move out together. */
export function weddingPicture(a: Look, b: Look): HTMLElement {
  const heart = node('svg', { viewBox: '0 0 9 8', class: 'fete-heart' });
  heart.append(node('path', { d: 'M1 0h3v1h1v-1h3v1h1v3h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1v-1h-1v-1h-1v-3h1z' }));
  return pic('love', h('span', { class: 'fete-a' }, petSticker({ ...a, bg: null }, 2)), h('span', { class: 'fete-b' }, petSticker(b, 2)), heart);
}

/** The pet among the stars. */
export function farewellPicture(look: Look): HTMLElement {
  const sky = node('svg', { viewBox: '0 0 60 60', class: 'fete-sky' });
  for (const [x, y, r] of [[7, 9, 2], [49, 6, 2], [53, 27, 1], [5, 36, 1], [30, 4, 1], [47, 50, 2], [12, 53, 1]]) sky.append(node('path', { d: `M${x - r} ${y}h${2 * r + 1}v1h${-2 * r - 1}zM${x} ${y - r}h1v${2 * r + 1}h-1z` }));
  return pic('night', sky, h('span', { class: 'fete-soul' }, petSticker({ ...look, bg: null }, 3, 0)));
}

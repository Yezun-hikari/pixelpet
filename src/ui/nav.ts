/**
 * Page navigation. Phones: the device is the home view ("Gerät"); Laden, Schrank, Freunde and Mehr open as
 * full views above it, chosen in a tab bar at the bottom. Each view has a plain #hash (#laden, #schrank, …),
 * opening one from the device pushes a history entry, so the back button / gesture returns to the device.
 * Wide screens: device and panel side by side, the panel's own tabs choose the section (hash replaced, no history).
 */
import { glide, settle, visible } from './change.ts';
import type { Device } from './device.ts';
import { closeDialogs, h } from './dom.ts';
import { thing } from './icons.ts';
import { MORE, TABS, type Panel, type Tab, type View } from './panel.ts';
import { fitLine } from './msgline.ts';
import { sfx } from './sound.ts';

export type Route = '' | Tab | 'mehr';
type Layout = 'wide' | 'phone' | 'land';

/** Sets html[data-layout], which the styles build on. */
const WIDE = '(min-width: 900px) and (min-height: 600px)';
const LAND = '(orientation: landscape) and (max-height: 560px)';

const ROUTES = new Set<string>(['mehr', ...TABS.map(([id]) => id)]);
const BAR: { route: Route; label: string; icon: 'geraet' | 'laden' | 'schrank' | 'freunde' | 'mehr' }[] = [
  { route: '', label: 'Gerät', icon: 'geraet' },
  { route: 'laden', label: 'Laden', icon: 'laden' },
  { route: 'schrank', label: 'Schrank', icon: 'schrank' },
  { route: 'freunde', label: 'Freunde', icon: 'freunde' },
  { route: 'mehr', label: 'Mehr', icon: 'mehr' },
];

/** Which section lies next to which: as in the tab bar, behind "Mehr" its list. */
const ORDER: View[] = ['geraet', 'laden', 'schrank', 'freunde', 'mehr', ...MORE.map((m) => m.id)];
const ORDER_WIDE: View[] = TABS.map(([id]) => id);

function rawHash(): string {
  try {
    return decodeURIComponent(location.hash.replace(/^#/, ''));
  } catch {
    return '?'; // malformed escape
  }
}
/** The route in the URL; anything else (no hash, #geraet, the skip link's #app, #quatsch) is the device view. */
function readHash(): Route {
  const raw = rawHash();
  return ROUTES.has(raw) ? (raw as Route) : '';
}

const url = (r: Route) => `${location.pathname}${location.search}${r ? `#${r}` : ''}`;
/** How many subpage entries sit on top of the device entry in the history (0 on the device). */
const depth = (): number => (history.state as { pp?: number } | null)?.pp ?? 0;

export class Nav {
  readonly bar: HTMLElement;
  route: Route = '';
  layout: Layout = 'phone';
  private readonly links = new Map<Route, HTMLAnchorElement>();
  private readonly badge: HTMLElement;
  /** New stickers and patches wait behind "Mehr". */
  private readonly moreBadge: HTMLElement;
  private readonly wide = matchMedia(WIDE);
  private readonly land = matchMedia(LAND);
  /** history.back() is on its way (popstate pending); a route chosen meanwhile is applied afterwards. */
  private backing = false;
  private after: Route | null = null;
  private backTimer = 0;
  /** Depth of the entry shown now (to number entries the browser adds by itself, e.g. a typed #laden). */
  private depthNow = 0;
  /** The view that is about to be shown gets the focus. */
  private toFocus = false;
  /** What the one who opened it does next. */
  private then?: () => void;

  constructor(
    private readonly panel: Panel,
    private readonly device: Device,
    /** Focus target of the device view (its visually hidden heading). */
    private readonly homeTitle: HTMLElement,
  ) {
    this.bar = h('nav', { class: 'tabbar', 'aria-label': 'Hauptnavigation' });
    this.badge = h('span', { class: 'tabbar-badge', 'aria-hidden': 'true', hidden: true });
    this.moreBadge = h('span', { class: 'tabbar-badge', 'aria-hidden': 'true', hidden: true });
    for (const b of BAR) {
      const a = h(
        'a',
        { class: 'tabbar-item', href: b.route ? `#${b.route}` : '#geraet', 'data-route': b.route || 'geraet' },
        h('span', { class: 'tabbar-ico' }, thing(b.icon)),
        h('span', { class: 'tabbar-label', text: b.label }),
      );
      if (b.route === 'freunde') a.append(this.badge);
      if (b.route === 'mehr') a.append(this.moreBadge);
      a.addEventListener('click', (e) => {
        e.preventDefault();
        this.go(b.route);
      });
      this.links.set(b.route, a);
      this.bar.append(a);
    }

    panel.onNavigate = (v, then) => this.go(v === 'geraet' ? '' : v, then);
    panel.onNews = () => this.showNews();
    this.showNews();

    window.addEventListener('popstate', (e) => this.popped(!e.hasUAVisualTransition));
    const relayout = () => {
      this.setLayout();
      this.apply(this.route, false, false);
    };
    this.wide.addEventListener('change', relayout);
    this.land.addEventListener('change', relayout);

    // phones: Escape closes a subpage (the device keys are off while one is open)
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.layout !== 'phone' || this.route === '' || e.defaultPrevented) return;
      if (document.querySelector('dialog[open]')) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      e.preventDefault();
      this.go('');
    });

    this.setLayout();
    // opened (or reloaded) on a hash: that view, and the back button still leads to the device
    const start = readHash();
    if (start && depth() === 0) {
      history.replaceState({ pp: 0 }, '', url(''));
      history.pushState({ pp: 1 }, '', url(start));
    } else if (!start && location.hash && rawHash() !== 'app') history.replaceState({ pp: 0 }, '', url(''));
    this.depthNow = depth();
    this.apply(start, false, false);
  }

  /** Back / forward, or a hash typed or linked by hand (the browser adds an entry without our state). */
  private popped(move: boolean): void {
    const route = readHash();
    // an open dialog belongs to the page being left: it is cancelled, never left open over another view
    closeDialogs();
    if (history.state === null) {
      const raw = rawHash();
      const pp = route ? this.depthNow + 1 : 0;
      // unknown hashes (#quatsch) are cleaned up; the skip link's #app keeps its jump
      history.replaceState({ pp }, '', raw === 'app' ? location.href : url(route));
    }
    this.depthNow = depth();
    const after = this.after;
    const wasBacking = this.backing;
    this.backing = false;
    this.after = null;
    clearTimeout(this.backTimer);
    this.apply(route, after === null || after === route, move);
    // a tab chosen while going back: now that the device entry is reached
    if (wasBacking && after !== null && after !== route) this.go(after);
  }

  /** Open a view (from the tab bar, the panel tabs, the Mehr list or a link inside a view). */
  go(route: Route, then?: () => void): void {
    if (this.backing) {
      // history.back() has not landed yet: remember the last choice
      this.after = route;
      return;
    }
    if (route === this.route) {
      this.focus();
      then?.();
      return;
    }
    this.then = then;
    if (this.layout === 'wide') {
      // side by side: the panel tabs keep the focus (tab pattern), the URL follows without history entries
      history.replaceState({ pp: 0 }, '', url(route));
      this.depthNow = 0;
      this.apply(route, false);
      return;
    }
    if (route === '') {
      // back to the device: undo the subpage entry, so the history stays short (popstate shows the device)
      if (depth() >= 1) {
        this.backing = true;
        history.go(-depth());
        // no popstate (e.g. the entry was lost): apply directly
        this.backTimer = window.setTimeout(() => {
          if (!this.backing) return;
          this.backing = false;
          const after = this.after;
          this.after = null;
          history.replaceState({ pp: 0 }, '', url(''));
          this.depthNow = 0;
          this.apply('', true);
          if (after !== null && after !== '') this.go(after);
        }, 600);
        return;
      }
      history.replaceState({ pp: 0 }, '', url(''));
      this.depthNow = 0;
      this.apply('', true);
      return;
    }
    // from the device: a new entry; between subpages: replace it (back always returns to the device)
    if (depth() >= 1) history.replaceState({ pp: depth() }, '', url(route));
    else history.pushState({ pp: 1 }, '', url(route));
    this.depthNow = depth();
    this.apply(route, true);
  }

  /** Badges in the tab bar: marriage proposals and friend requests on "Freunde". */
  update(proposals: number, requests = 0): void {
    const n = proposals + requests;
    this.badge.hidden = n === 0;
    this.badge.textContent = n ? String(n) : '';
    const a = this.links.get('freunde')!;
    const text = waitingText(proposals, requests);
    if (text) a.setAttribute('aria-description', text);
    else a.removeAttribute('aria-description');
  }

  /** New stickers and patches: they are in the sections behind "Mehr". */
  private showNews(): void {
    const { lexikon, erfolge } = this.panel.news;
    const n = lexikon + erfolge;
    this.moreBadge.hidden = n === 0;
    this.moreBadge.textContent = n ? String(n) : '';
    const a = this.links.get('mehr')!;
    if (n) a.setAttribute('aria-description', newsText(lexikon, erfolge));
    else a.removeAttribute('aria-description');
  }

  private setLayout(): void {
    this.layout = this.wide.matches ? 'wide' : this.land.matches ? 'land' : 'phone';
    document.documentElement.dataset.layout = this.layout;
  }

  /** The panel view for a route: wide screens always show a section (the last one for the device route). */
  private panelView(route: Route): View {
    if (this.layout !== 'wide') return route || 'geraet';
    if (route) return route;
    const cur = this.panel.current;
    return cur === 'geraet' || cur === 'mehr' ? 'laden' : cur;
  }

  /** `move`: the player went there, so the views change visibly (not at the start or when the window is turned). */
  private apply(route: Route, focus: boolean, move = true): void {
    this.route = route;
    this.toFocus ||= focus;
    // device shortcuts only while the device is the active view (always on wide screens)
    this.device.keysActive = this.layout !== 'phone' || route === '';
    const active: Route = MORE.some((m) => m.id === route) ? 'mehr' : route;
    for (const [r, a] of this.links) {
      if (r === active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    settle();
    const way = this.way();
    if (move && way) sfx.page();
    if (move && (way === 'up' || way === 'down') && visible()) this.cover(way);
    else this.show(move);
  }

  /** The way from the view on the screen to the current route (null: it is there). */
  private way(): 'up' | 'down' | 'next' | 'prev' | null {
    const from = this.panel.current;
    const to = this.panelView(this.route);
    if (from === to) return null;
    if (this.layout === 'phone' && from === 'geraet') return 'up';
    if (this.layout === 'phone' && to === 'geraet') return 'down';
    const order = this.layout === 'wide' ? ORDER_WIDE : ORDER;
    return order.indexOf(to) > order.indexOf(from) ? 'next' : 'prev';
  }

  /**
   * Phones: a sheet comes up over the device, or sinks again behind the tab bar. The device view stays as it is under it
   * until it is covered (html[data-sheet], layout.css). "Mehr" has no paper, the room shows through: it comes from the
   * side and pushes the device view out.
   */
  private cover(way: 'up' | 'down'): void {
    const root = document.documentElement;
    const up = way === 'up';
    const view = up ? this.panelView(this.route) : this.panel.current;
    // the message line as it is under a section, moving with the sheet
    const line = document.querySelector('.play > .msgline')!.cloneNode(true) as HTMLElement;
    line.removeAttribute('id');
    line.querySelector('[role]')?.removeAttribute('role');
    const strip = h('div', { class: 'strip', 'aria-hidden': 'true', inert: true }, line);
    root.dataset.view = 'geraet';
    root.dataset.sheet = way;
    this.panel.el.after(strip);
    fitLine(line);
    if (up) this.panel.show(view);
    this.arrived();
    const [out, here] = view === 'mehr' ? ['translateX(100%)', 'none'] : [`translateY(${innerHeight}px)`, 'none'];
    const moves = [this.panel.el, strip].map((el): [Element, string, string] => (up ? [el, out, here] : [el, here, out]));
    if (view === 'mehr')
      for (const el of document.querySelectorAll('.topbar, .play')) moves.push(up ? [el, 'none', 'translateX(-100%)'] : [el, 'translateX(-100%)', 'none']);
    glide(moves, 280, () => {
      delete root.dataset.sheet;
      strip.remove();
      if (up) root.dataset.view = view;
      else this.panel.show('geraet');
    });
  }

  /** Puts the current route on the screen. */
  private show(push = false): void {
    const way = this.way();
    document.documentElement.dataset.view = this.route || 'geraet';
    if (way) this.panel.show(this.panelView(this.route), push && (way === 'next' || way === 'prev') ? way : undefined);
    this.arrived();
  }

  private arrived(): void {
    if (this.toFocus) this.focus();
    this.toFocus = false;
    const then = this.then;
    this.then = undefined;
    then?.();
  }

  /** Focus the heading of the view shown now (e.g. after a dialog whose opener is gone or hidden). */
  focus(): void {
    if (this.route === '' && this.layout !== 'wide') this.homeTitle.focus({ preventScroll: true });
    else this.panel.focusTitle();
  }
}

/** "2 Heiratsanträge, 1 Freundschaftsanfrage" (empty when nothing waits). */
export function waitingText(proposals: number, requests: number): string {
  const parts: string[] = [];
  if (proposals) parts.push(`${proposals} ${proposals === 1 ? 'Heiratsantrag' : 'Heiratsanträge'}`);
  if (requests) parts.push(`${requests} ${requests === 1 ? 'Freundschaftsanfrage' : 'Freundschaftsanfragen'}`);
  return parts.join(', ');
}

/** "2 neue Sticker, 1 neuer Aufnäher" (empty when nothing is new). */
export function newsText(stickers: number, patches: number): string {
  const parts: string[] = [];
  if (stickers) parts.push(`${stickers} ${stickers === 1 ? 'neuer' : 'neue'} Sticker`);
  if (patches) parts.push(`${patches} ${patches === 1 ? 'neuer Aufnäher' : 'neue Aufnäher'}`);
  return parts.join(', ');
}

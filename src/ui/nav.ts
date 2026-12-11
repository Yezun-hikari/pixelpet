/**
 * Page navigation. Phones: the device is the home view ("Gerät"); Laden, Schrank, Freunde and Mehr open as
 * full views above it, chosen in a tab bar at the bottom. Each view has a plain #hash (#laden, #schrank, …),
 * opening one from the device pushes a history entry, so the back button / gesture returns to the device.
 * Wide screens: device and panel side by side, the panel's own tabs choose the section (hash replaced, no history).
 */
import type { Device } from './device.ts';
import { h } from './dom.ts';
import { icon, type IconName } from './icons.ts';
import { MORE, TABS, type Panel, type Tab, type View } from './panel.ts';

export type Route = '' | Tab | 'mehr';
type Layout = 'wide' | 'phone' | 'land';

/** Same breakpoints as in style.css ([data-layout]). */
const WIDE = '(min-width: 900px) and (min-height: 600px)';
const LAND = '(orientation: landscape) and (max-height: 560px)';

const ROUTES = new Set<string>(['mehr', ...TABS.map(([id]) => id)]);
const BAR: { route: Route; label: string; icon: IconName }[] = [
  { route: '', label: 'Gerät', icon: 'geraet' },
  { route: 'laden', label: 'Laden', icon: 'laden' },
  { route: 'schrank', label: 'Schrank', icon: 'schrank' },
  { route: 'freunde', label: 'Freunde', icon: 'freunde' },
  { route: 'mehr', label: 'Mehr', icon: 'mehr' },
];

/** The route in the URL; anything else (no hash, #geraet, the skip link's #app) is the device view. */
function readHash(): Route {
  let raw = '';
  try {
    raw = decodeURIComponent(location.hash.replace(/^#/, ''));
  } catch {
    /* malformed escape: device view */
  }
  return ROUTES.has(raw) ? (raw as Route) : '';
}

const url = (r: Route) => `${location.pathname}${location.search}${r ? `#${r}` : ''}`;
/** 1 while a view opened from the device sits on top of it in the history, else 0. */
const depth = (): number => (history.state as { pp?: number } | null)?.pp ?? 0;

export class Nav {
  readonly bar: HTMLElement;
  route: Route = '';
  layout: Layout = 'phone';
  private readonly links = new Map<Route, HTMLAnchorElement>();
  private readonly badge: HTMLElement;
  private readonly wide = matchMedia(WIDE);
  private readonly land = matchMedia(LAND);

  constructor(
    private readonly panel: Panel,
    private readonly device: Device,
    /** Focus target of the device view (its visually hidden heading). */
    private readonly homeTitle: HTMLElement,
  ) {
    this.bar = h('nav', { class: 'tabbar', 'aria-label': 'Hauptnavigation' });
    this.badge = h('span', { class: 'tabbar-badge', 'aria-hidden': 'true', hidden: true });
    for (const b of BAR) {
      const a = h(
        'a',
        { class: 'tabbar-item', href: b.route ? `#${b.route}` : '#geraet', 'data-route': b.route || 'geraet' },
        h('span', { class: 'tabbar-ico' }, icon(b.icon)),
        h('span', { class: 'tabbar-label', text: b.label }),
      );
      if (b.route === 'freunde') a.append(this.badge);
      a.addEventListener('click', (e) => {
        e.preventDefault();
        this.go(b.route);
      });
      this.links.set(b.route, a);
      this.bar.append(a);
    }

    panel.onNavigate = (v: View) => this.go(v === 'geraet' ? '' : v);

    window.addEventListener('popstate', () => this.apply(readHash(), true));
    const relayout = () => {
      this.setLayout();
      this.apply(this.route, false);
    };
    this.wide.addEventListener('change', relayout);
    this.land.addEventListener('change', relayout);

    // phones: Escape closes a subpage (the device keys are off while one is open)
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || this.layout === 'wide' || this.route === '' || e.defaultPrevented) return;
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
    }
    this.apply(start, false);
  }

  /** Open a view (from the tab bar, the panel tabs, the Mehr list or a link inside a view). */
  go(route: Route): void {
    if (route === this.route) {
      this.focus();
      return;
    }
    if (this.layout === 'wide') {
      // side by side: the panel tabs keep the focus (tab pattern), the URL follows without history entries
      history.replaceState({ pp: 0 }, '', url(route));
      this.apply(route, false);
      return;
    }
    if (route === '') {
      // back to the device: undo the subpage entry, so the history stays short (popstate shows the device)
      if (depth() >= 1) {
        history.back();
        return;
      }
      history.replaceState({ pp: 0 }, '', url(''));
      this.apply('', true);
      return;
    }
    // from the device: a new entry; between subpages: replace it (back always returns to the device)
    if (depth() >= 1) history.replaceState({ pp: 1 }, '', url(route));
    else history.pushState({ pp: 1 }, '', url(route));
    this.apply(route, true);
  }

  /** Badges in the tab bar (marriage proposals on "Freunde"). */
  update(proposals: number): void {
    this.badge.hidden = proposals === 0;
    this.badge.textContent = proposals ? String(proposals) : '';
    const a = this.links.get('freunde')!;
    if (proposals) a.setAttribute('aria-description', `${proposals} ${proposals === 1 ? 'Heiratsantrag' : 'Heiratsanträge'}`);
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

  private apply(route: Route, focus: boolean): void {
    this.route = route;
    document.documentElement.dataset.view = route || 'geraet';
    const v = this.panelView(route);
    if (this.panel.current !== v) this.panel.show(v);
    // device shortcuts only while the device is the active view (always on wide screens)
    this.device.keysActive = this.layout === 'wide' || route === '';
    const active: Route = MORE.some((m) => m.id === route) ? 'mehr' : route;
    for (const [r, a] of this.links) {
      if (r === active) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    if (focus) this.focus();
  }

  private focus(): void {
    if (this.route === '' && this.layout !== 'wide') this.homeTitle.focus({ preventScroll: true });
    else this.panel.focusTitle();
  }
}

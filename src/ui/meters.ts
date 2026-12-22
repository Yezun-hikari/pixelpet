/**
 * How the pet is, at a glance: three small gauges (hunger, mood, health) at the end of the message line. They move when
 * a value changes; exact numbers are in the label. Hidden while there is no pet to look after.
 */
import type { Game } from '../game/types.ts';
import { hatched } from '../game/sim.ts';
import { HUNGRY } from '../game/rules.ts';
import { h } from './dom.ts';
import { play } from './motion.ts';

export type Stat = 'hunger' | 'happy' | 'health';
export const STAT_NAME: Record<Stat | 'discipline', string> = { hunger: 'Hunger', happy: 'Laune', health: 'Gesundheit', discipline: 'Disziplin' };

/** 9×8 pixel pictures, printed in the gauge's colour: a drumstick, a smile, a heart. */
const GLYPH: Record<Stat, string[]> = {
  hunger: ['....####.', '...######', '...######', '...######', '...#####.', '.#####...', '###......', '.##......'],
  happy: ['.##...##.', '.##...##.', '.##...##.', '.........', '##.....##', '.##...##.', '..#####..', '.........'],
  health: ['.##...##.', '####.####', '#########', '#########', '.#######.', '..#####..', '...###...', '....#....'],
};
const outline = (rows: string[]): string => rows.flatMap((r, y) => [...r.matchAll(/#+/g)].map((m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`)).join('');
const NS = 'http://www.w3.org/2000/svg';

export class Meters {
  readonly el: HTMLElement;
  private readonly rows = new Map<Stat, { el: HTMLElement; fill: HTMLElement }>();
  private readonly was = new Map<Stat, number>();
  private key = '';
  private pet = '';

  constructor() {
    this.el = h('div', { class: 'meters', role: 'img', hidden: true });
    for (const s of ['hunger', 'happy', 'health'] as const) {
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 9 8');
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', outline(GLYPH[s]));
      svg.append(p);
      const fill = h('span', { class: 'meter-fill' });
      const el = h('span', { class: `meter ${s}` }, svg, h('span', { class: 'meter-bar' }, fill));
      this.rows.set(s, { el, fill });
      this.el.append(el);
    }
  }

  update(g: Game): void {
    const p = g.pet;
    const shown = hatched(p) && !g.daycare;
    const key = shown ? `${p.id}|${Math.round(p.hunger)}|${Math.round(p.happy)}|${Math.round(p.health)}` : '';
    if (key === this.key) return;
    this.key = key;
    this.el.hidden = !shown;
    if (!shown) return;
    const fresh = p.id !== this.pet;
    this.pet = p.id;
    for (const [s, { el, fill }] of this.rows) {
      const v = Math.round(p[s]);
      const d = v - (this.was.get(s) ?? v);
      this.was.set(s, v);
      // a sliver stays visible above zero
      fill.style.transform = `scaleX(${v <= 0 ? 0 : Math.max(0.06, v / 100)})`;
      el.classList.toggle('low', v <= HUNGRY);
      // (the slow loss of every minute is no event)
      if (!fresh && Math.abs(d) >= 3) play(el, d > 0 ? 'up' : 'down', 700);
    }
    const label = [...this.rows.keys()].map((s) => `${STAT_NAME[s]} ${Math.round(p[s])} %`).join(', ');
    this.el.setAttribute('aria-label', label);
    this.el.title = label;
  }
}

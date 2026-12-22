/**
 * Pixelpet's own line icons (24×24 grid, 1.9 px stroke, round caps), drawn with currentColor.
 * Device icons (printed on the shell) and the icons of the panel tabs, header and toasts.
 * Built with createElementNS – no innerHTML anywhere.
 */

type Shape = [tag: 'path' | 'circle' | 'rect' | 'g', attrs: Record<string, string | number>, children?: Shape[]];

const P = (d: string, extra: Record<string, string | number> = {}): Shape => ['path', { d, ...extra }];
const DOT = (cx: number, cy: number, r = 1.15): Shape => ['circle', { cx, cy, r, fill: 'currentColor', stroke: 'none' }];

export const ICON = {
  // ---------- device ----------
  feed: [P('M5.5 3v5a3 3 0 0 0 6 0V3'), P('M8.5 3v18'), P('M17.5 21V3c-2.3 1.4-3.5 4.2-3.5 7.4 0 1.6 1.2 2.6 3.5 2.6')],
  light: [
    P('M9.3 15.8c0-1.3-.6-2.1-1.5-3A5.9 5.9 0 1 1 16.2 12.8c-.9.9-1.5 1.7-1.5 3'),
    P('M9.3 18.2h5.4'),
    P('M10.5 21h3'),
    P('M12 6.4a2.6 2.6 0 0 0-2.6 2.6', { 'stroke-width': 1.5, opacity: 0.7 }),
  ],
  play: [['circle', { cx: 12, cy: 12, r: 8.6 }], P('M5.6 6.3c3.2 2.4 3.2 9 0 11.4'), P('M18.4 6.3c-3.2 2.4-3.2 9 0 11.4')],
  medicine: [
    ['g', { transform: 'rotate(-45 12 12)' }, [['rect', { x: 3.4, y: 8.4, width: 17.2, height: 7.2, rx: 3.6 }], P('M12 8.4v7.2'), P('M6.4 10.6h2.6', { 'stroke-width': 1.4, opacity: 0.7 })]],
  ],
  clean: [
    P('M20.5 3.5 13 11'),
    P('M10.6 9.4 14.6 13.4 13 18.6 9 21 3 15l2.4-4z'),
    P('M7 17.2l2.6-2.6M9.6 19.6l2-2', { 'stroke-width': 1.5 }),
    P('M4.6 4.2v2.4M3.4 5.4h2.4M19 16v2.4M17.8 17.2h2.4', { 'stroke-width': 1.5 }),
  ],
  status: [P('M3.8 16.5a8.2 8.2 0 0 1 16.4 0'), P('M12 16.5l3.8-4.6'), DOT(12, 16.5, 1.6), P('M12 8.3v1.6M6.2 10.7l1.1 1.1M17.8 10.7l-1.1 1.1', { 'stroke-width': 1.6 }), P('M4 20.2h16')],
  discipline: [P('M2.5 9.4 12 5l9.5 4.4L12 13.8z'), P('M6.5 11.5v4.1c0 1.6 2.5 3.1 5.5 3.1s5.5-1.5 5.5-3.1v-4.1'), P('M21.5 9.4v5.2'), DOT(21.5, 15.6, 1)],
  call: [P('M5.2 4.4h13.6a2.2 2.2 0 0 1 2.2 2.2v8.6a2.2 2.2 0 0 1-2.2 2.2h-7.3L7 20.8v-3.4H5.2A2.2 2.2 0 0 1 3 15.2V6.6a2.2 2.2 0 0 1 2.2-2.2z'), P('M12 7.6v4.6'), DOT(12, 14.6)],

  // ---------- navigation ----------
  geraet: [P('M12 2.6c4.6 0 7.6 5 7.6 10.2 0 4.9-3.3 8.6-7.6 8.6s-7.6-3.7-7.6-8.6C4.4 7.6 7.4 2.6 12 2.6z'), ['rect', { x: 8.2, y: 8.4, width: 7.6, height: 5.6, rx: 1 }], DOT(9.6, 17.4, 0.95), DOT(12, 18, 0.95), DOT(14.4, 17.4, 0.95)],
  mehr: [['rect', { x: 4, y: 4, width: 6.5, height: 6.5, rx: 1.4 }], ['rect', { x: 13.5, y: 4, width: 6.5, height: 6.5, rx: 1.4 }], ['rect', { x: 4, y: 13.5, width: 6.5, height: 6.5, rx: 1.4 }], ['rect', { x: 13.5, y: 13.5, width: 6.5, height: 6.5, rx: 1.4 }]],
  back: [P('M14.5 5.5 8 12l6.5 6.5')],
  chevron: [P('M9.5 5.5 16 12l-6.5 6.5')],

  // ---------- panel tabs ----------
  laden: [P('M5.2 8h13.6l-1 11.4a1.8 1.8 0 0 1-1.8 1.6H8a1.8 1.8 0 0 1-1.8-1.6z'), P('M8.8 10.5V7a3.2 3.2 0 0 1 6.4 0v3.5')],
  schrank: [P('M12 7.6V7a2 2 0 1 1 2 2c-1 0-2 .7-2 1.6l8.6 6.1c.9.7.4 2.1-.7 2.1H4.1c-1.1 0-1.6-1.4-.7-2.1L12 10.6')],
  lexikon: [P('M4 5.2c2.8-1.3 5.6-1.3 8 .6v14c-2.4-1.9-5.2-1.9-8-.6z'), P('M20 5.2c-2.8-1.3-5.6-1.3-8 .6v14c2.4-1.9 5.2-1.9 8-.6z')],
  erfolge: [P('M7.5 4h9v5.2a4.5 4.5 0 0 1-9 0z'), P('M7.5 6H4.5v1.2A3.2 3.2 0 0 0 7.7 10.4M16.5 6h3v1.2a3.2 3.2 0 0 1-3.2 3.2'), P('M12 13.7v3.3'), P('M8.5 20.2h7l-.8-3.2H9.3z')],
  tagebuch: [P('M6 3.5h10.5a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H6z'), P('M6 3.5v17'), P('M9.5 8h5M9.5 11.5h5', { 'stroke-width': 1.6 }), P('M3.8 7h3.4M3.8 12h3.4M3.8 17h3.4', { 'stroke-width': 1.6 })],
  freunde: [['circle', { cx: 9, cy: 8.2, r: 3.3 }], P('M3 19.5c.5-3.4 3-5.4 6-5.4s5.5 2 6 5.4'), P('M15.4 5.3a3 3 0 0 1 0 5.8M17.4 14.4c2 .7 3.3 2.4 3.6 5.1')],
  rangliste: [P('M9 20.5V9.5h6v11'), P('M3.5 20.5v-6.5H9M15 16.5h5.5v4'), P('M2.5 20.5h19'), P('M12 3.2l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z', { 'stroke-width': 1.3 })],
  optionen: [
    ['circle', { cx: 12, cy: 12, r: 3 }],
    P(
      'M12 2.8l1.6 2.3 2.7-.6.6 2.7 2.4 1.4-.9 2.6 1.8 2.1-2.1 1.8.2 2.8-2.8.3-1.3 2.4-2.6-1.1-2.6 1.1-1.3-2.4-2.8-.3.2-2.8L3.7 13.3l1.8-2.1-.9-2.6L7 7.2l.6-2.7 2.7.6z',
    ),
  ],
  hilfe: [['circle', { cx: 12, cy: 12, r: 8.6 }], P('M9.4 9.5a2.6 2.6 0 1 1 3.7 2.4c-.7.3-1.1.9-1.1 1.6v.4'), DOT(12, 16.6)],

  // ---------- misc ----------
  coin: [['circle', { cx: 12, cy: 12, r: 8.6 }], ['circle', { cx: 12, cy: 12, r: 5.4, 'stroke-width': 1.4, opacity: 0.7 }], P('M12 9.2v5.6', { 'stroke-width': 1.7 })],
  check: [P('M5 12.5l4.5 4.5L19 7.5')],
  lock: [['rect', { x: 5, y: 10.5, width: 14, height: 10, rx: 2.4 }], P('M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5')],
  star: [P('M12 3.4l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.7l-5.2 2.8 1-5.8L3.5 9.6l5.9-.8z')],
  heart: [P('M12 20s-7.5-4.6-7.5-10.1A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z')],
  info: [['circle', { cx: 12, cy: 12, r: 8.6 }], P('M12 11v5.2'), DOT(12, 7.9)],
  alert: [P('M10.3 4.6 2.9 17.6A2 2 0 0 0 4.6 20.6h14.8a2 2 0 0 0 1.7-3L13.7 4.6a2 2 0 0 0-3.4 0z'), P('M12 9.4v4.4'), DOT(12, 16.8)],
  close: [P('M6.5 6.5l11 11M17.5 6.5l-11 11')],
  gift: [['rect', { x: 3.8, y: 8.6, width: 16.4, height: 4, rx: 1 }], P('M5.4 12.6v6.4a1.4 1.4 0 0 0 1.4 1.4h10.4a1.4 1.4 0 0 0 1.4-1.4v-6.4M12 8.6v11.8'), P('M12 8.6C10.6 5 7 4.6 7 6.8c0 1.4 2.4 1.8 5 1.8zM12 8.6c1.4-3.6 5-4 5-1.8 0 1.4-2.4 1.8-5 1.8z')],
  user: [['circle', { cx: 12, cy: 8.5, r: 3.8 }], P('M4.5 20.2c.7-4 3.7-6.2 7.5-6.2s6.8 2.2 7.5 6.2')],
  palette: [P('M12 3.5a8.5 8.5 0 0 0 0 17c1.3 0 1.9-.8 1.9-1.7 0-1.3-1.1-1.6-1.1-2.7 0-.9.7-1.6 1.7-1.6h2.2a3.8 3.8 0 0 0 3.8-3.8c0-4-3.8-7.2-8.5-7.2z'), DOT(7.6, 11.4), DOT(9.6, 7.6), DOT(14.2, 7.4), DOT(17, 10.6)],
  download: [P('M12 4v11M7.5 10.8 12 15.3l4.5-4.5'), P('M4.5 19.5h15')],
  upload: [P('M12 15.5v-11M7.5 8.7 12 4.2l4.5 4.5'), P('M4.5 19.5h15')],
  trash: [P('M4.5 7h15M9.5 7V4.8h5V7'), P('M6.5 7l.9 12.2a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5L17.5 7'), P('M10.3 10.6v6.4M13.7 10.6v6.4', { 'stroke-width': 1.5 })],
  sun: [['circle', { cx: 12, cy: 12, r: 4 }], P('M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4')],
  dice: [['rect', { x: 4, y: 4, width: 16, height: 16, rx: 3.5 }], DOT(8.6, 8.6, 1.3), DOT(15.4, 8.6, 1.3), DOT(12, 12, 1.3), DOT(8.6, 15.4, 1.3), DOT(15.4, 15.4, 1.3)],
  ring: [['circle', { cx: 12, cy: 14.6, r: 6 }], P('M9.2 4.2h5.6l1.8 2.4L12 9.4 7.4 6.6z')],
  pause: [['circle', { cx: 12, cy: 12, r: 8.6 }], P('M10 9v6M14 9v6')],
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof ICON;

const NS = 'http://www.w3.org/2000/svg';

function build(shape: Shape): SVGElement {
  const [tag, attrs, children] = shape;
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of children ?? []) el.append(build(c));
  return el;
}

/** An inline SVG icon; decorative (aria-hidden) unless a label is given. */
export function icon(name: IconName, opts: { size?: number; label?: string; class?: string } = {}): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.9');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', `ico${opts.class ? ` ${opts.class}` : ''}`);
  if (opts.size) {
    svg.setAttribute('width', String(opts.size));
    svg.setAttribute('height', String(opts.size));
  }
  if (opts.label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', opts.label);
  } else svg.setAttribute('aria-hidden', 'true');
  for (const s of ICON[name] as Shape[]) svg.append(build(s));
  return svg;
}

/** A flat coin, lit from the upper left like everything in the room. */
export function coinMark(): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 20 20');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'coin');
  const parts: Shape[] = [
    ['circle', { cx: 10.6, cy: 11, r: 8.8, class: 'coin-side' }],
    ['circle', { cx: 9.6, cy: 9.6, r: 8.8, class: 'coin-face' }],
    P('M15.9 3.4A8.800 8.800 0 1 1 3.400 15.900A10.500 10.500 0 0 0 15.900 3.400z', { class: 'coin-dark' }),
    P('M9.600 5l4.600 4.600-4.600 4.600L5 9.600z', { class: 'coin-print' }),
  ];
  for (const s of parts) svg.append(build(s));
  return svg;
}

/** The five destinations of the phone's tab bar as small flat objects (colours: src/styles/nav.css). */
const THING = {
  geraet: [
    P('M14 2.500C20 2.500 24 9.500 24 16S20 26 14 26S4 22.500 4 16S8 2.500 14 2.500z', { class: 't1' }),
    P('M19 4.600C22.200 7.300 24 11.800 24 16c0 6.500-4 10-10 10c-2.600 0-4.800-.6-6.500-1.800C17 23 21 15 19 4.600z', { class: 't1d' }),
    ['rect', { x: 8, y: 9, width: 12, height: 8.500, rx: 1.500, class: 't2' }],
    ['circle', { cx: 10, cy: 21.500, r: 1.500, class: 't3' }],
    ['circle', { cx: 14, cy: 22.300, r: 1.500, class: 't3' }],
    ['circle', { cx: 18, cy: 21.500, r: 1.500, class: 't3' }],
  ],
  laden: [
    P('M9.500 10V7a4.500 4.500 0 0 1 9 0v3', { class: 'tline' }),
    P('M4 9h20l1.500 17h-23z', { class: 't1' }),
    P('M19 9h5l1.500 17H18z', { class: 't1d' }),
    P('M9 13h10v7H9z', { class: 't3' }),
  ],
  schrank: [P('M14 9V7.500a2.500 2.500 0 1 0-2.500-2.500', { class: 'tline' }), P('M14 8l12 9.500c1.500 1.300.7 3.500-1.200 3.500H3.200c-1.900 0-2.700-2.200-1.200-3.500zM14 12.200l-7.600 5.800h15.200z', { class: 't1', 'fill-rule': 'evenodd' })],
  freunde: [
    P('M2 5h24v18H2z', { class: 't3' }),
    P('M15.500 5v18H2V5z', { class: 't1' }),
    P('M2 23v-6l5-4 4 4 2-1.500 2.500 2V23z', { class: 't1d' }),
    P('M20 8h4v5h-4z', { class: 't1' }),
    P('M18 16.500h6M18 19.500h6', { class: 'tthin' }),
  ],
  mehr: [P('M3 20h22v5H3z', { class: 't1' }), P('M5 13.500h20v5H5z', { class: 't3' }), P('M3 7h19v5H3z', { class: 't1' }), P('M20 20h5v5h-5zM18 7h4v5h-4z', { class: 't1d' })],
} satisfies Record<string, Shape[]>;

export function thing(name: keyof typeof THING): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 28 28');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'thing');
  for (const s of THING[name] as Shape[]) svg.append(build(s));
  return svg;
}

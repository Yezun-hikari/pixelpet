/**
 * Pixelpet's own pictograms: solid shapes on a 24×24 grid in one ink (currentColor), the way they are pad-printed
 * on the shell. Inner details are cut out of the shape (even-odd), never drawn as a second colour.
 * Built with createElementNS – no innerHTML anywhere.
 */

type Shape = [tag: 'path' | 'circle' | 'g', attrs: Record<string, string | number>, children?: Shape[]];

const P = (d: string): Shape => ['path', { d }];
/** An open line, for the few signs that are a line by nature (question mark, cross, tick). */
const S = (d: string, w = 2.6): Shape => ['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': w }];
const C = (cx: number, cy: number, r: number): Shape => ['circle', { cx, cy, r }];

export const ICON = {
  // ---------- device ----------
  feed: [P('M4.6 2.5h1.5v6h1.2v-6h1.6v6h1.2v-6h1.5v7a3.4 3.4 0 0 1-2.2 3.2v8.8H6.8v-8.8a3.4 3.4 0 0 1-2.2-3.2z'), P('M18.8 2.5v19h-2.6v-7.7h-2.4c0-6.2 1.5-10 5-11.3z')],
  light: [P('M12 1.8a7.2 7.2 0 0 0-4.3 13c.8.7 1.2 1.3 1.2 2.1h6.2c0-.8.4-1.4 1.2-2.1A7.2 7.2 0 0 0 12 1.8z'), P('M8.9 18.2h6.2v1.6H8.9z'), P('M10 21h4v1.4h-4z')],
  play: [
    P('M7.2 4.1c2.9 4.6 2.9 11.2 0 15.8a9.2 9.2 0 0 0 9.6 0c-2.9-4.6-2.9-11.2 0-15.8a9.2 9.2 0 0 0-9.6 0z'),
    P('M5.6 5.3a9.2 9.2 0 0 0 0 13.4c2.3-3.9 2.3-9.5 0-13.4z'),
    P('M18.4 5.3a9.2 9.2 0 0 1 0 13.4c-2.3-3.9-2.3-9.5 0-13.4z'),
  ],
  medicine: [['g', { transform: 'rotate(-45 12 12)' }, [P('M11.2 7.4H6.4a4.6 4.6 0 0 0 0 9.2h4.8z'), P('M12.8 7.4h4.8a4.6 4.6 0 0 1 0 9.2h-4.8zM14.6 9.2v1.5h3.2V9.2z')]]],
  clean: [['g', { transform: 'rotate(38 12 12)' }, [P('M11 .4h2v11h-2z'), P('M7.6 12.6h8.8v2.6H7.6z'), P('M7.2 16.4h9.6l1.6 6.8h-3.2l-.7-3-.6 3h-3.8l-.6-3-.7 3H5.6z')]]],
  status: [P('M12 4.2A10 10 0 0 0 2 14.2v4.6h20v-4.6a10 10 0 0 0-10-10zM16.6 8.6 13.5 15a1.8 1.8 0 1 1-2.6-1.7z')],
  discipline: [P('M12 3.6.8 8.8 12 14l11.2-5.2z'), P('M5.6 12.6v4.2c0 1.9 2.8 3.4 6.4 3.4s6.4-1.5 6.4-3.4v-4.2l-6.4 3z'), P('M20.6 11.4h1.6v6h-1.6z')],
  call: [P('M4 3h16a2.2 2.2 0 0 1 2.2 2.2v10.2a2.2 2.2 0 0 1-2.2 2.2h-8.4L6.8 22v-4.4H4a2.2 2.2 0 0 1-2.2-2.2V5.2A2.2 2.2 0 0 1 4 3zM10.9 5.8v5.8h2.2V5.8zM10.9 13v2.2h2.2V13z')],

  // ---------- navigation ----------
  geraet: [P('M12 1.8c5.8 0 8.8 5.4 8.8 11.6 0 5.2-3.4 8.8-8.8 8.8s-8.8-3.6-8.8-8.8C3.2 7.2 6.2 1.8 12 1.8zM7 7.4v6.8h10V7.4zM7.8 16.4v2h2v-2zM11 17v2h2v-2zM14.2 16.4v2h2v-2z')],
  mehr: [P('M3 5h18v2.6H3z'), P('M3 10.7h18v2.6H3z'), P('M3 16.4h18V19H3z')],
  back: [P('M15.8 3.8 17.6 5.6 11.2 12l6.4 6.4-1.8 1.8L7.6 12z')],
  chevron: [P('M8.2 3.8 6.4 5.6l6.4 6.4-6.4 6.4 1.8 1.8 8.2-8.2z')],
  laden: [P('M4.4 8.4h3.4V6.6a4.2 4.2 0 0 1 8.4 0v1.8h3.4l1.2 13.2H3.2zM9.6 8.4h4.8V6.6a2.4 2.4 0 0 0-4.8 0z')],
  schrank: [P('M8 3 1.8 6.6l2.1 5.2 2.6-1V21h11V10.8l2.6 1 2.1-5.2L16 3c-.6 1.9-2.1 2.9-4 2.9S8.6 4.9 8 3z')],
  freunde: [C(8.8, 7.6, 4), P('M1.4 20.4c.3-4.6 3.2-7.4 7.4-7.4s7.1 2.8 7.4 7.4z'), P('M15.2 4.4a3.4 3.4 0 1 1-.6 6.4 6 6 0 0 0 .6-6.4z'), P('M18 20.4h4.8c-.2-4.1-2.5-6.6-6-6.7a9.6 9.6 0 0 1 1.2 6.7z')],
  hilfe: [S('M7.6 8.2A4.5 4.5 0 1 1 14 12.3c-1.4.7-2 1.5-2 3v.7', 2.8), C(12, 20.2, 1.8)],

  // ---------- signs ----------
  coin: [P('M12 2.4a9.6 9.6 0 1 0 0 19.2 9.6 9.6 0 0 0 0-19.2zM10.6 7.4v9.2h2.8V7.4z')],
  check: [S('M4.4 12.8 9.8 18 19.8 6.4', 3)],
  star: [P('M12 1.8 15 8.6l7.4.8-5.5 5 1.5 7.3-6.4-3.7-6.4 3.7 1.5-7.3-5.5-5L9 8.6z')],
  heart: [P('M12 21.2C5.6 16.8 2 13 2 8.6A5.4 5.4 0 0 1 12 5.8a5.4 5.4 0 0 1 10 2.8c0 4.4-3.6 8.2-10 12.6z')],
  info: [P('M12 2.4a9.6 9.6 0 1 0 0 19.2 9.6 9.6 0 0 0 0-19.2zM10.8 6.4v2.4h2.4V6.4zM10.8 10.4v7.2h2.4v-7.2z')],
  alert: [P('M12 1.8 23 21.4H1zM10.8 8.6v6.2h2.4V8.6zM10.8 16.4v2.4h2.4v-2.4z')],
  close: [S('M5 5l14 14M19 5 5 19', 2.4)],
  gift: [P('M2.6 7.4h8.6v4.4H2.6z'), P('M12.8 7.4h8.6v4.4h-8.6z'), P('M4 13.2h7.2v8.4H4z'), P('M12.8 13.2H20v8.4h-7.2z'), P('M11.4 6.4C9 6.4 6.4 5.8 6.4 3.8c0-2.4 4-2.2 5.6 1 1.6-3.2 5.6-3.4 5.6-1 0 2-2.6 2.6-5 2.6z')],
  user: [C(12, 7.4, 4.8), P('M2.8 21.6c.4-5.4 4-8.4 9.2-8.4s8.8 3 9.2 8.4z')],
  sun: [C(12, 12, 4.6), S('M12 1.6v3M12 19.4v3M1.6 12h3M19.4 12h3M4.6 4.6l2.2 2.2M17.2 17.2l2.2 2.2M4.6 19.4l2.2-2.2M17.2 6.8l2.2-2.2', 2.2)],
  ring: [P('M8 1.8h8l2.2 3L12 9.6 5.8 4.8z'), P('M9.2 9A7 7 0 1 0 14.8 9L13 10.5a4.6 4.6 0 1 1-2 0z')],
  pause: [P('M5.4 3.6H10v16.8H5.4z'), P('M14 3.6h4.6v16.8H14z')],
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

/** An inline SVG icon; decorative (aria-hidden). */
export function icon(name: IconName): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('fill-rule', 'evenodd');
  svg.setAttribute('class', 'ico');
  svg.setAttribute('aria-hidden', 'true');
  for (const s of ICON[name] as Shape[]) svg.append(build(s));
  return svg;
}

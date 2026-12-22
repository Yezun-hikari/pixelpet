/**
 * Pixelpet's pictograms (24×24 grid): one solid set, cut like a stencil – no outlines, details are holes in the shape.
 * Used on the shell of the device and on the printed card. Built with createElementNS – no innerHTML anywhere.
 */

type Shape = string | [d: string, transform: string];

const DISC = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const HEART = 'M12 21.5 2.7 12A5.6 5.6 0 0 1 10.6 4.1L12 5.5l1.4-1.4A5.6 5.6 0 0 1 21.3 12z';

export const ICON = {
  // ---------- device ----------
  feed: ['M4.5 2h2v6H8V2h2v6h1.5V2h2v7.5a4.3 4.3 0 0 1-3 4.1V22h-3v-8.4a4.3 4.3 0 0 1-3-4.1z', 'M20 2v20h-3v-7.5h-2.2V9c0-4 2-7 5.2-7z'],
  light: ['M12 1.5a7.5 7.5 0 0 0-4.6 13.4c1 .8 1.6 1.7 1.6 2.8h6c0-1.1.6-2 1.6-2.8A7.5 7.5 0 0 0 12 1.5zM12 4.2v2A2.8 2.8 0 0 0 9.2 9h-2A4.8 4.8 0 0 1 12 4.2z', 'M9 18.9h6v1.7H9zM10 21.5h4V23h-4z'],
  play: [`${DISC(12, 12, 10.2)}M4.3 5.7a9.5 9.5 0 0 1 0 12.6l1.4 1.4a11.5 11.5 0 0 0 0-15.4zM19.7 5.7a9.5 9.5 0 0 0 0 12.6l-1.4 1.4a11.5 11.5 0 0 1 0-15.4z`],
  medicine: [['M5.5 7.3h5.7v9.4H5.5a4.7 4.7 0 0 1 0-9.4zM12.8 7.3h5.7a4.7 4.7 0 0 1 0 9.4h-5.7zM14.7 9.2v5.6h3.8a2.8 2.8 0 0 0 0-5.6z', 'rotate(-45 12 12)']],
  clean: ['M19.8 1.3l2.9 2.9-6.8 6.8-2.9-2.9z', 'M11.7 7.5l4.8 4.8c.5 4.3-2.5 7.8-6 10.2L1.5 13.5c2.4-3.5 5.9-6.5 10.2-6zM5.6 14.3l4.1 4.1 1.2-1.2-4.1-4.1z'],
  status: ['M12 3.5A10.5 10.5 0 0 0 1.5 14v4h21v-4A10.5 10.5 0 0 0 12 3.5zM17.3 7.2l1.3 1.1-4.5 6.4a2.2 2.2 0 1 1-1.7-1.4z', 'M1.5 19.6h21V22h-21z'],
  discipline: ['M12 3 .8 8.6 12 14.2l8.3-4.1V17h2.2V8.6z', 'M5.3 12.7v4.5c0 1.7 3 3.5 6.7 3.5s6.7-1.8 6.7-3.5v-4.5L12 16z'],
  call: ['M2 2.5h20v14.5h-9.3L7 22.5V17H2zM10.6 5h2.8v5.7h-2.8zM10.6 12h2.8v2.5h-2.8z'],

  // ---------- navigation ----------
  geraet: [`M12 1.3c5.5 0 9.2 6.7 9.2 12.2S17.2 22.7 12 22.7 2.8 19 2.8 13.5 6.5 1.3 12 1.3zM7.3 7.5h9.4v7H7.3z${DISC(8.2, 17.7, 1.2)}${DISC(12, 18.5, 1.2)}${DISC(15.8, 17.7, 1.2)}`],
  mehr: ['M2.5 2.5h8.5V11H2.5zM13 2.5h8.5V11H13zM2.5 13h8.5v8.5H2.5zM13 13h8.5v8.5H13z'],
  back: ['M15.5 2.5l3 3L12 12l6.5 6.5-3 3L6 12z'],

  // ---------- sections ----------
  laden: ['M3.4 7.5h17.2L22.2 22H1.8zM7.3 10.5a4.7 4.7 0 0 0 9.4 0h-2.2a2.5 2.5 0 0 1-5 0z', 'M6.8 7.5v-1a5.2 5.2 0 0 1 10.4 0v1h-2.4v-1a2.8 2.8 0 0 0-5.6 0v1z'],
  schrank: ['M12 1.8a3.7 3.7 0 0 0-3.7 3.7h2.5A1.2 1.2 0 1 1 12 6.7c-.8 0-1.4.6-1.4 1.4v1.2L1.5 16.2C0 17.5.9 20 2.9 20h18.2c2 0 2.9-2.5 1.4-3.8l-9.3-7A3.7 3.7 0 0 0 12 1.8zM12 11.7l7.3 5.5H4.7z'],
  lexikon: ['M1.5 4c3.6-1.4 7.1-1.1 9.7.8v16.7C8.6 19.8 5.1 19.5 1.5 20.7zM22.5 4c-3.6-1.4-7.1-1.1-9.7.8v16.7c2.6-1.7 6.1-2 9.7-.8z'],
  erfolge: ['M6 2h12v2h4.3v3.6a5 5 0 0 1-4.9 5 6.6 6.6 0 0 1-3.8 2.5V18H17v4H7v-4h3.4v-2.9a6.6 6.6 0 0 1-3.8-2.5 5 5 0 0 1-4.9-5V4H6zM6 6.2H4v1.4c0 1.3.8 2.3 2.1 2.7zM18 6.2v4.1c1.2-.4 2-1.4 2-2.7V6.2z'],
  tagebuch: ['M5.5 1.5H21v21H5.5zM9 6h8.5v2.2H9zM9 10.9h8.5v2.2H9zM9 15.8h5.5V18H9z', 'M2.2 4.5h2v3h-2zM2.2 10.5h2v3h-2zM2.2 16.5h2v3h-2z'],
  freunde: [DISC(8.5, 7.3, 4.2), 'M.8 21.5c0-5 3-8.5 7.7-8.5s7.7 3.5 7.7 8.5z', 'M14.3 3.3a4.2 4.2 0 1 1 0 8 6.3 6.3 0 0 0 0-8zM16 13.1c4.3 0 7.2 3.4 7.2 8.4h-5c0-3.5-.8-6.3-2.7-8.3z'],
  rangliste: ['M8.3 8h7.4v14H8.3zM.8 13H7v9H.8zM17 16h6.2v6H17z', 'M12 .8l2.7 2.7L12 6.2 9.3 3.5z'],
  optionen: ['M1.5 4.2h9v3h-9zM17 4.2h5.5v3H17zM1.5 10.5H5v3H1.5zM11.5 10.5h11v3h-11zM1.5 16.8h11.2v3H1.5zM19.2 16.8h3.3v3h-3.3z', 'M12 2.2h3.5v7H12zM6.5 8.5H10v7H6.5zM14.2 14.8h3.5v7h-3.5z'],
  hilfe: ['M1.8 1.8h20.4v20.4H1.8zM7.5 9.3a4.5 4.5 0 1 1 6.8 3.9c-.7.4-.9.8-.9 1.7h-2.8c0-2.1.5-3 2-3.9a1.7 1.7 0 1 0-2.5-1.7zM10.6 16.3h2.8V19h-2.8z'],

  // ---------- misc ----------
  coin: [`${DISC(12, 12, 10.2)}M8.7 8.7h6.6v6.6H8.7z`],
  check: ['M9.3 20.5 1.5 12.7l3-3 4.8 4.8L19.5 4.3l3 3z'],
  star: ['M12 1.3l3.2 7 7.6.9-5.6 5.2 1.5 7.5L12 18.2l-6.7 3.7 1.5-7.5L1.2 9.2l7.6-.9z'],
  heart: [HEART],
  info: ['M1.8 1.8h20.4v20.4H1.8zM10.5 5h3v3h-3zM10.5 10h3v9h-3z'],
  alert: ['M12 1.5 23.3 21.7H.7zM10.6 8.3h2.8v6.2h-2.8zM10.6 16.1h2.8v2.7h-2.8z'],
  close: ['M5 2.3l7 7 7-7L21.7 5l-7 7 7 7-2.7 2.7-7-7-7 7L2.3 19l7-7-7-7z'],
  gift: ['M1.8 7h9.3v4H1.8zM12.9 7h9.3v4h-9.3zM3.3 12.6h7.8V22H3.3zM12.9 12.6h7.8V22h-7.8z', 'M12 6.2C10.5 2.5 8.8.9 6.7 1.3c-2.3.5-2.1 4.1.4 4.9zM12 6.2c1.5-3.7 3.2-5.3 5.3-4.9 2.3.5 2.1 4.1-.4 4.9z'],
  user: [DISC(12, 7.2, 5), 'M2.5 22c0-5.4 3.8-8.8 9.5-8.8s9.5 3.4 9.5 8.8z'],
  download: ['M9.7 1.8h4.6v8.2h5.2L12 17.6 4.5 10h5.2zM2.5 19.2h19V22h-19z'],
  upload: ['M12 1.5l7.5 7.6h-5.2v8.2H9.7V9.1H4.5zM2.5 19.2h19V22h-19z'],
  trash: ['M8.8 1.3h6.4V4h6.3v3h-19V4h6.3z', 'M4 8.6h16l-1.2 14H5.2zM8.6 11.2l.5 8.8h1.9l-.4-8.8zM15.4 11.2l-.5 8.8H13l.4-8.8z'],
  ring: [`${DISC(12, 15, 7.7)}${DISC(12, 15, 4.7)}`, 'M8.3 1h7.4l2.3 3-6 5-6-5z'],
  pause: [`${DISC(12, 12, 10.2)}M8 7.3h2.9v9.4H8zM13.1 7.3H16v9.4h-2.9z`],

  // ---------- bonus card ----------
  egg: ['M12 1.3c5.2 0 8.8 6.8 8.8 12.6 0 5.5-3.6 8.8-8.8 8.8s-8.8-3.3-8.8-8.8C3.2 8.1 6.8 1.3 12 1.3zM3.3 12v2.7l3 2.5 2.9-3 2.8 3 2.8-3 2.9 3 3-2.5V12l-3 2.6-2.9-3-2.8 3-2.8-3-2.9 3z'],
  steps: ['M1.5 17.2h5.2V12h5.2V6.8h5.2V1.5h5.4v21h-21z'],
  bolt: ['M14 .8 3.5 13.6h6.6L8.3 23.2 20.5 9.8h-7.2z'],
  glasses: [`${DISC(6, 13, 5.2)}${DISC(6, 13, 2.6)}${DISC(18, 13, 5.2)}${DISC(18, 13, 2.6)}`, 'M10 10.3h4v2.6h-4z'],
  crown: ['M1.5 5.5 7 10.3 12 2.5l5 7.8 5.5-4.8-2 13h-17zM3.5 20h17v2.5h-17z'],
  tree: ['M8.3 1.5h7.4v6.3h-2.3v3h6.8V15h2.3v7.5H15V15h2.2v-1.6H6.8V15H9v7.5H1.5V15h2.3v-4.2h6.8v-3H8.3z'],
  house: ['M12 1.2.7 11.2h3.1v11.3h6v-7.2h4.4v7.2h6V11.2h3.1z'],
  week: ['M1.8 4H6V1.3h3.2V4h5.6V1.3H18V4h4.2v18.5H1.8zM7.8 9.3v2.6h5l-3.3 7.6h3l3.7-8V9.3z'],
  hearts: [[HEART, 'translate(-1.2 -1.2) scale(.68)'], [HEART, 'translate(9.2 7.8) scale(.62)']],
} satisfies Record<string, Shape[]>;

export type IconName = keyof typeof ICON;

const NS = 'http://www.w3.org/2000/svg';

/** An inline SVG pictogram; decorative (aria-hidden) unless a label is given. */
export function icon(name: IconName, opts: { label?: string } = {}): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('fill-rule', 'evenodd');
  svg.setAttribute('class', 'ico');
  if (opts.label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', opts.label);
  } else svg.setAttribute('aria-hidden', 'true');
  for (const s of ICON[name] as Shape[]) {
    const p = document.createElementNS(NS, 'path');
    const [d, transform] = typeof s === 'string' ? [s, ''] : s;
    p.setAttribute('d', d);
    if (transform) p.setAttribute('transform', transform);
    svg.append(p);
  }
  return svg;
}

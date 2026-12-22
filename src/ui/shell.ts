/** Shell colours of the handheld – a UI preference, kept in its own localStorage key (not in the game save). */

export interface ShellColor {
  id: string;
  name: string;
  /** Swatch for the picker (the main shell colour). */
  swatch: string;
}

export const SHELLS: ShellColor[] = [
  { id: 'koralle', name: 'Koralle', swatch: '#ee745b' },
  { id: 'minze', name: 'Minze', swatch: '#92d6bd' },
  { id: 'himmel', name: 'Himmel', swatch: '#86b6e9' },
  { id: 'lavendel', name: 'Lavendel', swatch: '#bba9e7' },
  { id: 'sonne', name: 'Sonne', swatch: '#f6d062' },
  { id: 'perle', name: 'Perle', swatch: '#eee8dd' },
  { id: 'nacht', name: 'Nacht', swatch: '#4a4e60' },
];

const KEY = 'pixelpet-shell';
const listeners = new Set<(id: string) => void>();

export function getShell(): string {
  try {
    const v = localStorage.getItem(KEY);
    if (v && SHELLS.some((s) => s.id === v)) return v;
  } catch {
    /* storage blocked */
  }
  return SHELLS[0].id;
}

export function setShell(id: string): void {
  if (!SHELLS.some((s) => s.id === id)) return;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    /* storage blocked: still apply for this visit */
  }
  apply(id);
}

export function onShell(cb: (id: string) => void): void {
  listeners.add(cb);
}

function apply(id: string): void {
  document.documentElement.dataset.shell = id;
  // the browser's own bars take the colour of the page (style.css: --field-l / --field-d per shell colour)
  const css = getComputedStyle(document.documentElement);
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    const c = css.getPropertyValue(m.media.includes('dark') ? '--field-d' : '--field-l').trim();
    if (c) m.content = c;
  }
  for (const cb of listeners) cb(id);
}

/** Applies the saved colour (call once at start-up). */
export function initShell(): void {
  apply(getShell());
}

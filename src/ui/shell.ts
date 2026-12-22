/** Shell colours of the handheld – a UI preference, kept in its own localStorage key (not in the game save). */

export interface ShellColor {
  id: string;
  name: string;
}

export const SHELLS: ShellColor[] = [
  { id: 'koralle', name: 'Koralle' },
  { id: 'minze', name: 'Minze' },
  { id: 'himmel', name: 'Himmel' },
  { id: 'lavendel', name: 'Lavendel' },
  { id: 'sonne', name: 'Sonne' },
  { id: 'perle', name: 'Perle' },
  { id: 'nacht', name: 'Nacht' },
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
  for (const cb of listeners) cb(id);
}

/** Applies the saved colour (call once at start-up). */
export function initShell(): void {
  apply(getShell());
}

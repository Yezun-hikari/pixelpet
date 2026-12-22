/**
 * Which stickers (forms) and patches (achievements) the player has already looked at; the others are marked as new
 * and counted on the tabs. A matter of this browser: own localStorage key, one list per account, not in the game save.
 */
import type { Game } from '../game/types.ts';

export type SeenKind = 'lexikon' | 'erfolge';
type Book = Record<SeenKind, string[]>;

const KEY = 'pixelpet-seen';
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const present = (g: Game): Book => ({ lexikon: [...g.lexicon], erfolge: [...g.achievements] });

let books: Map<string, Book> | null = null;

function load(): Map<string, Book> {
  if (books) return books;
  books = new Map();
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    if (raw && typeof raw === 'object')
      for (const [owner, b] of Object.entries(raw as Record<string, Partial<Book> | null>)) books.set(owner, { lexikon: strings(b?.lexikon), erfolge: strings(b?.erfolge) });
  } catch {
    /* storage blocked or damaged: start over */
  }
  return books;
}

function save(owner: string, b: Book): void {
  load().set(owner, b);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(load())));
  } catch {
    /* storage blocked: remembered for this visit */
  }
}

/** Everything in this game counts as seen (first run, or another save was loaded). */
export const seeAll = (owner: string, g: Game): void => save(owner, present(g));

/** What has not been looked at yet. The first time for an owner nothing is new. */
export function unseen(owner: string, g: Game): Book {
  const b = load().get(owner);
  const now = present(g);
  if (!b) {
    save(owner, now);
    return { lexikon: [], erfolge: [] };
  }
  return { lexikon: now.lexikon.filter((x) => !b.lexikon.includes(x)), erfolge: now.erfolge.filter((x) => !b.erfolge.includes(x)) };
}

export function see(owner: string, kind: SeenKind, ids: string[]): void {
  const b = load().get(owner);
  if (b && ids.length) save(owner, { ...b, [kind]: [...new Set([...b[kind], ...ids])] });
}

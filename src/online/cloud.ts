/**
 * Cloud save in tamagotchi_saves (own row, confirmed accounts). `rev` is optimistic concurrency: an update only
 * succeeds from the revision it was loaded at, so two devices cannot silently overwrite each other.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface CloudSave {
  state: unknown;
  rev: number;
}

export class StaleSave extends Error {
  constructor() {
    super('stale');
  }
}

/** Minimal surface used here (makes it testable with a fake). */
export type Db = Pick<SupabaseClient, 'from'>;

export async function loadCloud(db: Db, userId: string): Promise<CloudSave | null> {
  const { data, error } = await db.from('tamagotchi_saves').select('state, rev').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data ? { state: data.state, rev: data.rev as number } : null;
}

/** Browsers let requests outlive their page only up to 64 KB (all of them together). */
const KEEPALIVE_MAX = 50_000;

/**
 * The page is going away (phone: app closed): `keepalive` lets the browser finish the request without it. supabase-js
 * has no option for that, so the request's own fetch is wrapped; without one, or with a big save, nothing changes.
 */
function outlive<T extends object>(request: T): T {
  const r = request as { fetch?: unknown };
  if (typeof r.fetch !== 'function') return request;
  const send = r.fetch as typeof fetch;
  r.fetch = (url: string, init?: RequestInit) => {
    const small = typeof init?.body === 'string' && new TextEncoder().encode(init.body).length <= KEEPALIVE_MAX;
    return send(url, small ? { ...init, keepalive: true } : init);
  };
  return request;
}

/**
 * Saves `state`. `rev` = revision it is based on (null = no row yet). Returns the new revision.
 * `leaving`: the page is being hidden or closed, the request should get through all the same.
 */
export async function saveCloud(db: Db, userId: string, state: unknown, rev: number | null, leaving = false): Promise<number> {
  const send = <T extends object>(request: T): T => (leaving ? outlive(request) : request);
  if (rev === null) {
    const { data, error } = await send(db.from('tamagotchi_saves').insert({ user_id: userId, state }).select('rev').single());
    if (error) {
      if (error.code === '23505') throw new StaleSave(); // another device created it first
      throw error;
    }
    return data.rev as number;
  }
  const { data, error } = await send(
    db
      .from('tamagotchi_saves')
      .update({ state, rev: rev + 1 })
      .eq('user_id', userId)
      .eq('rev', rev)
      .select('rev'),
  );
  if (error) {
    if (error.hint === 'tamagotchi_stale') throw new StaleSave();
    throw error;
  }
  if (!data || data.length === 0) throw new StaleSave();
  return data[0].rev as number;
}

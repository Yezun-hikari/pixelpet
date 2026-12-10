import { describe, expect, it } from 'vitest';
import { newGame } from '../game/sim.ts';
import type { Game } from '../game/types.ts';
import type { Db } from './cloud.ts';
import { GUEST_KEY, Sync, type SyncDeps } from './sync.ts';

/** In-memory stand-in for the tamagotchi_saves table (only the calls cloud.ts makes). */
class FakeDb {
  rows = new Map<string, { state: unknown; rev: number }>();
  offline = false;

  from(_table: string) {
    const db = this;
    const filters: Record<string, unknown> = {};
    let op: 'select' | 'insert' | 'update' = 'select';
    let payload: Record<string, unknown> = {};
    const run = () => {
      if (db.offline) return { data: null, error: { message: 'offline' } };
      const uid = (filters.user_id ?? payload.user_id) as string;
      const row = db.rows.get(uid);
      if (op === 'insert') {
        if (row) return { data: null, error: { code: '23505' } };
        db.rows.set(uid, { state: structuredClone(payload.state), rev: 1 });
        return { data: { rev: 1 }, error: null };
      }
      if (op === 'update') {
        if (!row || row.rev !== filters.rev) return { data: [], error: null };
        row.state = structuredClone(payload.state);
        row.rev = payload.rev as number;
        return { data: [{ rev: row.rev }], error: null };
      }
      return { data: row ? { state: structuredClone(row.state), rev: row.rev } : null, error: null };
    };
    const b = {
      select: () => b,
      insert: (p: Record<string, unknown>) => ((op = 'insert'), (payload = p), b),
      update: (p: Record<string, unknown>) => ((op = 'update'), (payload = p), b),
      eq: (k: string, v: unknown) => ((filters[k] = v), b),
      maybeSingle: async () => run(),
      single: async () => run(),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  }
}

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, v);
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
}

const NOW = new Date(2026, 0, 5, 10, 0).getTime();
const active = (id = 'u1') => ({ status: 'active' as const, userId: id, username: 'alice' });

function hatchedGame(name: string): Game {
  const g = newGame(NOW);
  g.pet.stage = 'baby';
  g.pet.form = 'pip';
  g.pet.name = name;
  return g;
}

function setup(opts: { choose?: 'browser' | 'account'; storage?: MemStorage; db?: FakeDb } = {}) {
  const storage = opts.storage ?? new MemStorage();
  const db = opts.db ?? new FakeDb();
  const asked: string[] = [];
  const deps: SyncDeps = {
    storage,
    db: () => db as unknown as Db,
    now: () => NOW,
    choose: async (b, a) => {
      asked.push(`${b.pet.name}/${a.pet.name}`);
      return opts.choose ?? 'account';
    },
    replaced: () => undefined,
    notify: () => undefined,
  };
  return { sync: new Sync(deps), storage, db, asked, deps };
}

describe('sync', () => {
  it('moves the browser pet into an empty account', async () => {
    const storage = new MemStorage();
    storage.setItem(GUEST_KEY, JSON.stringify({ game: hatchedGame('Bobo'), rev: null }));
    const { sync, db } = setup({ storage });
    expect(sync.game.pet.name).toBe('Bobo');
    await sync.setAccount(active());
    expect(db.rows.get('u1')?.rev).toBe(1);
    expect((db.rows.get('u1')!.state as Game).pet.name).toBe('Bobo');
    expect(storage.getItem(GUEST_KEY)).toBeNull(); // lives in the account now
  });

  it('asks when the account has a different pet, keeps the account pet by default', async () => {
    const db = new FakeDb();
    db.rows.set('u1', { state: hatchedGame('Konto'), rev: 3 });
    const storage = new MemStorage();
    storage.setItem(GUEST_KEY, JSON.stringify({ game: hatchedGame('Browser'), rev: null }));
    const { sync, asked } = setup({ storage, db });
    await sync.setAccount(active());
    expect(asked).toEqual(['Browser/Konto']);
    expect(sync.game.pet.name).toBe('Konto');
    // not asked again for the same browser pet
    await sync.setAccount({ status: 'signedOut' });
    await sync.setAccount(active());
    expect(asked).toHaveLength(1);
  });

  it('replaces the account pet when the player picks the browser pet', async () => {
    const db = new FakeDb();
    db.rows.set('u1', { state: hatchedGame('Konto'), rev: 3 });
    const storage = new MemStorage();
    storage.setItem(GUEST_KEY, JSON.stringify({ game: hatchedGame('Browser'), rev: null }));
    const { sync } = setup({ storage, db, choose: 'browser' });
    await sync.setAccount(active());
    expect(sync.game.pet.name).toBe('Browser');
    expect((db.rows.get('u1')!.state as Game).pet.name).toBe('Browser');
    expect(db.rows.get('u1')!.rev).toBe(4);
  });

  it('loads the newer save when another device saved in between', async () => {
    const db = new FakeDb();
    const a = setup({ db });
    await a.sync.setAccount(active());
    const b = setup({ db });
    await b.sync.setAccount(active());
    // device B saves
    b.sync.game.coins = 999;
    b.sync.changed(true);
    await b.sync.flush(true);
    // device A saves its stale state: conflict → takes B's
    a.sync.game.coins = 1;
    a.sync.changed(true);
    await a.sync.flush(true);
    expect(a.sync.game.coins).toBe(999);
  });

  it('keeps playing offline and uploads later', async () => {
    const db = new FakeDb();
    const { sync } = setup({ db });
    await sync.setAccount(active());
    db.offline = true;
    sync.game.coins = 77;
    sync.changed(true);
    await sync.flush(true);
    expect(sync.cloudError).toBe(true);
    db.offline = false;
    await sync.flush(true);
    expect((db.rows.get('u1')!.state as Game).coins).toBe(77);
  });

  it('goes back to the browser pet after signing out', async () => {
    const storage = new MemStorage();
    const { sync } = setup({ storage });
    await sync.setAccount(active());
    sync.game.pet.name = 'Kontotier';
    await sync.setAccount({ status: 'signedOut' });
    expect(sync.game.pet.name).not.toBe('Kontotier');
  });
});

describe('mailbox deliveries across devices', () => {
  const gift = (id: string) => ({ id, kind: 'gift' as const, item: 'sushi', from: 'bob' });

  it('re-applies a gift when another device saved first, without doubling it', async () => {
    const db = new FakeDb();
    const a = setup({ db });
    await a.sync.setAccount(active());
    const b = setup({ db });
    await b.sync.setAccount(active());
    // A receives a gift (not uploaded yet), B saves something else in the meantime
    expect(a.sync.mail(gift('g1'))).not.toBeNull();
    b.sync.game.coins = 500;
    b.sync.changed(true);
    await b.sync.flush(true);
    await a.sync.flush(true); // stale → takes B's save, puts the gift back on top
    expect(a.sync.game.coins).toBe(500);
    expect(a.sync.game.inventory.sushi).toBe(1);
    await a.sync.flush(true);
    expect((db.rows.get('u1')!.state as Game).inventory.sushi).toBe(1);
    // the same delivery again (e.g. a retried poll) changes nothing
    expect(a.sync.mail(gift('g1'))).toBeNull();
    await a.sync.pull('again');
    expect(a.sync.game.inventory.sushi).toBe(1);
  });

  it('keeps unconfirmed deliveries across a reload', async () => {
    const db = new FakeDb();
    const storage = new MemStorage();
    const a = setup({ db, storage });
    await a.sync.setAccount(active());
    db.offline = true;
    a.sync.mail(gift('g2'));
    await a.sync.flush(true); // fails: offline
    // another device saves, then this page is reloaded
    db.offline = false;
    const other = setup({ db });
    await other.sync.setAccount(active());
    other.sync.game.coins = 321;
    other.sync.changed(true);
    await other.sync.flush(true);
    const again = setup({ db, storage });
    await again.sync.setAccount(active());
    expect(again.sync.game.coins).toBe(321);
    expect(again.sync.game.inventory.sushi).toBe(1);
    expect((db.rows.get('u1')!.state as Game).inventory.sushi).toBe(1);
  });

  it('applies a marriage only once even if two devices see it', async () => {
    const db = new FakeDb();
    const a = setup({ db });
    const adult = hatchedGame('Bobo');
    adult.pet.stage = 'adult';
    adult.pet.form = 'pino';
    db.rows.set('u1', { state: adult, rev: 1 });
    await a.sync.setAccount(active());
    const b = setup({ db });
    await b.sync.setAccount(active());
    const op = { id: 'marriage:7', kind: 'marry' as const, pet: adult.pet.id, partner: { username: 'bob', petName: 'Lumi', form: 'pino' as const } };
    expect(a.sync.mail(op)).not.toBeNull();
    await a.sync.flush(true);
    expect(b.sync.mail(op)).not.toBeNull(); // B still had the old pet
    await b.sync.flush(true); // stale → loads A's save; the marriage is in it already
    expect(b.sync.game.pet.generation).toBe(2);
    expect(b.sync.game.history.filter((h) => h.cause === 'hochzeit')).toHaveLength(1);
    expect(b.sync.game.pet.id).toBe(a.sync.game.pet.id);
  });

  it('hands the catch-up events of the start to the app', () => {
    const storage = new MemStorage();
    const g = hatchedGame('Bobo');
    g.lastTick = NOW - 6 * 60 * 60_000;
    storage.setItem(GUEST_KEY, JSON.stringify({ game: g, rev: null }));
    const { sync } = setup({ storage });
    expect(sync.takeOffline().length).toBeGreaterThan(0);
    expect(sync.takeOffline()).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import * as A from '../game/actions.ts';
import { advance, hatched, newGame } from '../game/sim.ts';
import type { Game } from '../game/types.ts';
import type { Db } from './cloud.ts';
import { GUEST_KEY, meaningful, playedWith, Sync, type SyncDeps } from './sync.ts';

/** In-memory stand-in for the tamagotchi_saves table (only the calls cloud.ts makes). */
class FakeDb {
  rows = new Map<string, { state: unknown; rev: number }>();
  offline = false;
  /** While set, every request waits for it (a slow network). */
  hold: Promise<void> | null = null;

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
      maybeSingle: async () => (await db.hold, run()),
      single: async () => (await db.hold, run()),
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(db.hold).then(run).then(res, rej),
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

/** A hatched pet the player has named (as every pet does that hatched while the game was open). */
function hatchedGame(name: string): Game {
  const g = newGame(NOW);
  g.pet.stage = 'baby';
  g.pet.form = 'pip';
  g.pet.name = name;
  g.pet.named = true;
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

describe('account switch races', () => {
  it('ticks while the pet choice dialog is open do not upload the browser pet', async () => {
    const db = new FakeDb();
    db.rows.set('u1', { state: hatchedGame('Konto'), rev: 3 });
    const storage = new MemStorage();
    storage.setItem(GUEST_KEY, JSON.stringify({ game: hatchedGame('Browser'), rev: null }));
    let release!: (v: 'account') => void;
    let t = NOW;
    const deps: SyncDeps = {
      storage,
      db: () => db as unknown as Db,
      now: () => t,
      choose: () => new Promise((r) => (release = r)),
      replaced: () => undefined,
      notify: () => undefined,
    };
    const sync = new Sync(deps);
    sync.changed(true);
    const p = sync.setAccount(active());
    await new Promise((r) => setTimeout(r, 10)); // dialog open
    expect(sync.online).toBe(false);
    for (let i = 0; i < 70; i++) {
      t += 1000;
      sync.changed(true);
      await sync.flush(true);
      expect(sync.mail({ id: `x${i}`, kind: 'gift', item: 'apfel', from: 'bob' })).toBeNull();
    }
    expect((db.rows.get('u1')!.state as Game).pet.name).toBe('Konto');
    expect(db.rows.get('u1')!.rev).toBe(3);
    expect(storage.getItem('tamagotchi:u1')).toBeNull();
    release('account');
    await p;
    expect(sync.game.pet.name).toBe('Konto');
    const again = new Sync({ ...deps, choose: async () => 'account' });
    await again.setAccount(active());
    expect(again.game.pet.name).toBe('Konto');
    expect(JSON.parse(storage.getItem(GUEST_KEY)!).game.pet.name).toBe('Browser'); // browser pet still there
  });

  it('switching from account A to B never saves A’s game under B, deliveries for A are parked for A', async () => {
    const db = new FakeDb();
    db.rows.set('u1', { state: hatchedGame('Anna'), rev: 5 });
    db.rows.set('u2', { state: hatchedGame('Bert'), rev: 9 });
    const storage = new MemStorage();
    const { sync } = setup({ db, storage });
    await sync.setAccount(active('u1'));
    expect(sync.game.pet.name).toBe('Anna');
    let go!: () => void;
    db.hold = new Promise((r) => (go = r)); // loading B's save takes a while
    const switching = sync.setAccount(active('u2'));
    await new Promise((r) => setTimeout(r, 10));
    // a poll of A that finishes during the switch, and ticks
    expect(sync.mail({ id: 'gA', kind: 'gift', item: 'sushi', from: 'bob' })).toBeNull();
    sync.changed(true);
    expect(storage.getItem('tamagotchi:u2')).toBeNull();
    db.hold = null;
    go();
    await switching;
    expect(sync.game.pet.name).not.toBe('Anna');
    expect((db.rows.get('u2')!.state as Game).pet.name).toBe('Bert');
    // back to A: the parked gift arrives in A's pet
    await sync.setAccount(active('u1'));
    expect(sync.game.pet.name).toBe('Anna');
    expect(sync.game.inventory.sushi).toBe(1);
  });
});

describe('two open devices', () => {
  it('an idle second tab does not make actions of the active device get lost', async () => {
    const db = new FakeDb();
    let t = NOW;
    const mk = () =>
      new Sync({ storage: new MemStorage(), db: () => db as unknown as Db, now: () => t, choose: async () => 'account', replaced: () => undefined, notify: () => undefined });
    const a = mk();
    await a.setAccount(active());
    const b = mk();
    await b.setAccount(active());
    let lost = 0;
    for (let s = 0; s < 1800; s++) {
      t += 1000;
      if (s % 60 === 0) a.changed(false);
      if (s % 60 === 31) b.changed(false);
      if (s % 97 === 13) {
        a.game.coins += 1000;
        a.changed(true);
        const before = a.game.coins;
        for (let k = 0; k < 15; k++) {
          t += 1000;
          await b.flush();
          await a.flush(true);
        }
        if (a.game.coins < before) lost++;
      }
      await b.flush();
      await a.flush();
    }
    expect(lost).toBe(0);
    // the other tab sees the actions
    expect((db.rows.get('u1')!.state as Game).coins).toBe(a.game.coins);
  });

  it('keeps the own action when the other device only uploaded simulation (old client)', async () => {
    const db = new FakeDb();
    const a = setup({ db });
    await a.sync.setAccount(active());
    // an old client bumps the revision with the same game (same savedAt)
    const row = db.rows.get('u1')!;
    row.rev++;
    a.sync.game.coins = 4242;
    a.sync.changed(true);
    await a.sync.flush(true);
    expect(a.sync.game.coins).toBe(4242);
    expect((db.rows.get('u1')!.state as Game).coins).toBe(4242);
  });
});

describe('import', () => {
  it('an old backup does not marry a second time', async () => {
    const db = new FakeDb();
    const adult = hatchedGame('Bobo');
    adult.pet.stage = 'adult';
    adult.pet.form = 'pino';
    db.rows.set('u1', { state: adult, rev: 1 });
    const { sync } = setup({ db });
    await sync.setAccount(active());
    const backup = JSON.parse(JSON.stringify(sync.game)) as Game;
    const op = { id: 'marriage:3', kind: 'marry' as const, pet: adult.pet.id, partner: { username: 'bob', petName: 'Lumi', form: 'pino' as const } };
    expect(sync.mail(op)).not.toBeNull();
    sync.replace(backup);
    expect(sync.game.pet.stage).toBe('adult');
    expect(sync.mail(op)).toBeNull(); // the next poll lists the marriage again
    expect(sync.game.pet.name).toBe('Bobo');
  });
});

describe('naming dialog on every visit (signed-in player)', () => {
  /** Mirrors App.maybeName's condition: a hatched pet that never got a name. */
  const wantsName = (g: Game) => hatched(g.pet) && !g.pet.named;

  it('a page load before the account is known does not leave a phantom browser pet behind', async () => {
    const db = new FakeDb();
    const konto = hatchedGame('Konto');
    konto.pet.named = true;
    db.rows.set('u1', { state: konto, rev: 3 });
    // the browser pet moved into the account long ago: no guest save in this browser any more
    const storage = new MemStorage();
    let t = NOW;
    const deps: SyncDeps = {
      storage,
      db: () => db as unknown as Db,
      now: () => t,
      choose: async (b, a) => {
        asked.push(`${b.pet.name}/${a.pet.name}`);
        return 'account';
      },
      replaced: () => undefined,
      notify: () => undefined,
    };
    const asked: string[] = [];
    // three visits, each like App.start(): save + a few ticks before the account state arrives, then the account
    for (let visit = 0; visit < 3; visit++) {
      const sync = new Sync(deps);
      expect(wantsName(sync.game)).toBe(false); // what the naming dialog would be shown for before the account loads
      sync.changed(true);
      for (let i = 0; i < 3; i++) {
        t += 1000;
        sync.changed(false);
      }
      await sync.setAccount(active());
      expect(sync.game.pet.name).toBe('Konto');
      expect(wantsName(sync.game)).toBe(false);
      t += 30 * 60_000; // next visit half an hour later
    }
    expect(asked).toEqual([]); // and never a "which pet do you want to keep?" for a pet the player never had
  });

  it('settled() waits for the account: the browser pet shown first is not the one to name', async () => {
    const db = new FakeDb();
    const konto = hatchedGame('Konto');
    konto.pet.named = true;
    db.rows.set('u1', { state: konto, rev: 3 });
    const storage = new MemStorage();
    // a browser already affected by the bug: an unnamed browser pet the player once declined
    const phantom = hatchedGame('Pixel');
    phantom.pet.named = false;
    storage.setItem(GUEST_KEY, JSON.stringify({ game: phantom, rev: null }));
    storage.setItem('tamagotchi-declined:u1', phantom.pet.id);
    const { sync, asked } = setup({ storage, db });
    expect(wantsName(sync.game)).toBe(true); // shown until the account state arrives
    let done = false;
    const s = sync.settled().then(() => (done = true));
    await new Promise((r) => setTimeout(r, 10));
    expect(done).toBe(false); // no account state yet: the app must not ask now
    const p = sync.setAccount(active());
    await s;
    await p;
    expect(sync.game.pet.name).toBe('Konto');
    expect(wantsName(sync.game)).toBe(false);
    expect(asked).toEqual([]);
    // later switches: settled() waits for them too (the phantom is gone: signing out gives a new egg)
    const out = sync.setAccount({ status: 'signedOut' });
    await sync.settled();
    expect(sync.game.pet.id).not.toBe(phantom.pet.id);
    expect(sync.game.pet.stage).toBe('egg');
    await out;
  });

  it('a guest is asked right away and the name stays after a reload', async () => {
    const storage = new MemStorage();
    const { sync, deps } = setup({ storage });
    await sync.setAccount({ status: 'signedOut' });
    sync.game.lastTick -= 10 * 60_000; // let the egg hatch
    sync.takeOffline();
    await sync.settled();
    advance(sync.game, NOW);
    expect(wantsName(sync.game)).toBe(true);
    sync.game.pet.name = 'Bello';
    sync.game.pet.named = true;
    sync.changed(true);
    const reloaded = new Sync(deps);
    await reloaded.setAccount({ status: 'signedOut' });
    await reloaded.settled();
    expect(reloaded.game.pet.name).toBe('Bello');
    expect(wantsName(reloaded.game)).toBe(false);
  });
});

describe('phantom browser pets (left behind by the old start-up bug)', () => {
  const HOUR = 60 * 60_000;
  /**
   * What the old App.start() left in this browser for a signed-in player: a new egg, the daily bonus, ticks – saved
   * as "the browser pet" before the account was known – and caught up on the next visits (hatched, poops, maybe gone).
   */
  function phantomGame(hoursAgo: number): Game {
    const g = newGame(NOW - hoursAgo * HOUR);
    A.dailyBonus(g, NOW - hoursAgo * HOUR);
    advance(g, NOW - 1000);
    return g;
  }
  function accountWith(name: string) {
    const db = new FakeDb();
    db.rows.set('u1', { state: hatchedGame(name), rev: 3 });
    return db;
  }

  it('a hatched pet the player never named or cared for is no pet of theirs', () => {
    for (const g of [phantomGame(3), phantomGame(24 * 14)]) {
      expect(meaningful(g)).toBe(true); // hatched (or even gone with a history entry): looked like a real pet
      expect(playedWith(g)).toBe(false);
    }
    expect(phantomGame(24 * 14).pet.stage).toBe('gone');
  });

  it('is not offered and is removed once the account has loaded (declined before or not)', async () => {
    for (const declined of [false, true]) {
      for (const hours of [3, 24 * 14]) {
        const db = accountWith('Konto');
        const storage = new MemStorage();
        const phantom = phantomGame(hours);
        storage.setItem(GUEST_KEY, JSON.stringify({ game: phantom, rev: null }));
        if (declined) storage.setItem('tamagotchi-declined:u1', phantom.pet.id);
        const { sync, asked } = setup({ storage, db, choose: 'browser' });
        await sync.setAccount(active());
        expect(asked).toEqual([]); // "Browser-Haustier übernehmen" would have uploaded it over the account pet
        expect(sync.game.pet.name).toBe('Konto');
        expect((db.rows.get('u1')!.state as Game).pet.name).toBe('Konto');
        expect(storage.getItem(GUEST_KEY)).toBeNull();
        // next visit: nothing left to offer; signing out starts a new egg instead of the phantom
        const again = setup({ storage, db });
        await again.sync.setAccount(active());
        expect(again.asked).toEqual([]);
        await again.sync.setAccount({ status: 'signedOut' });
        expect(again.sync.game.pet.id).not.toBe(phantom.pet.id);
      }
    }
  });

  it('is removed as well when the account cannot be reached (this device has the account copy)', async () => {
    const db = accountWith('Konto');
    const storage = new MemStorage();
    const first = setup({ storage, db });
    await first.sync.setAccount(active()); // account copy in this browser
    const phantom = phantomGame(5);
    storage.setItem(GUEST_KEY, JSON.stringify({ game: phantom, rev: null }));
    db.offline = true;
    const { sync, asked } = setup({ storage, db });
    await sync.setAccount(active());
    expect(asked).toEqual([]);
    expect(sync.game.pet.name).toBe('Konto');
    expect(storage.getItem(GUEST_KEY)).toBeNull();
  });

  it('a browser pet the player named or cared for is still offered and kept', async () => {
    const cases: [string, (g: Game) => void][] = [
      ['named', (g) => (g.pet.named = true)],
      ['fed an apple', (g) => A.feed(g, 'apfel')],
      ['fed a meal', (g) => ((g.pet.hunger = 50), (g.pet.whim = false), A.feed(g, 'meal'))],
      ['bought food', (g) => A.buy(g, 'apfel')],
      ['bought a toy', (g) => ((g.coins = 999), A.buy(g, 'ball'))],
      ['played a game', (g) => A.playResult(g, true, 3)],
      ['scolded a whim', (g) => ((g.pet.whim = true), A.scold(g))],
      ['in daycare', (g) => A.setDaycare(g, true)],
      ['next generation', (g) => (g.pet.generation = 2)],
    ];
    for (const [what, act] of cases) {
      const db = accountWith('Konto');
      const storage = new MemStorage();
      const g = phantomGame(3);
      g.pet.name = 'Bello';
      g.pet.asleep = false;
      g.pet.sick = 0;
      act(g);
      expect(playedWith(g), what).toBe(true);
      storage.setItem(GUEST_KEY, JSON.stringify({ game: g, rev: null }));
      const { sync, asked } = setup({ storage, db });
      await sync.setAccount(active());
      expect(asked, what).toEqual(['Bello/Konto']);
      expect(sync.game.pet.name).toBe('Konto');
      expect(JSON.parse(storage.getItem(GUEST_KEY)!).game.pet.id, what).toBe(g.pet.id); // kept for signing out
    }
  });

  it('an empty account still takes this browser’s pet, played with or not', async () => {
    const storage = new MemStorage();
    const g = phantomGame(3);
    storage.setItem(GUEST_KEY, JSON.stringify({ game: g, rev: null }));
    const { sync, db } = setup({ storage });
    await sync.setAccount(active());
    expect(sync.game.pet.id).toBe(g.pet.id);
    expect((db.rows.get('u1')!.state as Game).pet.id).toBe(g.pet.id);
  });
});

describe('catch-up of the start belongs to the pet that is played', () => {
  const stale = () => {
    const g = hatchedGame('Bobo');
    g.lastTick = NOW - 6 * 60 * 60_000;
    return g;
  };

  it('dropped when the account’s pet replaces the browser pet', async () => {
    const storage = new MemStorage();
    storage.setItem(GUEST_KEY, JSON.stringify({ game: stale(), rev: null }));
    const db = new FakeDb();
    db.rows.set('u1', { state: hatchedGame('Konto'), rev: 3 });
    const { sync } = setup({ storage, db });
    await sync.setAccount(active());
    expect(sync.game.pet.name).toBe('Konto');
    expect(sync.takeOffline()).toEqual([]);
  });

  it('kept for a guest, and for the browser pet that moves into an empty account', async () => {
    for (const s of [{ status: 'signedOut' as const }, active()]) {
      const storage = new MemStorage();
      storage.setItem(GUEST_KEY, JSON.stringify({ game: stale(), rev: null }));
      const { sync } = setup({ storage });
      await sync.setAccount(s);
      expect(sync.game.pet.name).toBe('Bobo');
      expect(sync.takeOffline().length).toBeGreaterThan(0);
    }
  });
});

describe('connection state (cloudError)', () => {
  it('clears when the account can be reached again, even without anything to upload', async () => {
    const db = new FakeDb();
    const { sync } = setup({ db });
    await sync.setAccount(active());
    db.offline = true;
    await sync.pull();
    expect(sync.cloudError).toBe(true);
    db.offline = false;
    await sync.pull();
    expect(sync.cloudError).toBe(false);
  });

  it('a successful account load clears an error of the previous account', async () => {
    const db = new FakeDb();
    const { sync } = setup({ db });
    await sync.setAccount(active('u1'));
    db.offline = true;
    await sync.pull();
    expect(sync.cloudError).toBe(true);
    db.offline = false;
    db.rows.set('u2', { state: hatchedGame('Bert'), rev: 2 }); // loaded, nothing to upload
    await sync.setAccount(active('u2'));
    expect(sync.game.pet.name).toBe('Bert');
    expect(sync.cloudError).toBe(false);
  });

  it('stays set while changes wait for the upload', async () => {
    const db = new FakeDb();
    const { sync } = setup({ db });
    await sync.setAccount(active());
    db.offline = true;
    sync.game.coins = 5;
    sync.changed(true);
    await sync.flush(true);
    db.offline = false;
    await sync.pull();
    expect(sync.cloudError).toBe(true); // the action is not in the account yet
    await sync.flush(true);
    expect(sync.cloudError).toBe(false);
  });
});

describe('upload retries', () => {
  it('waits longer after each failed upload instead of trying every second', async () => {
    let t = NOW;
    const db = new FakeDb();
    let calls = 0;
    const from = db.from.bind(db);
    (db as unknown as { from: (x: string) => unknown }).from = (x: string) => (calls++, from(x));
    const sync = new Sync({ storage: new MemStorage(), db: () => db as unknown as Db, now: () => t, choose: async () => 'account', replaced: () => undefined, notify: () => undefined });
    await sync.setAccount(active());
    db.offline = true;
    calls = 0;
    sync.game.coins = 55;
    sync.changed(true);
    for (let i = 0; i < 600; i++) {
      t += 1000;
      await sync.flush();
    }
    // 10 minutes offline: tries after 5, 10, 20, 40, 80, 160, 300 s … – not 600
    expect(calls).toBeGreaterThan(3);
    expect(calls).toBeLessThan(15);
    expect(sync.cloudError).toBe(true);
    // a forced upload (back online, tab hidden) goes out at once
    db.offline = false;
    await sync.flush(true);
    expect((db.rows.get('u1')!.state as Game).coins).toBe(55);
    expect(sync.cloudError).toBe(false);
  });
});

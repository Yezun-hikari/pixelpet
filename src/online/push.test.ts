import { describe, expect, it } from 'vitest';
import { Push, PUSH_HINT, PUSH_KEY, serverKey, type Permission, type PushDeps, type PushSub } from './push.ts';

const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const key = (fill: number) => b64(new Uint8Array(65).fill(fill).fill(4, 0, 1));
const HOUR = 3600_000;

/** A browser and a server in memory. */
function world(o: { permission?: Permission | null; canPush?: boolean; stored?: object; formerly?: boolean; apple?: 'tab' | 'app' | null } = {}) {
  const w = {
    t: 1_000_000_000_000,
    permission: o.permission === undefined ? ('default' as Permission | null) : o.permission,
    answer: 'granted' as Permission,
    formerly: o.formerly ?? false,
    session: false,
    key: key(1),
    /** 'down': the function is not there (or no network); 'slow': waits for `go`. */
    server: 'up' as 'up' | 'down' | 'hang',
    noWorker: false,
    /** endpoint → signed-in user at the time */
    rows: new Map<string, string>(),
    /** whose session the calls are made with */
    session_user: 'u1',
    sub: null as (PushSub & { key: string }) | null,
    n: 0,
    calls: [] as string[],
    registered: 0,
    hold: null as Promise<void> | null,
    store: new Map<string, string>(),
  };
  if (o.stored) w.store.set(PUSH_KEY, JSON.stringify(o.stored));
  const deps: PushDeps = {
    storage: { getItem: (k) => w.store.get(k) ?? null, setItem: (k, v) => void w.store.set(k, v) },
    now: () => w.t,
    permission: () => w.permission,
    ask: async () => {
      w.calls.push('ask');
      return (w.permission = w.answer);
    },
    canPush: o.canPush ?? true,
    manager: async () =>
      w.noWorker
        ? null
        : {
            getSubscription: async () => w.sub,
            subscribe: async ({ applicationServerKey }) => {
              if (w.sub) throw new Error('InvalidStateError');
              const k = b64(applicationServerKey);
              const endpoint = `https://push.example/${++w.n}`;
              return (w.sub = {
                endpoint,
                key: k,
                options: { applicationServerKey: applicationServerKey.slice().buffer },
                toJSON: () => ({ keys: { p256dh: 'p', auth: 'a' } }),
                unsubscribe: async () => ((w.sub = null), true),
              });
            },
          },
    invoke: async (body) => {
      w.calls.push(String(body.action));
      if (w.hold) await w.hold;
      if (w.server === 'down') throw new Error('404');
      if (w.server === 'hang') return new Promise(() => undefined);
      if (body.action === 'key') return { key: w.key };
      if (body.action === 'subscribe') w.rows.set(String(body.endpoint), w.session_user);
      else w.rows.delete(String(body.endpoint));
      return { ok: true };
    },
    formerly: () => w.formerly,
    sessionStored: () => w.session,
    apple: o.apple ?? null,
    changed: () => undefined,
    registered: () => void w.registered++,
    stepMs: 20,
  };
  return { w, deps, push: new Push(deps), stored: () => JSON.parse(w.store.get(PUSH_KEY) ?? '{}') };
}
const idle = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe('push', () => {
  it('turned on with an account: registers this device', async () => {
    const { w, push, stored } = world();
    push.account('u1');
    expect(push.status).toBe('off');
    expect(await push.enable()).toBe('granted');
    expect(push.status).toBe('on-connecting');
    await idle();
    expect(push.status).toBe('on');
    expect(w.rows.get(w.sub!.endpoint)).toBe('u1');
    expect(w.sub!.key).toBe(w.key);
    expect(w.registered).toBe(1);
    expect(stored()).toMatchObject({ on: true, user: 'u1', endpoint: w.sub!.endpoint });
  });

  it('asks right in the tap (no await before)', () => {
    const { w, push } = world();
    void push.enable();
    expect(w.calls).toEqual(['ask']);
  });

  it('refused: stays off, says so, asks the server nothing', async () => {
    const { w, push } = world();
    push.account('u1');
    w.answer = 'denied';
    expect(await push.enable()).toBe('denied');
    await idle();
    expect(push.on).toBe(false);
    expect(push.status).toBe('blocked');
    expect(w.calls).toEqual(['ask']);
  });

  it('does not wait for the network, and falls back to the open page', async () => {
    for (const server of ['down', 'hang'] as const) {
      const { w, push } = world();
      w.server = server;
      push.account('u1');
      expect(await push.enable()).toBe('granted');
      expect(push.on).toBe(true);
      await idle(60);
      expect(push.status).toBe('on-retry');
      const n = w.calls.length;
      push.check(); // too early
      await idle();
      expect(w.calls.length).toBe(n);
      w.server = 'up';
      w.t += 3 * 60_000;
      push.check();
      await idle();
      expect(push.status).toBe('on');
    }
  });

  it('without a service worker or push service: no error, later again', async () => {
    const { w, push } = world({ permission: 'granted', stored: { on: true } });
    w.noWorker = true;
    push.account('u1');
    await idle();
    expect(push.status).toBe('on-retry');
    w.noWorker = false;
    push.check(true);
    await idle();
    expect(push.status).toBe('on');
  });

  it('turned off: gone in the browser and at the server', async () => {
    const { w, push, stored } = world();
    push.account('u1');
    await push.enable();
    await idle();
    push.disable();
    expect(push.on).toBe(false);
    await idle();
    expect(w.sub).toBeNull();
    expect(w.rows.size).toBe(0);
    expect(stored()).toEqual({ on: false });
    push.check(true);
    await idle();
    expect(w.sub).toBeNull();
  });

  it('turned off while it is still registering: ends up off', async () => {
    const { w, push } = world();
    let go!: () => void;
    w.hold = new Promise((r) => (go = r));
    push.account('u1');
    await push.enable();
    await idle();
    push.disable();
    w.hold = null;
    go();
    await idle(40);
    expect(w.sub).toBeNull();
    expect(w.rows.size).toBe(0);
    expect(push.status).toBe('off');
  });

  it('signed out: the browser gives the address up, the choice stays for the next sign-in', async () => {
    const { w, push } = world();
    push.account('u1');
    await push.enable();
    await idle();
    const old = w.sub!.endpoint;
    push.account(null);
    await idle();
    expect(w.sub).toBeNull();
    expect(push.status).toBe('on-no-account');
    w.session_user = 'u2';
    push.account('u2');
    await idle();
    expect(w.sub!.endpoint).not.toBe(old);
    expect(w.rows.get(w.sub!.endpoint)).toBe('u2');
    expect(w.registered).toBe(2);
  });

  it('another account without signing out here first: the old address is gone even if the server is down', async () => {
    const { w, deps, push } = world();
    push.account('u1');
    await push.enable();
    await idle();
    w.server = 'down';
    const next = new Push(deps); // next visit
    next.account('u2');
    await idle();
    expect(w.sub).toBeNull();
    expect(next.status).toBe('on-retry');
  });

  it('offline with a session that could not be loaded: nothing is given up', async () => {
    const { w, push } = world();
    push.account('u1');
    await push.enable();
    await idle();
    w.session = true;
    push.account(null);
    await idle();
    expect(w.sub).not.toBeNull();
    // really signed out after all
    w.session = false;
    push.check();
    await idle();
    expect(w.sub).toBeNull();
  });

  it('a start with everything in place asks the server nothing; now and then it registers again', async () => {
    const { w, deps, push } = world();
    push.account('u1');
    await push.enable();
    await idle();
    w.calls = [];
    const next = new Push(deps);
    next.account('u1');
    await idle();
    expect(w.calls).toEqual([]);
    expect(next.status).toBe('on');
    w.rows.clear(); // the server forgot the device
    w.t += 13 * HOUR;
    next.check();
    await idle();
    expect(w.calls).toEqual(['key', 'subscribe']);
    expect(w.rows.size).toBe(1);
    expect(w.registered).toBe(1);
  });

  it('a new server key or a changed address: subscribes again', async () => {
    const { w, push } = world();
    push.account('u1');
    await push.enable();
    await idle();
    w.key = key(2);
    w.t += 13 * HOUR;
    push.check();
    await idle();
    expect(w.sub!.key).toBe(key(2));
    expect(w.rows.has(w.sub!.endpoint)).toBe(true);
    // pushsubscriptionchange: the browser dropped it
    w.sub = null;
    push.check(true);
    await idle();
    expect(w.rows.has(w.sub!.endpoint)).toBe(true);
    expect(push.status).toBe('on');
  });

  it('the older switch only covers the open page: no address without a tap on this device', async () => {
    const { w, push, stored } = world({ permission: 'granted', formerly: true });
    push.account('u1');
    push.check(true);
    await idle();
    expect(push.on).toBe(true);
    expect(push.status).toBe('on-ask');
    expect(w.calls).toEqual([]);
    expect(w.sub).toBeNull();
    expect(stored()).toEqual({});
    // off and on again, as the help says
    push.disable();
    expect(push.on).toBe(false);
    await idle();
    expect(push.status).toBe('off');
    await push.enable();
    await idle();
    expect(push.status).toBe('on');
    expect(w.calls).toEqual(['key', 'subscribe']);
  });

  it('the older switch counts only where the browser allows it, and not after a tap', () => {
    expect(world({ permission: 'default', formerly: true }).push.on).toBe(false);
    const { push } = world({ permission: 'granted', formerly: true });
    expect(push.status).toBe('on-no-account');
    push.disable();
    expect(push.on).toBe(false);
  });

  it('does nothing before the account is known', async () => {
    const { w, push } = world({ permission: 'granted', stored: { on: true } });
    push.check(true);
    await idle();
    expect(w.calls).toEqual([]);
  });

  it('says what is possible here', () => {
    expect(world({ permission: null, canPush: false, apple: 'tab' }).push.status).toBe('install');
    expect(world({ permission: null, canPush: false, apple: 'app' }).push.status).toBe('old-ios');
    expect(world({ permission: null, canPush: false }).push.status).toBe('unsupported');
    expect(world({ permission: 'granted', canPush: false, stored: { on: true } }).push.status).toBe('on-page-only');
    expect(world().push.status).toBe('off-no-account');
    for (const t of Object.values(PUSH_HINT)) expect(t.length).toBeGreaterThan(20);
  });

  it('survives damaged storage and wrong keys', async () => {
    for (const raw of ['nonsense', 'null', '[]', '5', '{"on":"yes"}']) {
      const { w, push } = world({ permission: 'granted' });
      w.store.set(PUSH_KEY, raw);
      expect(push.on).toBe(false);
    }
    for (const k of [undefined, null, '', 5, 'x'.repeat(87), key(1).slice(1), `${key(1)}!`]) expect(serverKey(k)).toBeNull();
    expect(serverKey(key(3))).toHaveLength(65);
    const { w, push } = world({ permission: 'granted', stored: { on: true } });
    w.key = 'bad';
    push.account('u1');
    await idle();
    expect(w.sub).toBeNull();
    expect(push.status).toBe('on-retry');
  });
});

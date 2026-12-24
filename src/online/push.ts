/**
 * Notifications of this device. Two layers:
 * - while the page is open (in the background) it tells itself what happens (App.notify)
 * - with a confirmed account also while it is closed: Web Push. The browser gives the device an address (subscription),
 *   the server keeps it with the account and sends the notices planned in the cloud save (game/plan.ts) to it.
 * Whether the player wants them is asked per device, like the browser's permission; it is not part of the save.
 * The second layer needs a tap on the switch of this device. The older switch only promised the first one: who had it on
 * keeps that and nothing more, until they switch it on again.
 * Everything that has to do with the network happens in the background and is retried: without it the first layer stays.
 */

export const PUSH_KEY = 'pixelpet-push';
/** Registered again after this long, in case the server forgot the device or got a new key. */
const RENEW_MS = 12 * 3600_000;
/** After a failure the next try waits this long, then twice as long, … */
const RETRY_MS = 2 * 60_000;
const RETRY_MAX_MS = 3600_000;
/** Nothing here may wait forever (a browser without push service, a dead network). */
const STEP_MS = 20_000;

interface Stored {
  /** The player's tap on this device (undefined: none yet). */
  on?: boolean;
  /** Whose address it is and the key it was made with; `endpoint` and `at` once the server has it. */
  user?: string;
  endpoint?: string;
  key?: string;
  at?: number;
}

/** The parts of the browser's push objects used here. */
export interface PushSub {
  readonly endpoint: string;
  readonly options?: { readonly applicationServerKey?: ArrayBuffer | null };
  toJSON(): { keys?: Record<string, string> };
  unsubscribe(): Promise<boolean>;
}
export interface PushMan {
  getSubscription(): Promise<PushSub | null>;
  subscribe(o: { userVisibleOnly: boolean; applicationServerKey: Uint8Array<ArrayBuffer> }): Promise<PushSub>;
}

export type Permission = 'granted' | 'denied' | 'default';

export interface PushDeps {
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  now(): number;
  /** null: this browser has no notifications at all. */
  permission(): Permission | null;
  /** Shows the browser's question. Called right inside the tap: iOS and Firefox refuse it otherwise. */
  ask(): Promise<Permission>;
  /** The browser can be reached while the page is closed. */
  canPush: boolean;
  /** The push manager of the running service worker (null: there is none). */
  manager(): Promise<PushMan | null>;
  /** Calls the Edge Function tamagotchi-push; rejects on any error. */
  invoke(body: Record<string, unknown>): Promise<unknown>;
  /** The older switch (part of the save, for all devices at once): only for notifications of the open page. */
  formerly(): boolean;
  /** No account, but the browser still holds a session (it could not be loaded, e.g. offline): nobody has signed out. */
  sessionStored(): boolean;
  apple: 'tab' | 'app' | null;
  /** `status` may be another one now. */
  changed(): void;
  /** The server has a new address: it needs a plan to send. */
  registered(): void;
  /** Longest wait for one step (tests). */
  stepMs?: number;
}

export type PushStatus =
  | 'install' // iPhone / iPad: only once it is on the home screen
  | 'old-ios'
  | 'unsupported'
  | 'blocked'
  | 'off'
  | 'off-no-account'
  | 'off-page-only'
  | 'on' // also while closed
  | 'on-ask' // switched on before Web Push existed
  | 'on-connecting'
  | 'on-retry'
  | 'on-no-account'
  | 'on-page-only';

const OPEN_ONLY = 'Meldet sich, wenn dein Haustier ruft, solange Pixelpet geöffnet ist.';

/** The honest help text for the switch in the options. */
export const PUSH_HINT: Record<PushStatus, string> = {
  install:
    'Auf iPhone und iPad geht das nur mit Pixelpet auf dem Home-Bildschirm (ab iOS 16.4): „Teilen“ antippen, „Zum Home-Bildschirm“ wählen, Pixelpet von dort öffnen und die Benachrichtigungen dort einschalten.',
  'old-ios': 'Dafür braucht dein Gerät iOS 16.4 oder neuer.',
  unsupported: 'Dieser Browser kann keine Benachrichtigungen anzeigen.',
  blocked: 'Im Browser blockiert. Erlaube Benachrichtigungen für yezun.de in den Einstellungen des Browsers oder Handys, dann kannst du sie hier einschalten.',
  off: 'Meldet sich, wenn dein Haustier ruft oder Freunde etwas von dir möchten, auch wenn Pixelpet geschlossen ist. Gilt für dieses Gerät.',
  'off-no-account': `${OPEN_ONLY} Mit bestätigtem yezun.de-Konto auch, wenn es geschlossen ist.`,
  'off-page-only': `${OPEN_ONLY} Mehr kann dieser Browser nicht.`,
  on: 'Dieses Gerät meldet sich, auch wenn Pixelpet geschlossen ist.',
  'on-ask': 'Meldet sich bisher nur, solange Pixelpet geöffnet ist. Auch, wenn es geschlossen ist? Dann schalte hier einmal aus und wieder ein.',
  'on-connecting': 'Eingeschaltet. Gleich klappt es auch, wenn Pixelpet geschlossen ist …',
  'on-retry': 'Im Moment nur, solange Pixelpet geöffnet ist. Die Verbindung für danach klappt gerade nicht und wird automatisch wiederholt.',
  'on-no-account': `${OPEN_ONLY} Mit bestätigtem yezun.de-Konto auch, wenn es geschlossen ist.`,
  'on-page-only': `${OPEN_ONLY} Mehr kann dieser Browser nicht.`,
};

export class Push {
  /** The confirmed account (null: none, undefined: not known yet). */
  private user: string | null | undefined;
  private running = false;
  private again = false;
  private force = false;
  private failures = 0;
  private nextTry = 0;

  constructor(private readonly d: PushDeps) {}

  private read(): Stored {
    try {
      const s = JSON.parse(this.d.storage.getItem(PUSH_KEY) ?? '{}') as unknown;
      return s && typeof s === 'object' && !Array.isArray(s) ? (s as Stored) : {};
    } catch {
      return {};
    }
  }

  private write(s: Stored): void {
    try {
      this.d.storage.setItem(PUSH_KEY, JSON.stringify(s));
    } catch {
      /* storage full: asked again next time */
    }
  }

  /** This device shows notifications: wanted by the player and allowed by the browser. */
  get on(): boolean {
    if (this.d.permission() !== 'granted') return false;
    const on = this.read().on;
    return typeof on === 'boolean' ? on : this.d.formerly();
  }

  /** Wanted while closed, too: only by a tap on this device. */
  private get wanted(): boolean {
    return this.on && this.read().on === true;
  }

  get status(): PushStatus {
    const p = this.d.permission();
    if (p === null) return this.d.apple === 'tab' ? 'install' : this.d.apple === 'app' ? 'old-ios' : 'unsupported';
    if (p === 'denied') return 'blocked';
    const on = this.on;
    if (!this.d.canPush) return on ? 'on-page-only' : 'off-page-only';
    if (!this.user) return on ? 'on-no-account' : 'off-no-account';
    if (!on) return 'off';
    if (!this.wanted) return 'on-ask';
    const s = this.read();
    if (s.endpoint && s.user === this.user) return 'on';
    return this.failures ? 'on-retry' : 'on-connecting';
  }

  /** The switch is turned on. Resolves with the player's answer, not with the network's. */
  async enable(): Promise<Permission> {
    // (no await before this line: it has to happen inside the tap)
    const answer = this.d.permission() === 'granted' ? 'granted' : await this.d.ask().catch((): Permission => 'default');
    if (answer === 'granted') {
      this.write({ ...this.read(), on: true });
      this.check(true);
    }
    this.d.changed();
    return answer;
  }

  disable(): void {
    this.write({ ...this.read(), on: false });
    this.check(true);
    this.d.changed();
  }

  /** Who is signed in with a confirmed account now (null: nobody). */
  account(user: string | null): void {
    if (user !== this.user) {
      this.user = user;
      this.failures = 0;
      this.nextTry = 0;
      this.d.changed();
    }
    this.check();
  }

  /** Brings browser and server in line with what is wanted; cheap if they are. `force`: without waiting after a failure. */
  check(force = false): void {
    this.force ||= force;
    this.again = true;
    if (!this.running) void this.run();
  }

  private async run(): Promise<void> {
    this.running = true;
    try {
      while (this.again) {
        this.again = false;
        const force = this.force;
        this.force = false;
        try {
          await this.step(force);
        } catch {
          this.failures++;
          this.nextTry = this.d.now() + Math.min(RETRY_MS * 2 ** (this.failures - 1), RETRY_MAX_MS);
          this.d.changed();
        }
      }
    } finally {
      this.running = false;
    }
  }

  private wait<T>(p: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error('timeout')), this.d.stepMs ?? STEP_MS)));
    return Promise.race([p, late]).finally(() => clearTimeout(timer));
  }

  private async step(force: boolean): Promise<void> {
    const user = this.user;
    if (user === undefined || !this.d.canPush) return;
    // offline with an old session: still the same player
    if (user === null && this.d.sessionStored()) return;
    const known = this.read();
    if (user === null || !this.wanted) {
      // nobody, or not wanted: this device has no address any more (the server notices it by itself, too)
      if (known.user === undefined && known.endpoint === undefined && known.on === undefined) return;
      const sub = await this.wait(this.d.manager()).then((m) => (m ? this.wait(m.getSubscription()) : null));
      if (sub) {
        if (user !== null) void this.wait(this.d.invoke({ action: 'unsubscribe', endpoint: sub.endpoint })).catch(() => undefined);
        await this.wait(sub.unsubscribe());
      }
      this.forget();
      return;
    }

    const man = await this.wait(this.d.manager());
    if (!man) throw new Error('no service worker');
    let sub = await this.wait(man.getSubscription());
    // another account used this device before: its notices must not arrive here any more, whatever happens next
    if (sub && known.user !== user) {
      await this.wait(sub.unsubscribe());
      sub = null;
    }
    if (!sub && known.endpoint) this.forget();
    const age = this.d.now() - (known.at ?? 0);
    const same = !!sub && sub.endpoint === known.endpoint;
    if (same && age >= 0 && age < RENEW_MS) return;
    if (!force && this.d.now() < this.nextTry) return;

    const key = ((await this.wait(this.d.invoke({ action: 'key' }))) as { key?: unknown } | null)?.key;
    const bytes = serverKey(key);
    if (!bytes) throw new Error('no key');
    if (sub) {
      const old = sub.options?.applicationServerKey;
      if ((old ? toBase64Url(new Uint8Array(old)) : known.key) !== toBase64Url(bytes)) {
        await this.wait(sub.unsubscribe());
        sub = null;
        this.forget();
      }
    }
    // turned off or signed out meanwhile: the next round takes care of it
    if (this.user !== user || !this.wanted) return this.check();
    sub ??= await this.wait(man.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }));
    const { p256dh, auth } = sub.toJSON().keys ?? {};
    if (!p256dh || !auth) throw new Error('no keys');
    if (this.user !== user || !this.wanted) return this.check();
    // whose address it is has to be known even if the answer never arrives
    if (!same) this.write({ on: true, user, key: toBase64Url(bytes) });
    await this.wait(this.d.invoke({ action: 'subscribe', endpoint: sub.endpoint, p256dh, auth }));
    if (this.user !== user || !this.wanted) return this.check();
    this.write({ on: true, user, endpoint: sub.endpoint, key: toBase64Url(bytes), at: this.d.now() });
    this.failures = 0;
    this.nextTry = 0;
    if (!same) this.d.registered();
    this.d.changed();
  }

  /** The device has no address at the server any more; the player's choice stays. */
  private forget(): void {
    const { on, ...rest } = this.read();
    if (!Object.keys(rest).length) return;
    this.write(typeof on === 'boolean' ? { on } : {});
    this.d.changed();
  }
}

/** The server's public key: an uncompressed P-256 point (65 bytes, first one 4) in base64url; null if it is none. */
export function serverKey(key: unknown): Uint8Array<ArrayBuffer> | null {
  if (typeof key !== 'string' || !/^[\w-]{87}=?$/.test(key)) return null;
  const raw = atob(key.replace(/=$/, '').replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes.length === 65 && bytes[0] === 4 ? bytes : null;
}

function toBase64Url(b: Uint8Array): string {
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---------- the browser ----------

/** iPhone / iPad (an iPad calls itself a Mac): in a tab, or as an app from the home screen. */
function apple(): 'tab' | 'app' | null {
  const n = navigator as Navigator & { standalone?: boolean };
  if (!/iPhone|iPad|iPod/.test(n.userAgent) && !(/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1)) return null;
  return n.standalone === true || matchMedia('(display-mode: standalone)').matches ? 'app' : 'tab';
}

/** null: none here (old browser), or refused with an exception (sandboxed frame). */
export function serviceWorkers(): ServiceWorkerContainer | null {
  try {
    return navigator.serviceWorker ?? null;
  } catch {
    return null;
  }
}

export function browserPush(o: Pick<PushDeps, 'storage' | 'invoke' | 'formerly' | 'sessionStored' | 'changed' | 'registered'>): Push {
  const sw = serviceWorkers();
  return new Push({
    ...o,
    now: () => Date.now(),
    permission: () => (typeof Notification === 'undefined' ? null : Notification.permission),
    ask: () =>
      new Promise((done, fail) => {
        // (old browsers answer through the callback only)
        Notification.requestPermission(done)?.then(done, fail);
      }),
    canPush: !!sw && typeof PushManager !== 'undefined',
    manager: async () => (sw ? ((await sw.ready).pushManager as unknown as PushMan) : null),
    apple: apple(),
  });
}

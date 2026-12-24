/**
 * Where the game lives:
 * - not signed in / guest / unconfirmed account → this browser (localStorage `tamagotchi`)
 * - confirmed account → tamagotchi_saves in the account, with an offline copy `tamagotchi:<userId>`
 *
 * On the first confirmed sign-in the browser's pet moves into the account. If the account already has a different
 * pet, the player chooses which one to keep (never silently overwritten).
 */
import { applyMail, type MailOp } from '../game/actions.ts';
import { planNotices, type Notice } from '../game/plan.ts';
import { advance, newGame, normalize, ownNumber } from '../game/sim.ts';
import type { Game, GameEvent } from '../game/types.ts';
import type { OnlineState } from './account.ts';
import { loadCloud, saveCloud, StaleSave, type CloudSave, type Db } from './cloud.ts';

export const GUEST_KEY = 'tamagotchi';
const accountKey = (uid: string) => `tamagotchi:${uid}`;
const declinedKey = (uid: string) => `tamagotchi-declined:${uid}`;

interface Stored {
  game: Game;
  rev: number | null;
  /** Mailbox deliveries not yet confirmed in the cloud save (re-applied if another device's save wins). */
  pending?: MailOp[];
  /** Uploads of this copy whose answer has not arrived: the account may have one of them already. */
  sent?: Sent[];
}

/**
 * An upload, as it can be recognised in the account: its id travels in the save (`upload`). An old client carries the id
 * along into its own saves, but then with another savedAt. (savedAt alone could be the same on two devices.)
 */
interface Sent {
  id: string;
  savedAt: number;
}
/** Every try without connection adds one, and it is mostly the first that got through: enough for days (about 50 bytes each). */
const SENT_MAX = 500;

function isOwn(sent: Sent[], state: unknown): boolean {
  const st = state as { upload?: unknown; savedAt?: unknown } | null | undefined;
  return !!st && sent.some((s) => s.id === st.upload && s.savedAt === st.savedAt);
}

/** A pull waits this long for a running upload (a request can hang for minutes on a phone that was asleep). */
const PULL_WAIT_MS = 15_000;

function atMost(p: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, ms);
    void p.catch(() => undefined).then(() => (clearTimeout(timer), done()));
  });
}

/** The upcoming notices as they travel in the cloud save (Web Push). They only count for the revision they were made for. */
export interface PushPlan {
  rev: number;
  items: Notice[];
}

/**
 * The server takes at most 64 KB as jsonb, which is up to half as big again as the JSON text: a save that gets near it
 * goes without a plan (no notifications while closed, but it is saved).
 */
const PLAN_STATE_MAX = 40_000;

/** What is uploaded: the game and what it will have to say, for the revision `rev` this very save gets. */
export function withPlan(game: Game, rev: number, now: number): Game & { push?: PushPlan } {
  try {
    const state = { ...game, push: { rev, items: planNotices(game, now) } };
    return new TextEncoder().encode(JSON.stringify(state)).length <= PLAN_STATE_MAX ? state : game;
  } catch {
    return game; // saving comes first
  }
}

export interface SyncDeps {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  db: () => Db;
  now: () => number;
  /** Two different pets: which one to keep in the account? */
  choose: (browser: Game, account: Game) => Promise<'browser' | 'account'>;
  /** The game object was replaced (load, account switch, other device). `ev` = events of the catch-up simulation. */
  replaced: (g: Game, why: string | null, ev?: GameEvent[]) => void;
  notify: (msg: string) => void;
}

export class Sync {
  game: Game;
  private state: OnlineState = { status: 'unconfigured' };
  private rev: number | null = null;
  /** savedAt of the cloud save at `rev`: tells whether another device only simulated (see upload). */
  private baseSavedAt: number | null = null;
  /** Needs an upload: a player action or a delivery (pure simulation minutes are only saved in the browser). */
  private dirty = false;
  private dirtySince = 0;
  /** failed uploads in a row (server error or offline): the next try waits 5 s, 10 s, 20 s … up to 5 min */
  private failures = 0;
  private saving: Promise<void> | null = null;
  private switching: Promise<void> = Promise.resolve();
  /** Resolves once the first account state has been handled (until then `game` is only a guess: the browser pet). */
  private accountKnown!: () => void;
  private readonly firstAccount = new Promise<void>((r) => (this.accountKnown = r));
  /**
   * True while an account switch is deciding where the game comes from (cloud request, pet choice dialog). Meanwhile
   * `game` may still be the previous pet: nothing is saved, uploaded or delivered into it.
   */
  private busy = false;
  /** Account whose deliveries arrived while busy (they are parked in that account's browser copy). */
  private busyFrom: string | null = null;
  /** Applied mailbox deliveries that the cloud save does not contain yet. */
  private pending: MailOp[] = [];
  /** Uploads since `rev` without an answer (see Stored.sent). */
  private sent: Sent[] = [];
  /** Changes when another save or account takes over: answers to requests from before do not count any more. */
  private epoch = 0;
  cloudError = false;
  /** Events of the catch-up since the last visit (taken once by the app for the "while you were away" summary). */
  offline: GameEvent[];

  constructor(private readonly d: SyncDeps) {
    this.game = this.read(GUEST_KEY)?.game ?? newGame(d.now());
    this.offline = advance(this.game, d.now());
  }

  /** Returns and clears the catch-up events of the start. */
  takeOffline(): GameEvent[] {
    const ev = this.offline;
    this.offline = [];
    return ev;
  }

  /** True while an account switch is under way (the shown game may be about to be replaced). */
  get switchingAccount(): boolean {
    return this.busy;
  }

  /**
   * Applies a delivery from the server (gift, visits, marriage) exactly once and keeps it until the cloud save
   * contains it: if another device's save wins in the meantime, it is applied again on top of that save.
   * Returns the events (null if it was already applied, does not fit any more, or was parked during a switch).
   */
  mail(op: MailOp): GameEvent[] | null {
    if (this.busy) {
      this.park(op);
      return null;
    }
    const ev = applyMail(this.game, op);
    if (!ev) return null;
    if (this.online) this.pending.push(op);
    this.changed(true);
    return ev;
  }

  /** A delivery for the account we are switching away from: kept with that account's browser copy. */
  private park(op: MailOp): void {
    if (!this.busyFrom) return;
    const key = accountKey(this.busyFrom);
    const st = this.read(key);
    if (!st) return;
    st.pending = [...(st.pending ?? []), op];
    this.write(key, st);
  }

  /** Re-applies unconfirmed deliveries to a game that was loaded from elsewhere. Returns true if any applied. */
  private reapply(g: Game): boolean {
    let any = false;
    this.pending = this.pending.filter((op) => {
      if (g.mailSeen.includes(op.id)) return true; // already in that game; dropped once an upload contains it
      const ev = applyMail(g, op);
      any ||= ev !== null;
      return ev !== null; // no longer fits (e.g. the pet changed): forget it
    });
    return any;
  }

  get online(): boolean {
    return this.state.status === 'active' && !this.busy;
  }

  private key(): string {
    return this.online ? accountKey(this.state.userId!) : GUEST_KEY;
  }

  private read(key: string): Stored | null {
    try {
      const raw = this.d.storage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { game?: unknown; rev?: number | null; pending?: unknown; sent?: unknown } | null;
      // old format: the game itself
      const game = normalize(parsed && 'game' in parsed ? parsed.game : parsed, this.d.now());
      if (!game) return null;
      const pending = parsed && Array.isArray(parsed.pending) ? (parsed.pending as MailOp[]) : [];
      const sent = parsed && Array.isArray(parsed.sent) ? (parsed.sent as (Sent | null)[]).filter((x): x is Sent => typeof x?.id === 'string' && typeof x.savedAt === 'number') : [];
      return { game, rev: parsed && 'rev' in parsed ? (parsed.rev ?? null) : null, pending, sent };
    } catch {
      return null;
    }
  }

  private write(key: string, s: Stored): void {
    try {
      this.d.storage.setItem(key, JSON.stringify(s));
    } catch {
      this.d.notify('Speichern im Browser fehlgeschlagen (Speicher voll?).');
    }
  }

  /** Replaces the game (import, new start). Deliveries already applied stay applied (no second wedding). */
  replace(g: Game): void {
    if (this.busy) return;
    if (this.online && g.pet.id !== this.game.pet.id) this.d.storage.removeItem(declinedKey(this.state.userId!));
    g.mailSeen = [...new Set([...this.game.mailSeen, ...g.mailSeen])].slice(-200);
    this.game = g;
    advance(g, this.d.now());
    this.changed(true);
    this.d.replaced(g, null);
  }

  /**
   * Call after every change. `important` = player action or delivery (uploaded soon); simulation minutes only go to
   * the browser copy – every device simulates the same from the last upload, so uploading them would only bump the
   * revision and make another device's real action collide with it.
   */
  changed(important = false): void {
    if (this.busy) return;
    if (important) {
      // every real change gets a new savedAt (also settings toggled without an action function)
      this.game.savedAt = Math.max(this.d.now(), this.game.savedAt + 1);
      if (!this.dirty) this.dirtySince = this.d.now() - 50_000;
      this.dirty = true;
    }
    this.saveLocal();
  }

  saveLocal(): void {
    if (this.busy) return;
    this.write(this.key(), { game: this.game, rev: this.rev, ...(this.online && this.pending.length ? { pending: this.pending } : {}), ...(this.online && this.sent.length ? { sent: this.sent } : {}) });
  }

  /**
   * Periodic: uploads if there is an unsaved action (soon after it, or right away with `force`). `leaving`: the page is
   * being hidden or closed.
   */
  async flush(force = false, leaving = false): Promise<void> {
    if (!this.online || !this.dirty) return;
    if (!force && this.d.now() - this.dirtySince < 60_000) return;
    if (this.saving) {
      await this.saving;
      // an action made while that upload was under way is not in it; after an error the next try has to wait
      if (force && !this.cloudError) await this.flush(true, leaving);
      return;
    }
    this.saving = this.upload(leaving).finally(() => (this.saving = null));
    return this.saving;
  }

  private async upload(leaving: boolean, retry = true): Promise<void> {
    const uid = this.state.userId!;
    const g = this.game;
    const epoch = this.epoch;
    // a snapshot: changes made while the request is under way belong to the next upload
    const snap = JSON.parse(JSON.stringify(g)) as Game;
    this.dirty = false;
    // noted in the browser before it is sent: the answer may never arrive (connection lost, app closed)
    const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    this.sent = [...this.sent, { id, savedAt: snap.savedAt }].slice(-SENT_MAX);
    this.saveLocal();
    const failed = () => {
      this.dirty = true;
      this.cloudError = true;
      this.failures++;
      // back off: flush() uploads once dirtySince is 60 s old, so this delays the next automatic try
      this.dirtySince = this.d.now() - 60_000 + Math.min(5_000 * 2 ** (this.failures - 1), 5 * 60_000);
    };
    try {
      const rev = await saveCloud(this.d.db(), uid, { ...withPlan(snap, (this.rev ?? 0) + 1, this.d.now()), upload: id }, this.rev, leaving);
      if (epoch !== this.epoch) return; // another account or save took over while this was under way
      this.cloudError = false;
      this.confirm(rev, snap);
    } catch (e) {
      if (epoch !== this.epoch) return;
      if (!(e instanceof StaleSave)) return failed();
      let cloud: CloudSave | null;
      try {
        cloud = await loadCloud(this.d.db(), uid);
      } catch {
        if (epoch === this.epoch) failed();
        return;
      }
      if (epoch !== this.epoch || !cloud) return;
      const st = cloud.state as Partial<Game> | undefined;
      if (isOwn(this.sent, st)) {
        // Nobody else: an earlier upload of ours got through, only its answer was lost. Ours goes on top of it.
        this.adopt(cloud);
        if (this.dirty && retry) await this.upload(leaving, false);
        return;
      }
      // Another device saved. If it only simulated (same savedAt as our base, same pet), our game already contains
      // everything it has: keep ours and save it on top of the new revision.
      if (retry && st && this.baseSavedAt !== null && st.savedAt === this.baseSavedAt && st.pet?.id === g.pet.id && this.game === g) {
        this.rev = cloud.rev;
        this.sent = [];
        await this.upload(leaving, false);
        return;
      }
      this.take(cloud, 'Spielstand von einem anderen Gerät geladen.');
    }
  }

  /** The account has our save `saved` as revision `rev`. */
  private confirm(rev: number, saved: Game): void {
    this.rev = rev;
    this.baseSavedAt = saved.savedAt;
    this.sent = []; // (an older one still under way comes too late: its revision is taken)
    this.failures = 0;
    this.pending = this.pending.filter((op) => !saved.mailSeen?.includes(op.id));
    this.saveLocal();
    if (this.read(GUEST_KEY)?.game.pet.id === saved.pet.id) this.d.storage.removeItem(GUEST_KEY); // moved into the account
  }

  /** The account's save is an upload of ours without an answer: the game goes on, what came after it is uploaded. */
  private adopt(cloud: CloudSave): void {
    const saved = cloud.state as Game;
    this.epoch++;
    this.confirm(cloud.rev, saved);
    this.stillDirty(saved.savedAt);
  }

  /** Something was done since the save of `savedAt` (every action changes it): it has to be uploaded. */
  private stillDirty(savedAt: number): void {
    this.dirty ||= this.game.savedAt !== savedAt;
    if (this.dirty) this.dirtySince = this.d.now() - 50_000;
    else this.cloudError = false;
  }

  /** Loads the account's save if another device saved a newer revision (`why`: in any case, and what the player is told). */
  async pull(why: string | null = null): Promise<void> {
    if (!this.online) return;
    const uid = this.state.userId!;
    const mine = () => this.online && this.state.userId === uid;
    try {
      for (let i = 0; i < 3; i++) {
        // an upload under way first: in between, the account may hold a save this device does not know as its own yet
        if (this.saving) await atMost(this.saving, PULL_WAIT_MS);
        if (!mine()) return;
        const { rev, epoch } = this;
        const cloud = await loadCloud(this.d.db(), uid);
        if (!mine()) return;
        // saved meanwhile: this answer may be older than that save
        if (rev !== this.rev || epoch !== this.epoch || (this.saving && i < 2)) continue;
        // reachable again; with an action still waiting for its upload the error stays until that upload succeeds
        if (!this.dirty) this.cloudError = false;
        if (cloud && (cloud.rev !== this.rev || why)) this.take(cloud, why);
        return;
      }
    } catch {
      this.cloudError = true;
    }
  }

  /** The account has another revision than the one this device knows. */
  private take(cloud: CloudSave, why: string | null): void {
    if (isOwn(this.sent, cloud.state)) return this.adopt(cloud);
    const g = normalize(cloud.state, this.d.now());
    if (!g) return;
    this.epoch++;
    this.sent = [];
    this.rev = cloud.rev;
    // another device only simulated since our base: nothing new for us (our game is at least as far)
    if (!why && g.savedAt === this.baseSavedAt && g.pet.id === this.game.pet.id) {
      this.stillDirty(g.savedAt);
      this.saveLocal();
      return;
    }
    this.baseSavedAt = g.savedAt;
    const ev = advance(g, this.d.now());
    // gifts, visits and marriages this device received must not get lost
    const reapplied = this.reapply(g);
    this.game = g;
    this.dirty = false;
    if (reapplied) this.changed(true);
    else this.saveLocal();
    this.d.replaced(g, why ?? 'Spielstand von einem anderen Gerät geladen.', ev);
  }

  /**
   * Before the account state is known, a signed-in player's page shows and saves this browser's pet – a new egg if
   * there is none (it moved into the account). That egg is no pet of the player: left in the browser it would hatch
   * by the next visit, ask for a name and offer itself as "the browser pet" every time. Such placeholders (fresh
   * eggs, and pets hatched from them that the player never named or cared for, see `ownPet`) go when the account
   * takes over; a real browser pet is kept for signing out.
   */
  private dropPlaceholder(guest: Game | undefined, playing: Game): void {
    if (guest && guest.pet.id !== playing.pet.id && !ownPet(guest)) this.d.storage.removeItem(GUEST_KEY);
  }

  /** The account changed: decide where the game comes from. Serialised (a second change waits for the first). */
  setAccount(s: OnlineState): Promise<void> {
    this.switching = this.switching.then(() => this.switchTo(s)).catch(() => undefined);
    void this.switching.then(() => this.accountKnown());
    return this.switching;
  }

  /**
   * Resolves when the shown game is the real one: the first account state was handled and no account switch is under
   * way. Before that a signed-in player sees this browser's own pet (or a placeholder egg) – nothing to ask about.
   */
  async settled(): Promise<void> {
    await this.firstAccount;
    let s: Promise<void>;
    do {
      s = this.switching;
      await s;
    } while (s !== this.switching);
  }

  private async switchTo(s: OnlineState): Promise<void> {
    const wasOnline = this.online;
    const prevUser = this.state.userId;
    if (wasOnline) {
      this.saveLocal();
      await this.flush(true).catch(() => undefined);
    }
    const online = s.status === 'active';
    if (wasOnline && online && prevUser === s.userId) {
      this.state = s;
      return;
    }
    // From here until finish() nothing touches storage or the cloud: the shown game may be the wrong one.
    this.busy = true;
    this.epoch++;
    this.busyFrom = wasOnline ? (prevUser ?? null) : null;
    this.state = s;
    this.rev = null;
    this.baseSavedAt = null;
    this.pending = [];
    this.sent = [];
    this.dirty = false;
    const finish = (game: Game, rev: number | null, base: number | null, pending: MailOp[], why: string | null, upload: boolean, sent: Sent[] = []): Promise<void> => {
      this.busy = false;
      this.busyFrom = null;
      this.rev = rev;
      this.baseSavedAt = base;
      this.pending = pending;
      this.sent = sent;
      const ev = advance(game, this.d.now());
      // the start's catch-up was the browser pet's: another pet's catch-up comes with replaced()
      if (game !== this.game) this.offline = [];
      this.game = game;
      if (upload) this.changed(true);
      else this.saveLocal();
      this.d.replaced(game, why, ev);
      return upload ? this.flush(true) : Promise.resolve();
    };
    try {
      if (!online) {
        // signed out of an account: back to this browser's own pet (or a new egg)
        if (wasOnline) await finish(this.read(GUEST_KEY)?.game ?? newGame(this.d.now()), null, null, [], null, false);
        return;
      }

      const uid = s.userId!;
      const cached = this.read(accountKey(uid));
      const guest = this.read(GUEST_KEY);
      // the browser pet as it is on screen right now (more recent than its stored copy)
      const guestGame = guest && !wasOnline && this.game.pet.id === guest.game.pet.id ? this.game : guest?.game;
      let cloud: { game: Game; rev: number; own: boolean } | null = null;
      try {
        const c = await loadCloud(this.d.db(), uid);
        this.cloudError = false;
        const g = c && normalize(c.state, this.d.now());
        if (c && g) cloud = { game: g, rev: c.rev, own: !!cached && isOwn(cached.sent ?? [], c.state) };
      } catch {
        // offline: play the cached copy, upload later
        this.cloudError = true;
        const g = cached?.game ?? guestGame ?? newGame(this.d.now());
        if (cached) this.dropPlaceholder(guestGame, g);
        await finish(g, cached?.rev ?? null, null, cached?.pending ?? [], 'Offline – dein Spielstand wird hochgeladen, sobald wieder Verbindung besteht.', false, cached?.sent);
        this.dirty = true;
        return;
      }

      let game: Game;
      let dirty = false;
      let why: string | null = null;
      let rev: number | null = null;
      let base: number | null = null;
      if (cloud) {
        game = cloud.game;
        rev = cloud.rev;
        base = cloud.game.savedAt;
        // offline progress of this device, based on the same revision
        const ahead = cached && cached.rev === cloud.rev && cached.game.pet.id === game.pet.id && cached.game.savedAt > game.savedAt;
        // the account has an upload of this very copy (closed before the answer came): anything done after it counts
        const after = cached && cloud.own && cached.game.savedAt !== game.savedAt;
        if (cached && (ahead || after)) {
          game = cached.game;
          dirty = true;
        }
        const declined = this.d.storage.getItem(declinedKey(uid));
        if (guestGame && guestGame.pet.id !== game.pet.id && ownPet(guestGame) && declined !== guestGame.pet.id) {
          const pick = await this.d.choose(guestGame, game);
          if (pick === 'browser') {
            game = guestGame;
            dirty = true;
            why = `${game.pet.name} lebt jetzt in deinem Konto.`;
          } else this.d.storage.setItem(declinedKey(uid), guestGame.pet.id);
        } else if (guestGame && guestGame.pet.id === game.pet.id) this.d.storage.removeItem(GUEST_KEY);
      } else {
        game = cached?.game ?? (wasOnline ? undefined : guestGame) ?? newGame(this.d.now());
        dirty = true;
        why = meaningful(game) ? `${game.pet.name} lebt jetzt in deinem Konto und ist auf allen Geräten dabei.` : null;
      }
      this.dropPlaceholder(guestGame, game);
      // deliveries this device applied (or parked) before but never uploaded
      this.pending = cached?.pending ?? [];
      if (this.reapply(game)) dirty = true;
      // an upload of the last visit may still arrive on top of the same revision
      const sent = cached && cached.rev === rev ? cached.sent : [];
      await finish(game, rev, base, this.pending, why, dirty, sent);
    } finally {
      this.busy = false;
      this.busyFrom = null;
    }
  }
}

/** A pet worth keeping (not just a fresh egg). */
export function meaningful(g: Game): boolean {
  return g.pet.stage !== 'egg' || g.pet.generation > 1 || g.history.length > 0;
}

/**
 * The player did something with this game. Every pet that hatches while the game is open gets the naming dialog
 * (answered or dismissed: `named`), so a hatched pet without a name and without any trace of care only ever lived in
 * the background: a placeholder egg of a signed-in player (old start-up bug), never shown long enough to be played.
 * Traces: the name, feeding (meals, snacks, the starting apples), cleaning, medicine, minigames, shopping, scolding,
 * daycare, deliveries, a further generation. (Simulation alone – hatching, growing, poops, care mistakes, daily bonus
 * and achievements – leaves none of these.)
 */
export function playedWith(g: Game): boolean {
  const s = g.stats;
  const start = newGame(0).inventory;
  const food = new Set([...Object.keys(start), ...Object.keys(g.inventory)]);
  return (
    g.pet.named === true ||
    g.pet.generation > 1 ||
    g.pet.discipline > 0 ||
    g.daycare ||
    s.meals + s.snacks + s.cleaned + s.healed + s.gamesPlayed + s.visits + s.giftsSent + s.giftsReceived > 0 ||
    g.owned.length > 0 ||
    g.mailSeen.length > 0 ||
    [...food].some((k) => ownNumber(g.inventory, k) !== ownNumber(start, k))
  );
}

/** This browser's pet is the player's own: offered when signing in to an account with another pet, kept for signing out. */
function ownPet(g: Game): boolean {
  return meaningful(g) && playedWith(g);
}

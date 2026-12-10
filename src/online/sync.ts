/**
 * Where the game lives:
 * - not signed in / guest / unconfirmed account → this browser (localStorage `tamagotchi`)
 * - confirmed account → tamagotchi_saves in the account, with an offline copy `tamagotchi:<userId>`
 *
 * On the first confirmed sign-in the browser's pet moves into the account. If the account already has a different
 * pet, the player chooses which one to keep (never silently overwritten).
 */
import { applyMail, type MailOp } from '../game/actions.ts';
import { advance, newGame, normalize } from '../game/sim.ts';
import type { Game, GameEvent } from '../game/types.ts';
import type { OnlineState } from './account.ts';
import { loadCloud, saveCloud, StaleSave, type Db } from './cloud.ts';

export const GUEST_KEY = 'tamagotchi';
const accountKey = (uid: string) => `tamagotchi:${uid}`;
const declinedKey = (uid: string) => `tamagotchi-declined:${uid}`;

interface Stored {
  game: Game;
  rev: number | null;
  /** Mailbox deliveries not yet confirmed in the cloud save (re-applied if another device's save wins). */
  pending?: MailOp[];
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
  private dirty = false;
  private dirtySince = 0;
  private saving: Promise<void> | null = null;
  private switching: Promise<void> = Promise.resolve();
  /** Applied mailbox deliveries that the cloud save does not contain yet. */
  private pending: MailOp[] = [];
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

  /**
   * Applies a delivery from the server (gift, visits, marriage) exactly once and keeps it until the cloud save
   * contains it: if another device's save wins in the meantime, it is applied again on top of that save.
   * Returns the events (null if it was already applied or does not fit any more).
   */
  mail(op: MailOp): GameEvent[] | null {
    const ev = applyMail(this.game, op);
    if (!ev) return null;
    if (this.online) this.pending.push(op);
    this.changed(true);
    return ev;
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
    return this.state.status === 'active';
  }

  private key(): string {
    return this.online ? accountKey(this.state.userId!) : GUEST_KEY;
  }

  private read(key: string): Stored | null {
    try {
      const raw = this.d.storage.getItem(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { game?: unknown; rev?: number | null; pending?: unknown } | null;
      // old format: the game itself
      const game = normalize(parsed && 'game' in parsed ? parsed.game : parsed, this.d.now());
      if (!game) return null;
      const pending = parsed && Array.isArray(parsed.pending) ? (parsed.pending as MailOp[]) : [];
      return { game, rev: parsed && 'rev' in parsed ? (parsed.rev ?? null) : null, pending };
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

  /** Replaces the game (import, new start). */
  replace(g: Game): void {
    if (this.online && g.pet.id !== this.game.pet.id) this.d.storage.removeItem(declinedKey(this.state.userId!));
    this.game = g;
    advance(g, this.d.now());
    this.changed(true);
    this.d.replaced(g, null);
  }

  /** Call after every change. `important` = user action (uploaded soon), else simulation only. */
  changed(important = false): void {
    if (!this.dirty) this.dirtySince = this.d.now();
    this.dirty = true;
    if (important) this.dirtySince = Math.min(this.dirtySince, this.d.now() - 50_000);
    this.saveLocal();
  }

  saveLocal(): void {
    this.write(this.key(), { game: this.game, rev: this.rev, ...(this.online && this.pending.length ? { pending: this.pending } : {}) });
  }

  /** Periodic: uploads if dirty for a while (or `force`). */
  async flush(force = false): Promise<void> {
    if (!this.online || !this.dirty) return;
    if (!force && this.d.now() - this.dirtySince < 60_000) return;
    if (this.saving) return this.saving;
    this.saving = this.upload().finally(() => (this.saving = null));
    return this.saving;
  }

  private async upload(): Promise<void> {
    const uid = this.state.userId!;
    const g = this.game;
    // a snapshot: changes made while the request is under way belong to the next upload
    const snap = JSON.parse(JSON.stringify(g)) as Game;
    this.dirty = false;
    try {
      this.rev = await saveCloud(this.d.db(), uid, snap, this.rev);
      this.cloudError = false;
      this.pending = this.pending.filter((op) => !snap.mailSeen.includes(op.id));
      this.saveLocal();
      if (this.read(GUEST_KEY)?.game.pet.id === g.pet.id) this.d.storage.removeItem(GUEST_KEY); // moved into the account
    } catch (e) {
      if (e instanceof StaleSave) {
        await this.pull('Spielstand von einem anderen Gerät geladen.');
        return;
      }
      this.dirty = true;
      this.cloudError = true;
    }
  }

  /** Loads the account's save if another device saved a newer revision. */
  async pull(why: string | null = null): Promise<void> {
    if (!this.online) return;
    const uid = this.state.userId!;
    try {
      const cloud = await loadCloud(this.d.db(), uid);
      if (!cloud) return;
      if (cloud.rev === this.rev && !why) return;
      const g = normalize(cloud.state, this.d.now());
      if (!g) return;
      const ev = advance(g, this.d.now());
      // gifts, visits and marriages this device received must not get lost
      const reapplied = this.reapply(g);
      this.game = g;
      this.rev = cloud.rev;
      this.dirty = false;
      if (reapplied) this.changed(true);
      else this.saveLocal();
      this.d.replaced(g, why ?? 'Spielstand von einem anderen Gerät geladen.', ev);
    } catch {
      this.cloudError = true;
    }
  }

  /** The account changed: decide where the game comes from. Serialised (a second change waits for the first). */
  setAccount(s: OnlineState): Promise<void> {
    this.switching = this.switching.then(() => this.switchTo(s)).catch(() => undefined);
    return this.switching;
  }

  private async switchTo(s: OnlineState): Promise<void> {
    const wasOnline = this.online;
    const prevUser = this.state.userId;
    if (wasOnline) {
      this.saveLocal();
      await this.flush(true).catch(() => undefined);
    }
    this.state = s;
    if (!this.online || prevUser !== s.userId) this.pending = [];
    if (!this.online) {
      this.rev = null;
      if (wasOnline) {
        // signed out of an account: back to this browser's own pet (or a new egg)
        this.game = this.read(GUEST_KEY)?.game ?? newGame(this.d.now());
        advance(this.game, this.d.now());
        this.saveLocal();
        this.d.replaced(this.game, null);
      }
      return;
    }
    if (wasOnline && prevUser === s.userId) return;

    const uid = s.userId!;
    const cached = this.read(accountKey(uid));
    const guest = this.read(GUEST_KEY);
    let cloud: { game: Game; rev: number } | null = null;
    try {
      const c = await loadCloud(this.d.db(), uid);
      const g = c && normalize(c.state, this.d.now());
      if (c && g) cloud = { game: g, rev: c.rev };
    } catch {
      // offline: play the cached copy, upload later
      this.cloudError = true;
      const g = cached?.game ?? guest?.game ?? this.game;
      this.rev = cached?.rev ?? null;
      this.pending = cached?.pending ?? [];
      this.game = g;
      const ev = advance(g, this.d.now());
      this.d.replaced(g, 'Offline – dein Spielstand wird hochgeladen, sobald wieder Verbindung besteht.', ev);
      this.dirty = true;
      return;
    }

    let game: Game;
    let dirty = false;
    let why: string | null = null;
    if (cloud) {
      game = cloud.game;
      this.rev = cloud.rev;
      // offline progress of this device, based on the same revision
      if (cached && cached.rev === cloud.rev && cached.game.pet.id === game.pet.id && cached.game.savedAt > game.savedAt) {
        game = cached.game;
        dirty = true;
      }
      const declined = this.d.storage.getItem(declinedKey(uid));
      if (guest && guest.game.pet.id !== game.pet.id && meaningful(guest.game) && declined !== guest.game.pet.id) {
        const pick = await this.d.choose(guest.game, game);
        if (pick === 'browser') {
          game = guest.game;
          dirty = true;
          why = `${game.pet.name} lebt jetzt in deinem Konto.`;
        } else this.d.storage.setItem(declinedKey(uid), guest.game.pet.id);
      } else if (guest && guest.game.pet.id === game.pet.id) this.d.storage.removeItem(GUEST_KEY);
    } else {
      this.rev = null;
      game = cached?.game ?? guest?.game ?? this.game;
      dirty = true;
      why = meaningful(game) ? `${game.pet.name} lebt jetzt in deinem Konto und ist auf allen Geräten dabei.` : null;
    }
    // deliveries this device applied before but never uploaded (e.g. the page was closed offline)
    this.pending = cached?.pending ?? [];
    if (this.reapply(game)) dirty = true;
    const ev = advance(game, this.d.now());
    this.game = game;
    this.saveLocal();
    this.d.replaced(game, why, ev);
    if (dirty) {
      this.dirty = true;
      await this.flush(true);
    }
  }
}

/** A pet worth keeping (not just a fresh egg). */
export function meaningful(g: Game): boolean {
  return g.pet.stage !== 'egg' || g.pet.generation > 1 || g.history.length > 0;
}

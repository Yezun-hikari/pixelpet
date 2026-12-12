/** Glue: game loop, events → animation / sound / messages, saving, online polling. */
import * as A from './game/actions.ts';
import { marriageFriendshipMissing, ownMarriageBlock, whimText } from './game/info.ts';
import { ACHIEVEMENT, DIRTY_POOP, FORMS, ITEM, MARRY_STAGES } from './game/rules.ts';
import { advance, hatched, localDay, log, startNextGeneration } from './game/sim.ts';
import type { Game, GameEvent } from './game/types.ts';
import type { Result } from './minigames/games.ts';
import { getClient, safeConfigured, watchAccount, errorMessage, type OnlineState } from './online/account.ts';
import { profileKey, Social, STICKERS, type FriendRequest, type Profile, type Proposal } from './online/social.ts';
import { Sync } from './online/sync.ts';
import { Device } from './ui/device.ts';
import { askName, choosePet } from './ui/dialogs.ts';
import { toast } from './ui/dom.ts';
import { setSound, sfx } from './ui/sound.ts';

/** A refusal with a German message (errorMessage() in online/account.ts shows `message` for tamagotchi_* hints). */
export class GameError extends Error {
  readonly hint = 'tamagotchi_check';
}

/** Catch-ups longer than this (minutes) are summarised instead of animated one by one. */
const LIVE_STEPS = 5;

const mailId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export class App {
  readonly sync: Sync;
  readonly device: Device;
  online: OnlineState = { status: safeConfigured() ? 'signedOut' : 'unconfigured' };
  social: Social | null = null;
  private listeners = new Set<(full: boolean) => void>();
  private lastProfile = '';
  private lastProfileAt = 0;
  profileError: string | null = null;
  /** Open marriage proposals for the current pet, refreshed on every poll (for a badge / list in the UI). */
  proposals: Proposal[] = [];
  private seenProposals = new Set<number>();
  /** Incoming friend requests, refreshed on every poll and by the "Freunde" view. */
  friendRequests: FriendRequest[] = [];
  private seenFriendRequests = new Set<string>();
  /** Identifies the open requests of both directions (changes when one is sent, answered or withdrawn). */
  requestsKey = '';
  private asking = false;
  /** The game shown is the one really played (account known): catch-up summary and daily bonus were given to it. */
  private welcomed = false;
  private titleBase = document.title;

  constructor() {
    this.sync = new Sync({
      storage: safeStorage(),
      db: () => getClient(),
      now: () => Date.now(),
      choose: (browser, account) => choosePet(browser, account),
      replaced: (g, why, ev) => {
        this.device.reset();
        setSound(g.settings.sound);
        if (why) toast(why);
        // only worth a message if something important happened since that save
        if (ev?.some((e) => e.kind === 'gone' || e.kind === 'evolve' || e.kind === 'hatch' || e.kind === 'sick' || e.kind === 'mistake')) this.summarise(ev);
        this.emit(true);
        void this.maybeName();
      },
      notify: (m) => toast(m),
    });
    setSound(this.g.settings.sound);

    this.device = new Device({
      game: () => this.g,
      feed: (f) => this.act(A.feed(this.g, f)),
      clean: () => this.act(A.clean(this.g)),
      medicine: () => this.act(A.medicine(this.g)),
      light: () => {
        const ev = A.toggleLight(this.g);
        this.act(ev);
        if (!ev.some((e) => e.kind === 'refuse')) this.device.say(this.g.pet.lightsOn ? 'Licht an.' : 'Licht aus.');
      },
      scold: () => this.act(A.scold(this.g)),
      praise: () => this.act(A.praise(this.g)),
      toy: (id) => {
        const ev = A.useToy(this.g, id, Date.now());
        if (ev.some((e) => e.kind === 'happy')) this.device.animate('toy', id);
        this.act(ev.filter((e) => e.kind !== 'happy'));
        if (ev.some((e) => e.kind === 'happy')) sfx.happy();
      },
      startGame: () => {
        const ev = A.canPlay(this.g);
        if (ev.length) {
          this.act(ev);
          return false;
        }
        return true;
      },
      gameOver: (r: Result) => this.act(A.playResult(this.g, r.won, r.coins)),
    });
  }

  get g(): Game {
    return this.sync.game;
  }

  /** Panel and header listen here. `full` = re-render content, else only live numbers. */
  onChange(cb: (full: boolean) => void): void {
    this.listeners.add(cb);
  }

  emit(full: boolean): void {
    for (const cb of this.listeners) cb(full);
  }

  start(): void {
    // until the account is known a signed-in player sees this browser's pet (or a placeholder egg): no summary,
    // bonus or achievements for it – they go to the pet that is really played
    void this.sync.settled().then(() => this.welcome());
    this.device.start();
    setInterval(() => this.tick(), 1000);
    setInterval(() => void this.poll(), 120_000);
    // back online: upload right away instead of waiting for the retry delay
    window.addEventListener('online', () => void this.sync.flush(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.sync.saveLocal();
        void this.sync.flush(true);
      } else {
        this.tick();
        void this.sync.pull();
        void this.poll();
      }
    });
    window.addEventListener('pagehide', () => this.sync.saveLocal());
    void this.maybeName();

    void watchAccount((s) => {
      if (s.status !== this.online.status || s.userId !== this.online.userId) {
        // another account (or none): the old one's proposals and requests are not this one's
        this.proposals = [];
        this.friendRequests = [];
        this.requestsKey = '';
      }
      this.online = s;
      this.social = s.status === 'active' || s.status === 'guest' || s.status === 'pending' ? new Social(getClient()) : null;
      this.lastProfile = '';
      void this.sync.setAccount(s).then(() => {
        this.emit(true);
        void this.poll();
      });
      this.emit(true);
    });
  }

  /** Once the played game is known: what happened since the last visit, and today's bonus. */
  private welcome(): void {
    // offline time since the last visit (empty if the account's game replaced the browser's: replaced() told about it)
    const ev = [...this.sync.takeOffline(), ...advance(this.g, Date.now())];
    this.summarise(ev);
    const bonus = A.dailyBonus(this.g, Date.now());
    this.events(bonus, true);
    // only the bonus is worth an upload (simulation minutes stay in the browser, see Sync.changed)
    this.sync.changed(bonus.length > 0);
    this.welcomed = true;
    this.emit(true);
  }

  private tick(): void {
    const before = this.g.lastTick;
    const ev = advance(this.g, Date.now());
    if (this.g.lastTick !== before) {
      // after a long pause (computer asleep, tab frozen) one summary instead of a burst of animations
      if (this.g.lastTick - before > LIVE_STEPS * 60_000) this.summarise(ev);
      else this.events(ev, true);
      this.sync.changed(false);
      this.emit(ev.length > 0);
    }
    // the page stayed open over midnight (or another account's pet came in): today's bonus, never for a pet that is
    // only shown until the account is known or is being replaced
    if (this.welcomed && !this.sync.switchingAccount && localDay(Date.now()) !== this.g.bonusDay) this.act(A.dailyBonus(this.g, Date.now()));
    void this.sync.flush();
    if (this.sync.online) void this.publish(false);
    const calling = this.g.pet.callMin !== null && !this.g.daycare;
    document.title = calling && document.hidden ? `(!) ${this.titleBase}` : this.titleBase;
  }

  /** A player action: animate, save soon. */
  act(ev: GameEvent[]): void {
    this.events(ev, true);
    this.sync.changed(true);
    this.emit(true);
    if (this.sync.online) void this.publish(false);
  }

  private events(ev: GameEvent[], live: boolean): void {
    const g = this.g;
    const p = g.pet;
    let coins = 0;
    const coinWhy: string[] = [];
    for (const e of ev) {
      switch (e.kind) {
        case 'hatch':
          this.device.animate('hatch');
          sfx.hatch();
          this.device.say(`Ein neues Haustier ist geschlüpft!`);
          void this.maybeName();
          break;
        case 'evolve':
          this.device.animate('evolve');
          sfx.hatch();
          this.device.say(e.from === e.to ? `${p.name} ist jetzt ein Senior.` : `${p.name} hat sich zu ${FORMS[e.to].name} entwickelt!`);
          break;
        case 'sleep':
          if (this.device.playing) this.device.reset();
          if (p.lightsOn) {
            this.device.say(`${p.name} ist müde und schläft. Mach das Licht aus!`);
            sfx.call();
            this.notify(`${p.name} schläft – Licht aus!`);
          } else this.device.say(`${p.name} schläft. Gute Nacht!`);
          break;
        case 'wake':
          this.device.say(`Guten Morgen, ${p.name}!`);
          break;
        case 'sick':
          this.device.say(`${p.name} ist krank – Medizin geben.`);
          sfx.bad();
          this.notify(`${p.name} ist krank!`);
          break;
        case 'poop':
          if (live) this.device.say(`${p.name} hat ein Häufchen gemacht.`);
          break;
        case 'call':
          sfx.call();
          if (p.hunger <= 0) this.notify(`${p.name} hat Hunger!`);
          else if (p.happy <= 0) this.notify(`${p.name} ist traurig.`);
          else if (p.poop >= DIRTY_POOP) this.notify(`${p.name} braucht ein sauberes Zuhause.`);
          break;
        case 'whim':
          sfx.call();
          this.device.say(whimText(p.name));
          this.notify(whimText(p.name));
          break;
        case 'info':
          this.device.say(e.text);
          break;
        case 'gone':
          this.device.reset();
          sfx.sad();
          this.device.say(`${p.name} ist zu den Sternen gereist.`);
          break;
        case 'marry':
          this.device.reset();
          {
            const old = g.history[0];
            this.device.animate('marry', undefined, {
              look: old ? { form: old.form, hat: g.hat, bg: g.bg, senior: false } : undefined,
              partner: { form: e.partner.form, hat: null, bg: null, senior: false },
            });
          }
          sfx.hatch();
          this.device.say(`Hochzeit! Dein Haustier und ${e.partner.petName} (von ${e.partner.username}) ziehen zusammen aus.`);
          break;
        case 'egg':
          if (e.parents) {
            this.device.say(`Das Ei von ${e.parents[0]} und ${e.parents[1]} ist da! Es schlüpft in zwei Minuten.`);
            toast(`Ein Ei von ${e.parents[0]} und ${e.parents[1]}!`);
          } else this.device.say('Ein neues Ei! Es schlüpft in zwei Minuten.');
          break;
        case 'eat':
          this.device.animate('eat', e.item);
          sfx.eat();
          this.device.say(e.item === 'meal' ? 'Mampf!' : e.item === 'snack' ? 'Lecker!' : `${ITEM[e.item]?.name ?? 'Lecker'}!`);
          break;
        case 'refuse':
          this.device.animate('refuse');
          sfx.bad();
          this.device.say(e.why);
          break;
        case 'happy':
          this.device.animate('happy');
          sfx.happy();
          break;
        case 'sad':
          this.device.animate('sad');
          sfx.sad();
          break;
        case 'clean':
          this.device.animate('clean');
          sfx.happy();
          this.device.say('Blitzblank!');
          break;
        case 'heal':
          this.device.animate('heal');
          sfx.happy();
          this.device.say(`${p.name} ist wieder gesund!`);
          break;
        case 'achievement':
          toast(`Erfolg: ${ACHIEVEMENT[e.id].name}`);
          break;
        case 'coins':
          coins += e.amount;
          coinWhy.push(e.why);
          break;
        case 'mistake':
          break;
      }
    }
    if (coins) {
      sfx.coin();
      toast(`+${coins} Münzen (${[...new Set(coinWhy)].join(', ')})`);
    }
  }

  /** Offline catch-up: one summary instead of a burst of animations. */
  private summarise(ev: GameEvent[]): void {
    if (!ev.length) return;
    const p = this.g.pet;
    const n = (k: GameEvent['kind']) => ev.filter((e) => e.kind === k).length;
    const parts: string[] = [];
    const evo = ev.filter((e) => e.kind === 'evolve' || e.kind === 'hatch').length;
    if (evo) parts.push(`${evo}× entwickelt`);
    if (n('poop')) parts.push(`${n('poop')} Häufchen`);
    if (n('sick')) parts.push('krank geworden');
    if (n('mistake')) parts.push(`${n('mistake')} Pflegefehler`);
    if (ev.some((e) => e.kind === 'gone')) parts.push('zu den Sternen gereist');
    if (n('marry')) parts.push('geheiratet');
    if (parts.length) this.device.say(`Während du weg warst (${p.name}): ${parts.join(', ')}.`);
    this.events(ev.filter((e) => e.kind === 'achievement' || e.kind === 'coins'), false);
  }

  /** Friends who were here live a moment ago (their visit was announced already; the mailbox's "war zu Besuch" is not). */
  private liveVisitors = new Map<string, number>();

  /** A friend's pet came over live (visit.ts): its visit in the mailbox is not announced again. */
  noteLiveVisitor(username: string): void {
    this.liveVisitors.set(username, Date.now());
  }

  /** A system notification while the page is hidden (if allowed in the settings). */
  notify(text: string): void {
    if (!document.hidden || !this.g.settings.notify || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;
    const opts: NotificationOptions = { body: text, tag: 'pixelpet', icon: `${import.meta.env.BASE_URL}icon.svg` };
    const page = () => {
      try {
        new Notification('Pixelpet', opts);
      } catch {
        /* not allowed outside a service worker here */
      }
    };
    // Android (Chrome, Brave …) only shows notifications of a service worker: `new Notification` throws there
    const sw = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    if (!sw) return page();
    sw.getRegistration()
      .then((reg) => (reg?.active ? reg.showNotification('Pixelpet', opts) : page()))
      .catch(page);
  }

  private async maybeName(): Promise<void> {
    if (this.asking) return;
    this.asking = true;
    let again = false;
    try {
      // a signed-in player first sees this browser's pet: only the pet that is really played gets a name
      await this.sync.settled();
      const p = this.g.pet;
      if (!hatched(p) || p.named) return;
      const name = await askName(p.name);
      // an account switch meanwhile: the name goes to the pet that is played afterwards, not into a discarded one
      await this.sync.settled();
      const g = this.g;
      if (g.pet.id !== p.id) {
        again = true; // another pet now (other account / device): ask for that one
        return;
      }
      if (name) A.rename(g, name);
      g.pet.named = true;
      log(g, Date.now(), `Das Haustier heißt jetzt ${g.pet.name}.`);
      this.sync.changed(true);
      this.emit(true);
    } finally {
      this.asking = false;
      if (again) void this.maybeName();
    }
  }

  /** New egg after the pet has gone (no-op otherwise, so a double click cannot skip a generation). */
  newEgg(): void {
    const ev: GameEvent[] = [];
    startNextGeneration(this.g, ev);
    if (ev.length) this.act(ev);
  }

  // ---------- online ----------

  async publish(force: boolean): Promise<void> {
    if (!this.sync.online || !this.social) return;
    const g = this.g;
    const key = profileKey(g);
    const due = Date.now() - this.lastProfileAt > 10 * 60_000;
    if (!force && key === this.lastProfile && !due) return;
    if (!force && this.profileError && key === this.lastProfile && !due) return; // after an error: retried every 10 minutes
    this.lastProfile = key;
    this.lastProfileAt = Date.now();
    try {
      await this.social.publish(g);
      if (this.profileError) {
        this.profileError = null;
        this.emit(true);
      }
    } catch (e) {
      const msg = await errorMessage(e, 'Profil konnte nicht veröffentlicht werden.');
      if (msg !== this.profileError) {
        this.profileError = msg;
        this.emit(true);
      }
    }
  }

  /** Mailbox: gifts, visits and accepted marriages. Deliveries go through sync.mail (applied exactly once). */
  async poll(): Promise<void> {
    if (!this.sync.online || !this.social || document.hidden) return;
    await this.publish(false);
    let changed = false;
    try {
      const gifts = await this.social.claimGifts();
      for (const gift of gifts) {
        const ev = this.sync.mail({ id: mailId(), kind: 'gift', item: gift.item, from: gift.username });
        if (!ev) continue;
        const text = `${gift.username} (${gift.pet_name}) schenkt dir: ${ITEM[gift.item]?.name ?? gift.item} – „${STICKERS[gift.sticker] ?? ''}“`;
        log(this.g, Date.now(), text);
        toast(text);
        this.events(ev, true);
        changed = true;
      }
      const visits = await this.social.collectVisits();
      if (visits.length) {
        const ev = this.sync.mail({ id: mailId(), kind: 'visits', from: visits.map((v) => v.username) });
        if (ev) this.events(ev, true);
        for (const v of visits) log(this.g, new Date(v.visited_at).getTime(), `${v.username} hat mit ${v.pet_name} vorbeigeschaut.`);
        // live visitors were announced when they came in
        const now = Date.now();
        const news = visits.filter((v) => now - (this.liveVisitors.get(v.username) ?? -Infinity) > 30 * 60_000);
        if (news.length) toast(news.length === 1 ? `${news[0].username} war zu Besuch!` : `${news.length} Besuche!`);
        changed = true;
      }
    } catch {
      /* next time */
    }
    try {
      // a proposal of ours was accepted (or this device missed an own acceptance): applied once, to that very pet
      for (const m of await this.social.marriages()) {
        if (m.my_pet !== this.g.pet.id) continue;
        const ev = this.sync.mail({ id: `marriage:${m.id}`, kind: 'marry', pet: m.my_pet, partner: { username: m.username, petName: m.pet_name, form: m.form } });
        if (!ev) continue;
        toast(`${m.username} hat deinen Heiratsantrag angenommen!`);
        this.events(ev, true);
        changed = true;
      }
      // incoming proposals for the current pet
      const list = MARRY_STAGES.includes(this.g.pet.stage) && !this.g.daycare ? await this.social.marriageProposals(this.g.pet.id) : [];
      const fresh = list.filter((x) => !this.seenProposals.has(x.id));
      for (const x of fresh) this.seenProposals.add(x.id);
      if (fresh.length) {
        toast(fresh.length === 1 ? `${fresh[0].username} (${fresh[0].pet_name}) macht ${this.g.pet.name} einen Heiratsantrag!` : `${fresh.length} neue Heiratsanträge!`);
        this.notify(`Ein Heiratsantrag für ${this.g.pet.name}!`);
      }
      if (fresh.length || list.length !== this.proposals.length) {
        this.proposals = list;
        this.emit(true);
      }
    } catch {
      /* backend without the marriage migration, or offline */
    }
    try {
      this.setFriendRequests(await this.social.friendRequests(), true);
    } catch {
      /* backend without the friend request migration, or offline */
    }
    if (changed) {
      this.sync.changed(true);
      this.emit(true);
      void this.publish(true);
    }
  }

  // ---------- friend requests (UI: see panel) ----------

  /** Waiting answers on "Freunde": marriage proposals and friend requests (badge in the navigation). */
  get pending(): number {
    return this.proposals.length + this.friendRequests.length;
  }

  /** Keeps the incoming requests of `all` (open requests, both directions); `announce` tells about new ones once. */
  setFriendRequests(all: FriendRequest[], announce: boolean): void {
    const incoming = all.filter((r) => r.incoming);
    const fresh = incoming.filter((r) => !this.seenFriendRequests.has(`${r.user_id}|${r.created_at}`));
    for (const r of fresh) this.seenFriendRequests.add(`${r.user_id}|${r.created_at}`);
    if (announce && fresh.length) {
      toast(fresh.length === 1 ? `${fresh[0].username} möchte mit dir befreundet sein.` : `${fresh.length} neue Freundschaftsanfragen!`, 'freunde');
      this.notify(fresh.length === 1 ? `${fresh[0].username} möchte mit dir befreundet sein.` : `${fresh.length} neue Freundschaftsanfragen`);
    }
    // both directions: a sent request that was answered changes the "Freunde" view too
    const key = all.map((r) => `${r.incoming ? 'in' : 'out'}|${r.user_id}|${r.created_at}`).join();
    if (key !== this.requestsKey) {
      this.requestsKey = key;
      this.friendRequests = incoming;
      this.emit(false);
    }
  }

  /** A request just answered here: the badge drops at once (the next poll brings the server's list). */
  dropFriendRequest(userId: string): void {
    const left = this.friendRequests.filter((r) => r.user_id !== userId);
    if (left.length === this.friendRequests.length) return;
    this.friendRequests = left;
    this.emit(false);
  }

  // ---------- marriage (UI: friend card, see panel) ----------

  /** Null if the own pet could propose to `friend`'s pet now, else the German reason. */
  marriageCheck(friend: Profile): string | null {
    if (this.online.status !== 'active' || !this.social) return 'Heiraten geht nur mit einem bestätigten Konto.';
    if (friend.user_id === this.online.userId) return 'Das ist dein eigenes Haustier.';
    const own = ownMarriageBlock(this.g);
    if (own) return own;
    if (!this.g.settings.listed) return 'Dein Haustier ist in den Optionen verborgen. Mach es sichtbar, um heiraten zu können.';
    if (friend.stage === 'gone' || friend.stage === 'egg') return `${friend.username} hat gerade kein erwachsenes Haustier.`;
    if (!MARRY_STAGES.includes(friend.stage)) return `${friend.pet_name} ist noch nicht erwachsen.`;
    if (friend.daycare) return `${friend.pet_name} ist in der Tagesstätte.`;
    if (!friend.pet_id) return `${friend.username} muss Pixelpet erst einmal neu öffnen.`;
    const missing = marriageFriendshipMissing(this.g, friend.username);
    if (missing) {
      return `Ihr müsst erst Freunde werden: noch ${missing} ${missing === 1 ? 'Freundschaftspunkt' : 'Freundschaftspunkte'} – besucht euch oder schickt Geschenke.`;
    }
    return null;
  }

  /** Proposes to `friend`'s current pet. Throws (use errorMessage) if not possible. */
  async proposeMarriage(friend: Profile): Promise<void> {
    const why = this.marriageCheck(friend);
    if (why) throw new GameError(why);
    await this.publish(true); // the server checks the own profile: make sure it shows this pet
    await this.social!.proposeMarriage(friend.user_id, this.g.pet.id, friend.pet_id!);
    log(this.g, Date.now(), `${this.g.pet.name} hat ${friend.pet_name} (von ${friend.username}) einen Heiratsantrag gemacht.`);
    this.act([]);
  }

  /** Open proposals for the current pet. */
  async marriageProposals(): Promise<Proposal[]> {
    if (this.online.status !== 'active' || !this.social || !hatched(this.g.pet)) return [];
    return this.social.marriageProposals(this.g.pet.id);
  }

  /** Accepts: both pets move out, both players get an egg (here right away, the proposer on their next poll). */
  async acceptMarriage(id: number): Promise<void> {
    if (this.online.status !== 'active' || !this.social) throw new GameError('Heiraten geht nur mit einem bestätigten Konto.');
    const own = ownMarriageBlock(this.g);
    if (own) throw new GameError(own);
    await this.publish(true);
    const pet = this.g.pet.id;
    const partner = await this.social.acceptMarriage(id, pet);
    this.proposals = [];
    const ev = this.sync.mail({ id: `marriage:${id}`, kind: 'marry', pet, partner: { username: partner.username, petName: partner.pet_name, form: partner.form } });
    if (ev) this.act(ev);
    void this.publish(true);
    void this.sync.flush(true);
  }

  async declineMarriage(id: number): Promise<void> {
    if (!this.social) return;
    await this.social.declineMarriage(id);
    this.proposals = this.proposals.filter((x) => x.id !== id);
    this.emit(true);
  }
}

/** localStorage, or an in-memory stand-in where storage is blocked (private modes, sandboxed frames). */
function safeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  try {
    const k = '__pixelpet_probe';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    const mem = new Map<string, string>();
    return {
      getItem: (k) => mem.get(k) ?? null,
      setItem: (k, v) => void mem.set(k, String(v)),
      removeItem: (k) => void mem.delete(k),
    };
  }
}

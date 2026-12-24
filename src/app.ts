/** Glue: game loop, events → animation / sound / messages, saving, online polling. */
import * as A from './game/actions.ts';
import type { Gain } from './art/scene.ts';
import { ageText, goneText, marriageFriendshipMissing, ownMarriageBlock, whimText } from './game/info.ts';
import { noticeText } from './game/plan.ts';
import { ACHIEVEMENT, FORMS, ITEM, MARRY_STAGES } from './game/rules.ts';
import { advance, hatched, localDay, log, startNextGeneration } from './game/sim.ts';
import type { FormId, Game, GameEvent } from './game/types.ts';
import type { Result } from './minigames/games.ts';
import { getClient, safeConfigured, watchAccount, errorMessage, type OnlineState } from './online/account.ts';
import { browserPush, PUSH_KEY, serviceWorkers, type Push } from './online/push.ts';
import { profileKey, Social, STICKERS, type FriendRequest, type Profile, type Proposal } from './online/social.ts';
import { Sync } from './online/sync.ts';
import { badgePicture, Celebrations, farewellPicture, formPicture, weddingPicture } from './ui/celebrate.ts';
import { Device } from './ui/device.ts';
import { askName, choosePet } from './ui/dialogs.ts';
import { toast } from './ui/dom.ts';
import { STAT_NAME } from './ui/meters.ts';
import { moment } from './ui/motion.ts';
import { setSound, sfx } from './ui/sound.ts';

/** A refusal with a German message (errorMessage() in online/account.ts shows `message` for tamagotchi_* hints). */
export class GameError extends Error {
  readonly hint = 'tamagotchi_check';
}

/** Catch-ups longer than this (minutes) are summarised instead of animated one by one. */
const LIVE_STEPS = 5;

/** After hatching the scene on the LCD comes first, then the question for the name. */
const NAME_AFTER_MS = 3300;

/** The pet's values before an action, and what was done: for the numbers in the message line and on the LCD. */
interface Before {
  what: 'feed' | 'clean' | 'medicine' | 'scold' | 'praise' | 'toy' | 'game';
  item?: string;
  poop: number;
  stats: Record<Gain['what'], number>;
}

const mailId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

export class App {
  readonly sync: Sync;
  readonly device: Device;
  /** Notifications of this device (the player's choice, and Web Push for the time the page is closed). */
  readonly push: Push;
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
  /** Cards for the big moments (placed by the page). */
  readonly fete: Celebrations;
  /** Freshly hatched: the pet gets its name before its card is shown. */
  private naming = false;
  /** Forms found so far, to tell a new one from an old friend. */
  private known = new Set<FormId>();

  constructor() {
    const storage = safeStorage();
    this.sync = new Sync({
      storage,
      db: () => getClient(),
      now: () => Date.now(),
      choose: (browser, account) => choosePet(browser, account),
      replaced: (g, why, ev) => {
        this.device.reset();
        setSound(g.settings.sound);
        if (why) toast(why);
        // only worth a message if something important happened since that save
        if (ev?.some((e) => e.kind === 'gone' || e.kind === 'evolve' || e.kind === 'hatch' || e.kind === 'sick' || e.kind === 'mistake')) this.summarise(ev);
        this.known = new Set(g.lexicon);
        this.emit(true);
        this.onPush?.(); // (the older switch comes with the save, see PushDeps.formerly)
        void this.maybeName();
      },
      notify: (m) => toast(m),
    });
    setSound(this.g.settings.sound);
    this.push = browserPush({
      storage,
      invoke: async (body) => {
        const { data, error } = await getClient().functions.invoke('tamagotchi-push', { body });
        if (error) throw error;
        return data;
      },
      formerly: () => this.g.settings.notify,
      sessionStored: () => this.online.status === 'signedOut' && storage.getItem('yezun-games-auth') !== null,
      changed: () => this.onPush?.(),
      // the save in the account may be from before: a new one brings the plan
      registered: () => void this.sync.settled().then(() => this.sync.changed(true)),
    });

    this.device = new Device({
      game: () => this.g,
      feed: (f) => this.care('feed', () => A.feed(this.g, f), f),
      clean: () => this.care('clean', () => A.clean(this.g)),
      medicine: () => this.care('medicine', () => A.medicine(this.g)),
      light: () => {
        const ev = A.toggleLight(this.g);
        const p = this.g.pet;
        this.act(ev);
        if (ev.some((e) => e.kind === 'refuse')) return;
        sfx.lamp();
        moment(p.lightsOn ? 'lights-on' : 'lights-off');
        this.device.say(p.lightsOn ? 'Licht an.' : p.asleep ? `Licht aus. Schlaf gut, ${p.name}!` : 'Licht aus.');
      },
      scold: () => this.care('scold', () => A.scold(this.g)),
      praise: () => this.care('praise', () => A.praise(this.g)),
      toy: (id) => this.care('toy', () => A.useToy(this.g, id, Date.now()), id),
      startGame: () => {
        const ev = A.canPlay(this.g);
        if (ev.length) {
          this.act(ev);
          return false;
        }
        return true;
      },
      gameOver: (r: Result) => this.care('game', () => A.playResult(this.g, r.won, r.coins), r.won ? 'won' : undefined),
    });
    this.known = new Set(this.g.lexicon);
    this.fete = new Celebrations(() => this.naming || this.asking || this.device.busy);
  }

  get g(): Game {
    return this.sync.game;
  }

  /** The state of the notifications changed (set by the panel). */
  onPush: (() => void) | null = null;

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
    setInterval(() => {
      void this.poll();
      if (!document.hidden) this.push.check();
    }, 120_000);
    // back online: upload right away instead of waiting for the retry delay
    window.addEventListener('online', () => {
      void this.sync.flush(true);
      this.push.check(true);
    });
    window.addEventListener('storage', (e) => e.key === PUSH_KEY && this.onPush?.());
    // the browser gave the device a new address: only the page has the session to pass it on
    serviceWorkers()?.addEventListener('message', (e) => e.data === 'pixelpet-push' && this.push.check(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.sync.saveLocal();
        void this.sync.flush(true, true);
      } else {
        this.tick();
        void this.sync.pull();
        void this.poll();
        this.push.check();
        this.onPush?.(); // (allowed or blocked in the browser's settings meanwhile)
      }
    });
    window.addEventListener('pagehide', () => {
      this.sync.saveLocal();
      void this.sync.flush(true, true);
    });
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
      this.push.account(s.status === 'active' ? s.userId! : null);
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

  /** Something the player does for the pet on the device: the answer shows what it changed. */
  private care(what: Before['what'], run: () => GameEvent[], item?: string): void {
    const p = this.g.pet;
    const before: Before = { what, item, poop: p.poop, stats: { hunger: p.hunger, happy: p.happy, health: p.health, discipline: p.discipline } };
    this.act(run(), before);
  }

  /** A player action: animate, save soon. */
  act(ev: GameEvent[], before?: Before): void {
    this.events(ev, true, before);
    this.sync.changed(true);
    this.emit(true);
    if (this.sync.online) void this.publish(false);
  }

  private events(ev: GameEvent[], live: boolean, before?: Before): void {
    const g = this.g;
    const p = g.pet;
    const device = this.device;
    const did = before?.what;
    const changes = before ? gainsOf(before.stats, p) : [];
    const gain = changes.length ? changes.reduce((a, b) => (Math.abs(b.to - b.from) > Math.abs(a.to - a.from) ? b : a)) : undefined;
    const numbers = changes.map((c) => ` ${STAT_NAME[c.what]} ${signed(c.to - c.from)}`).join(',');
    let coins = 0;
    const coinWhy: string[] = [];
    // (a whim or bedtime is a call, too: it rings once)
    let rang = false;
    const ring = () => {
      if (rang) return;
      rang = true;
      moment('call');
      sfx.call();
      device.call();
    };
    for (const e of ev) {
      switch (e.kind) {
        case 'hatch':
          device.animate('hatch');
          device.push(9);
          sfx.hatch();
          moment('hatch');
          device.say(`Ein neues Haustier ist geschlüpft!`);
          this.formCard(null, p.form, false);
          this.naming = true;
          setTimeout(() => void this.maybeName().finally(() => (this.naming = false)), NAME_AFTER_MS);
          break;
        case 'evolve': {
          const senior = e.from === e.to;
          device.animate('evolve', undefined, { from: e.from });
          device.push(-9);
          sfx.hatch();
          moment('evolve');
          device.say(senior ? `${p.name} ist jetzt ein Senior.` : `${p.name} hat sich zu ${FORMS[e.to].name} entwickelt!${this.known.has(e.to) ? '' : ' Neu im Lexikon.'}`);
          this.formCard(e.from, e.to, senior);
          break;
        }
        case 'sleep':
          if (device.playing) device.reset();
          moment('sleep');
          if (p.lightsOn) {
            device.say(`${p.name} ist müde und schläft. Mach das Licht aus!`);
            ring();
          } else device.say(`${p.name} schläft. Gute Nacht!`);
          break;
        case 'wake':
          moment('wake');
          device.animate('wake');
          device.say(`Guten Morgen, ${p.name}!`);
          break;
        case 'sick':
          moment('sick');
          device.say(`${p.name} ist krank – Medizin geben.`);
          sfx.bad();
          device.call();
          break;
        case 'poop':
          if (live) device.say(`${p.name} hat ein Häufchen gemacht.`);
          break;
        case 'call':
          ring();
          break;
        case 'whim':
          ring();
          device.say(whimText(p.name));
          break;
        case 'info':
          if (did === 'medicine') {
            device.animate('dose');
            sfx.stick();
          }
          // praise that comes too soon: the pet likes it, but nothing changes
          if (did === 'praise' && !gain) device.animate('praise');
          device.say(did === 'scold' ? `${p.name} hat verstanden!${numbers}` : e.text + numbers);
          break;
        case 'gone':
          device.reset();
          sfx.sad();
          moment('gone');
          device.say(`${p.name} ist zu den Sternen gereist.`);
          this.farewellCard();
          break;
        case 'marry': {
          device.reset();
          const old = g.history[0];
          const look = old ? { form: old.form, hat: g.hat, bg: g.bg, senior: false } : undefined;
          const partner = { form: e.partner.form, hat: null, bg: null, senior: false };
          device.animate('marry', undefined, { look, partner });
          sfx.hatch();
          moment('marry');
          device.say(`Hochzeit! Dein Haustier und ${e.partner.petName} (von ${e.partner.username}) ziehen zusammen aus.`);
          if (look)
            this.fete.add(() => ({
              kind: 'wedding',
              title: 'Hochzeit!',
              text: `${old.name} und ${e.partner.petName} ziehen zusammen aus.`,
              note: 'Ihr Ei bleibt bei dir.',
              picture: weddingPicture(look, partner),
            }));
          break;
        }
        case 'egg':
          if (e.parents) {
            device.say(`Das Ei von ${e.parents[0]} und ${e.parents[1]} ist da! Es schlüpft in zwei Minuten.`);
            toast(`Ein Ei von ${e.parents[0]} und ${e.parents[1]}!`);
          } else device.say('Ein neues Ei! Es schlüpft in zwei Minuten.');
          break;
        case 'eat':
          device.animate('eat', e.item, { gain });
          sfx.eat();
          moment('eat');
          device.say(
            ev.some((x) => x.kind === 'heal')
              ? `Die Suppe hilft: ${p.name} ist wieder gesund!${numbers}`
              : `${e.item === 'meal' ? 'Mampf!' : e.item === 'snack' ? 'Lecker!' : `${ITEM[e.item]?.name ?? 'Lecker'}!`}${numbers}`,
          );
          break;
        case 'refuse':
          moment('refuse');
          // scolding for nothing: the sad scene is on already; praise for a whim is liked, but teaches the wrong thing
          if (!ev.some((x) => x.kind === 'sad')) {
            if (did === 'praise' && gain) device.animate('praise', undefined, { gain: changes.find((c) => c.what === 'discipline') ?? gain });
            else device.animate('refuse', did === 'feed' ? before?.item : undefined);
            device.push(5);
            sfx.bad();
          }
          device.say(e.why + numbers);
          break;
        case 'happy':
          if (did === 'toy') device.animate('toy', before?.item, { gain });
          else if (did === 'scold') device.animate('scold', undefined, { gain, learned: true });
          else device.animate(did === 'praise' ? 'praise' : 'happy', undefined, { gain });
          sfx.happy();
          moment('happy');
          if (did === 'game') device.say(`Gewonnen!${numbers}`);
          break;
        case 'sad':
          device.animate(did === 'scold' ? 'scold' : 'sad', undefined, { gain });
          sfx.sad();
          moment('sad');
          if (did === 'game') device.say(`Spiel vorbei!${numbers}`);
          break;
        case 'clean': {
          const n = before?.poop ?? 1;
          device.animate('clean', undefined, { poop: n });
          sfx.happy();
          moment('clean');
          device.say(n > 1 ? `Blitzblank! ${n} Häufchen sind weg.` : 'Blitzblank! Das Häufchen ist weg.');
          break;
        }
        case 'heal':
          device.animate('heal');
          sfx.happy();
          moment('heal');
          device.say(`${p.name} ist wieder gesund!`);
          break;
        case 'achievement': {
          const a = ACHIEVEMENT[e.id];
          moment('achievement', { id: e.id });
          toast(`Erfolg: ${a.name}`);
          // (a newborn is fed first: on phones the card hangs in front of the icon for it)
          this.fete.add(
            () => ({ kind: 'badge', title: a.name, text: a.desc, coins: a.reward, picture: badgePicture(a.id) }),
            () => device.guiding,
          );
          break;
        }
        case 'coins':
          coins += e.amount;
          coinWhy.push(e.why);
          break;
        case 'mistake':
          break;
      }
    }
    const notice = noticeText(ev, p);
    if (notice) this.notify(notice);
    this.known = new Set(g.lexicon);
    if (coins) {
      const pay = () => {
        sfx.coin();
        moment('coins', { amount: coins });
      };
      if (device.told(pay)) pay();
      toast(`+${coins} Münzen (${[...new Set(coinWhy)].join(', ')})`);
    }
  }

  // ---------- cards for the big moments ----------

  /** Hatched, grown up or grown old. `away`: it happened while nobody was looking. */
  private formCard(from: FormId | null, to: FormId, senior: boolean, away = false): void {
    const isNew = !away && !this.known.has(to);
    const id = this.g.pet.id;
    this.fete.add(() => {
      const p = this.g.pet;
      if (p.id !== id) return null;
      const form = FORMS[to].name;
      return {
        kind: 'form',
        title: senior ? `${p.name} ist jetzt Senior` : from ? `${p.name} ist jetzt ${form}` : `Willkommen, ${p.name}!`,
        text: away ? 'Das ist passiert, während du weg warst.' : senior ? 'Weise, gemütlich und immer noch hungrig.' : from ? `Aus ${FORMS[from].name} ist ${form} geworden.` : `${form} ist aus dem Ei geschlüpft.`,
        note: isNew ? 'Neuer Sticker im Lexikon' : undefined,
        picture: formPicture(from, to, senior),
      };
    });
  }

  private farewellCard(): void {
    const p = this.g.pet;
    const look = { form: p.form, hat: this.g.hat, bg: null, senior: false };
    this.fete.add(() => ({ kind: 'farewell', title: `Mach’s gut, ${p.name}.`, text: goneText(p), note: `${FORMS[p.form].name}, ${ageText(p)}, Generation\u00a0${p.generation}`, picture: farewellPicture(look) }));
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
    // the last thing it became, or its farewell, still gets its card
    const grown = ev.filter((e) => e.kind === 'evolve').at(-1);
    if (p.stage === 'gone') {
      if (ev.some((e) => e.kind === 'gone')) this.farewellCard();
    } else if (grown) this.formCard(grown.from, grown.to, grown.from === grown.to, true);
    this.events(ev.filter((e) => e.kind === 'achievement' || e.kind === 'coins'), false);
  }

  /** Friends who were here live a moment ago (their visit was announced already; the mailbox's "war zu Besuch" is not). */
  private liveVisitors = new Map<string, number>();

  /** A friend's pet came over live (visit.ts): its visit in the mailbox is not announced again. */
  noteLiveVisitor(username: string): void {
    this.liveVisitors.set(username, Date.now());
  }

  /** A system notification while the page is hidden (if this device wants them, see the options). */
  notify(text: string): void {
    if (document.hidden) this.showNotification(text);
  }

  /** (the same look and tag as in public/sw.js: a pushed notice and the page's own replace each other) */
  showNotification(text: string): void {
    if (!this.push.on) return;
    const base = import.meta.env.BASE_URL;
    const opts: NotificationOptions = { body: text, tag: 'pixelpet', lang: 'de', icon: `${base}icon-192.png`, badge: `${base}badge-96.png` };
    const page = () => {
      try {
        new Notification('Pixelpet', opts);
      } catch {
        /* not allowed outside a service worker here */
      }
    };
    // Android (Chrome, Brave …) only shows notifications of a service worker: `new Notification` throws there
    const sw = serviceWorkers();
    if (!sw) return page();
    sw.getRegistration()
      .then(async (reg) => {
        if (!reg?.active) return page();
        // the one it replaces said something else: with a sound again
        const old = await reg.getNotifications({ tag: opts.tag });
        const again: NotificationOptions & { renotify?: boolean } = { ...opts, renotify: !old.some((n) => n.body === text) };
        await reg.showNotification('Pixelpet', again);
      })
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

const signed = (n: number): string => (n < 0 ? `−${-n}` : `+${n}`);

/** What an action changed (whole numbers, as shown everywhere). */
function gainsOf(was: Before['stats'], now: Before['stats']): Gain[] {
  return (['hunger', 'happy', 'health', 'discipline'] as const).map((what) => ({ what, from: Math.round(was[what]), to: Math.round(now[what]) })).filter((c) => c.from !== c.to);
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

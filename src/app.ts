/** Glue: game loop, events → animation / sound / messages, saving, online polling. */
import * as A from './game/actions.ts';
import { ACHIEVEMENT, FORMS, ITEM } from './game/rules.ts';
import { advance, hatched, log, startNextGeneration } from './game/sim.ts';
import type { Game, GameEvent } from './game/types.ts';
import type { Result } from './minigames/games.ts';
import { getClient, safeConfigured, watchAccount, errorMessage, type OnlineState } from './online/account.ts';
import { profileKey, Social, STICKERS } from './online/social.ts';
import { Sync } from './online/sync.ts';
import { Device } from './ui/device.ts';
import { askName, choosePet } from './ui/dialogs.ts';
import { toast } from './ui/dom.ts';
import { setSound, sfx } from './ui/sound.ts';

export class App {
  readonly sync: Sync;
  readonly device: Device;
  online: OnlineState = { status: safeConfigured() ? 'signedOut' : 'unconfigured' };
  social: Social | null = null;
  private listeners = new Set<(full: boolean) => void>();
  private lastProfile = '';
  private lastProfileAt = 0;
  profileError: string | null = null;
  private asking = false;
  private titleBase = document.title;

  constructor() {
    this.sync = new Sync({
      storage: localStorage,
      db: () => getClient(),
      now: () => Date.now(),
      choose: (browser, account) => choosePet(browser, account),
      replaced: (g, why) => {
        this.device.reset();
        setSound(g.settings.sound);
        if (why) toast(why);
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
        this.act(A.toggleLight(this.g));
        if (hatched(this.g.pet)) this.device.say(this.g.pet.lightsOn ? 'Licht an.' : 'Licht aus.');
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
    // offline time since the last visit
    const ev = advance(this.g, Date.now());
    this.summarise(ev);
    this.events(A.dailyBonus(this.g, Date.now()), true);
    this.sync.changed(true);
    this.device.start();
    setInterval(() => this.tick(), 1000);
    setInterval(() => void this.poll(), 120_000);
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

  private tick(): void {
    const before = this.g.lastTick;
    const ev = advance(this.g, Date.now());
    if (this.g.lastTick !== before) {
      this.events(ev, true);
      this.sync.changed(false);
      this.emit(ev.length > 0);
    }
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
          this.device.say(`${p.name} ist müde und schläft. Mach das Licht aus!`);
          sfx.call();
          this.notify(`${p.name} schläft – Licht aus!`);
          break;
        case 'wake':
          this.device.say(`Guten Morgen, ${p.name}!`);
          break;
        case 'sick':
          this.device.say(`${p.name} ist krank! Gib Medizin.`);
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
          break;
        case 'whim':
          sfx.call();
          this.device.say(`${p.name} ruft – aber eigentlich fehlt nichts. Eine Laune?`);
          break;
        case 'gone':
          this.device.reset();
          sfx.sad();
          this.device.say(`${p.name} ist zu den Sternen gereist.`);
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
    if (parts.length) this.device.say(`Während du weg warst (${p.name}): ${parts.join(', ')}.`);
    this.events(ev.filter((e) => e.kind === 'achievement' || e.kind === 'coins'), false);
  }

  private notify(text: string): void {
    if (!document.hidden || !this.g.settings.notify || typeof Notification === 'undefined') return;
    if (Notification.permission !== 'granted') return;
    try {
      new Notification('Pixelpet', { body: text, tag: 'pixelpet', icon: `${import.meta.env.BASE_URL}icon.svg` });
    } catch {
      /* some browsers only allow notifications from a service worker */
    }
  }

  private async maybeName(): Promise<void> {
    const p = this.g.pet;
    if (this.asking || !hatched(p) || p.named) return;
    this.asking = true;
    try {
      const name = await askName(p.name);
      const g = this.g;
      if (g.pet.id !== p.id) return;
      if (name) A.rename(g, name);
      g.pet.named = true;
      this.sync.changed(true);
      this.emit(true);
    } finally {
      this.asking = false;
    }
  }

  newEgg(): void {
    const ev: GameEvent[] = [];
    startNextGeneration(this.g, ev);
    this.act(ev);
    this.device.say('Ein neues Ei! Es schlüpft in zwei Minuten.');
  }

  // ---------- online ----------

  async publish(force: boolean): Promise<void> {
    if (!this.sync.online || !this.social) return;
    const g = this.g;
    const key = profileKey(g);
    const due = Date.now() - this.lastProfileAt > 10 * 60_000;
    if (!force && key === this.lastProfile && !due) return;
    if (!force && this.profileError && key === this.lastProfile) return;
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

  /** Mailbox: gifts and visits. */
  async poll(): Promise<void> {
    if (!this.sync.online || !this.social || document.hidden) return;
    await this.publish(false);
    try {
      const gifts = await this.social.claimGifts();
      for (const gift of gifts) {
        A.receiveGift(this.g, gift.item);
        const text = `${gift.username} (${gift.pet_name}) schenkt dir: ${ITEM[gift.item]?.name ?? gift.item} – „${STICKERS[gift.sticker] ?? ''}“`;
        log(this.g, Date.now(), text);
        toast(text);
      }
      const visits = await this.social.collectVisits();
      if (visits.length) {
        this.events(A.visitedBy(this.g, visits.length), true);
        for (const v of visits) log(this.g, new Date(v.visited_at).getTime(), `${v.username} hat mit ${v.pet_name} vorbeigeschaut.`);
        toast(visits.length === 1 ? `${visits[0].username} war zu Besuch!` : `${visits.length} Besuche!`);
      }
      if (gifts.length || visits.length) {
        this.sync.changed(true);
        this.emit(true);
      }
    } catch {
      /* next time */
    }
  }
}

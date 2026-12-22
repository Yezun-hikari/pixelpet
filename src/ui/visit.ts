/**
 * Visits: really going over to a friend, and having friends over. Only friends who are at home can be visited: online,
 * with their pet in its own room (see online/home.ts; "Besuchen" asks the friend's room first). The own pet walks out
 * of its room, over to the friend's room, both pets greet each other; a visit menu on the LCD (A/B/C) offers SPIELEN,
 * GESCHENK, HALLO and NACH HAUSE. The visitor appears on the friend's device too (Realtime, see online/live.ts):
 * greetings, gifts and duels play on both devices. When the friend is not at home any more, the own pet walks home.
 *
 * - Visits        the controller: online status of the friends, the own room's channel (guests coming over), the
 *                 channel of the room the own pet is visiting, the heartbeat; cleans everything up on account
 *                 switches, sign-out and leaving the page.
 * - GuestScene    the own device while the own pet is on its way or in a friend's room.
 * - HostScene     the own device while a friend's pet is in the own room.
 */
import type { App } from '../app.ts';
import { textWidth, W, type Lcd } from '../art/lcd.ts';
import { drawWish, newSceneState, type Look, type PetMood, type SceneState } from '../art/scene.ts';
import type { FrameName } from '../art/sprites.ts';
import { drawMenu, lcdText, menuRowAt, type MenuEntry } from '../art/screens.ts';
import {
  addHearts,
  clamp01,
  COUNT_MS,
  drawAsk,
  drawBigHeart,
  drawCount,
  drawGift,
  drawGiftLying,
  drawParticles,
  drawPose,
  drawRoomBg,
  drawTrip,
  drawYes,
  ease,
  hop,
  idleFrame,
  LEFT_X,
  OFF_L,
  OFF_R,
  RIGHT_X,
  sleepFrame,
  walk,
  type Particle,
  type Pose,
} from '../art/stage.ts';
import * as A from '../game/actions.ts';
import { DUEL_COINS, DUEL_REWARDS_PER_DAY, GIFT_ITEMS, ITEM } from '../game/rules.ts';
import { hatched, hearts } from '../game/sim.ts';
import type { GameEvent } from '../game/types.ts';
import { createDuel, drawDuelEnd, DUEL_GAMES, gameLcd, gameName, HuepfenDuel, type Duel, type GameId, type Move, type Outcome } from '../minigames/duel.ts';
import { errorMessage } from '../online/account.ts';
import type { LiveChannel, LiveTransport } from '../online/live.ts';
import { beforeVisit, hostAt, hostGone } from '../online/home.ts';
import { HEARTBEAT_MS, isOnline, lastSeenText } from '../online/presence.ts';
import { DUEL_VERSION, duelFits, msg, parseMsg, peersOf, PROTOCOL, visitTopic, type Body, type Msg, type Peer, type PeerMeta } from '../online/protocol.ts';
import type { DuelTally, Profile } from '../online/social.ts';
import type { DeviceOverlay, IconId, Key } from './device.ts';
import { button, h, modal, toast } from './dom.ts';
import type { IconName } from './icons.ts';
import type { LineState } from './msgline.ts';
import { showMs } from './msgqueue.ts';
import { sfx } from './sound.ts';
import { petSticker } from './stickers.ts';

const OUT_MS = 1500;
const TRIP_MS = 1800;
const IN_MS = 1500;
const GREET_MS = 2200;
const HALLO_MS = 2000;
/** The host's pet makes room for the visitor. */
const ASIDE_MS = 1000;
const GIFT_MS = 5000;
/** The gift has fallen in (900 ms) and is eaten in four bites of 650 ms. */
const GIFT_EATEN = 900 + 4 * 650;
/** An invitation nobody answers runs out. */
export const EXPIRE_MS = 30_000;
const YES_MS = 1400;
const COUNT_ALL = COUNT_MS * 4;
/** The last picture of a duel stays this long before the end screen. */
const LAST_MS = 900;
/** The note on the daily limit comes this long after the result (a message of its own). */
const NOTE_MS = 2600;
/** During a duel both devices say "still here" this often … */
const PING_MS = 2000;
/** … and a duel is over when the other one has said nothing for this long. */
export const GONE_MS = 10_000;
/** A guest who comes back within this time (a reload, a short hiccup) is not announced again. */
const BACK_MS = 60_000;
/** A hidden page keeps its room open this long (a duel invitation can still reach it as a notification). */
const HIDDEN_KEEP_MS = 5 * 60_000;
/** After a failed join the room is tried again after this long. */
const RETRY_MS = 60_000;
/** The own room's presence while the own pet is not at home (see Visits.track). */
const AWAY = 'away';
/** Asking a friend's room whether the friend is at home gives up after this long. */
export const PROBE_MS = 6000;
/** A friend found away ("unterwegs") is shown so on the card this long. */
const AWAY_SHOWN_MS = 120_000;
/** The host has not been in its room this long (not a short hiccup): the guest goes home. */
export const HOST_GONE_MS = 8000;

/** The game's help in the message line while it runs. */
const PLAY_HELP: Record<GameId, (peer: string) => string> = {
  richtung: () => 'Wohin läuft es? A: links · B: rechts',
  hochtief: () => 'Höher oder tiefer? A: tiefer · B: höher',
  sterne: (peer) => `Fang mehr Sterne als ${peer}! A/B halten zum Laufen`,
  huepfen: () => 'Halte länger durch! A: springen · B halten: ducken',
};

/** The other player's page is older than this game's rules. */
const olderText = (peer: string, game: GameId): string =>
  `${peer} hat eine ältere Version und muss für „${gameName(game)}“ neu laden.`;
/** The other player's page is newer: this one is out of date. */
const newerText = (game: GameId): string => `Deine Version ist älter – lade die Seite neu, dann geht „${gameName(game)}“.`;

/** German accusative with the indefinite article: "einen Apfel", "ein Eis", "eine Suppe". */
const ACC: Record<string, string> = { apfel: 'einen Apfel', eis: 'ein Eis', suppe: 'eine Suppe', kuchen: 'einen Kuchen', sushi: 'ein Sushi' };
export const accusative = (item: string): string => ACC[item] ?? ITEM[item]?.name ?? item;
/** Nominative with the definite article: "Der Apfel", "Das Eis", "Die Suppe". */
const NOM: Record<string, string> = { apfel: 'Der Apfel', eis: 'Das Eis', suppe: 'Die Suppe', kuchen: 'Der Kuchen', sushi: 'Das Sushi' };
export const nominative = (item: string): string => NOM[item] ?? ITEM[item]?.name ?? item;

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
const newSeed = (): number => Math.floor(Math.random() * 0x100000000);

const sickFrame = (now: number): FrameName => (Math.floor(now / 700) % 2 ? 'sick0' : 'sick1');
const sadFrame = (now: number): FrameName => (Math.floor(now / 1200) % 2 ? 'sad' : 'idle0');

/** How another player's pet is doing, from its profile (asleep in the dark, sick, sad); nothing for eggs and gone pets. */
export function moodOf(f: Profile): PetMood {
  if (f.stage === 'gone' || f.stage === 'egg' || f.daycare) return {};
  return { asleep: f.asleep, sick: f.sick && !f.asleep, sad: f.mood <= 0 && !f.asleep && !f.sick };
}

export const lookOf = (f: Profile): Look => ({ form: f.form, hat: f.hat, bg: f.bg, senior: f.stage === 'senior' });

/** "1 Sieg · 0 Niederlagen" (profile). */
export function tallyText(t: DuelTally | null): string {
  if (!t || t.wins + t.losses + t.draws === 0) return 'noch keine';
  const parts = [`${t.wins} ${t.wins === 1 ? 'Sieg' : 'Siege'}`, `${t.losses} ${t.losses === 1 ? 'Niederlage' : 'Niederlagen'}`];
  if (t.draws) parts.push(`${t.draws} unentschieden`);
  return parts.join(' · ');
}

/** The friend whose room the own pet visits. */
interface Target {
  id: string;
  username: string;
  petName: string;
  look: Look;
  mood: PetMood;
}

const targetOf = (f: Profile): Target => ({ id: f.user_id, username: f.username, petName: f.pet_name, look: lookOf(f), mood: moodOf(f) });

interface MenuItem extends MenuEntry {
  run: () => void;
}

type Phase =
  | { k: 'out'; t0: number; from: Target | null; x0: number }
  | { k: 'trip'; t0: number; to: Target | null }
  | { k: 'in'; t0: number }
  | { k: 'homeIn'; t0: number; x1: number }
  | { k: 'greet'; t0: number }
  | { k: 'idle'; t0: number }
  | { k: 'menu'; items: MenuItem[]; index: number; parent: number | null; text?: string }
  | { k: 'hallo'; t0: number }
  | { k: 'gift'; t0: number; item: string; thanked?: boolean }
  | { k: 'leave'; t0: number }
  | { k: 'ask'; t0: number; game: GameId; again: boolean; duel: string; seed: number; prev?: string }
  | { k: 'yes'; t0: number; game: GameId; duel: string; seed: number }
  | { k: 'count'; t0: number; game: GameId; duel: string; seed: number }
  | { k: 'play'; duel: Duel; id: string }
  | { k: 'end'; duel: Duel; id: string; t0: number; text: string };

/** Phases in which the own pet is on its way (no menu, no new visit). */
const TRAVEL = new Set(['out', 'trip', 'in', 'homeIn']);
/** Phases of a duel: invitation, yes, countdown, playing, end screen. */
const DUEL = new Set(['ask', 'yes', 'count', 'play', 'end']);
/** The duel has started (both said yes): leaving now cancels it. */
const RUNNING = new Set(['yes', 'count', 'play']);

/** The other player of a scene. */
interface PeerInfo {
  id: string;
  name: string;
  look: Look;
  /** its duel version (from its presence; older devices: 1) */
  dv: number;
}

/** Shared parts of both scenes: the phase clock, particles, menus, and the duel with the other player. */
abstract class Scene implements DeviceOverlay {
  protected phase: Phase = { k: 'idle', t0: 0 };
  protected fx: Particle[] = [];
  protected last = 0;
  protected readonly st: [SceneState, SceneState] = [newSceneState(), newSceneState()];
  /** The number of the countdown shown last (a click for each new one). */
  private countIdx = -1;
  /** The note on the daily limit, due a little after the result (only while the end screen is up). */
  private note: { at: number; text: string } | null = null;
  /** What just happened with the duel: shown at once in the scene's own line, never waiting behind older news. */
  protected told: { until: number; text: string; icon: IconName } | null = null;
  /** The other player's open invitation (its dialog is shown). */
  private asked: { duel: string; t0: number; close: (v: boolean | null) => void } | null = null;
  /** The other player wants a Revanche (on the end screen). */
  private againIn: { duel: string; game: GameId; seed: number } | null = null;
  private lastHeard = 0;
  private lastPing = 0;
  /** Moves of the other player that came before the own countdown was over. */
  private early: { duel: string; moves: Move[] } | null = null;

  constructor(protected readonly ctl: Visits) {}

  protected get app(): App {
    return this.ctl.app;
  }

  protected set(p: Phase): void {
    // chatter from before the duel is out of date after it
    if (DUEL.has(p.k) && !DUEL.has(this.phase.k)) this.app.device.line.dropSays();
    this.phase = p;
    this.countIdx = -1;
    this.told = null;
  }

  /** Says what happened with the duel (after `set`: a new phase starts without the old word). */
  private tell(text: string, icon: IconName = 'play'): void {
    this.told = { until: Date.now() + showMs(text, 'event'), text, icon };
    this.tellSection(text, icon);
  }

  /** On a phone in a section the scene's line is not to be seen (dropped as soon as the device is). */
  private tellSection(text: string, icon: IconName): void {
    if (this.app.device.el.offsetWidth === 0) this.app.device.line.post(text, 'say', icon);
  }

  /** What was told last, while it is news. */
  protected toldLine(): LineState | null {
    if (this.told && !document.hidden && Date.now() >= this.told.until) this.told = null;
    return this.told && { text: this.told.text, icon: this.told.icon };
  }

  /** The page is seen again: what was told meanwhile is still news. */
  back(): void {
    if (this.told) this.told.until = Date.now() + showMs(this.told.text, 'event');
  }

  /** The line belongs to the duel: other news wait until it is over. */
  get holds(): boolean {
    return DUEL.has(this.phase.k) || this.toldLine() !== null;
  }

  /** The other player (null: nobody to play with). */
  protected abstract get peer(): PeerInfo | null;
  /** The other player is in the room right now (online). */
  protected abstract get peerHere(): boolean;
  /** A message to the other player. */
  protected abstract send(b: Body): void;
  /** The pet on this device. */
  protected abstract get myLook(): Look;
  /** The invitation dialog's text. */
  protected abstract inviteText(game: GameId): string;

  /** In a duel (invitation to end screen) or answering an invitation. */
  get dueling(): boolean {
    return DUEL.has(this.phase.k) || this.asked !== null;
  }

  /** The countdown 3-2-1-LOS: a click per number, then the duel starts (the same seed on both devices). */
  private countdown(p: Extract<Phase, { k: 'count' }>, now: number): void {
    const at = now - p.t0;
    if (at < 0) return;
    const i = Math.floor(at / COUNT_MS);
    if (i !== this.countIdx && i <= 3) {
      this.countIdx = i;
      if (i < 3) sfx.click();
      else sfx.happy();
    }
    if (at < COUNT_ALL) return;
    const peer = this.peer;
    if (!peer) return this.set({ k: 'idle', t0: now });
    const duel = createDuel(p.game, { seed: p.seed, start: now, me: this.myLook, opp: peer.look, oppName: peer.name });
    if (this.early?.duel === p.duel) for (const m of this.early.moves) duel.remote(m);
    this.early = null;
    this.set({ k: 'play', duel, id: p.duel });
  }

  // ---------- starting a duel ----------

  /** SPIELEN: which game? (`parent` = the entry to return to with C) */
  protected pickGame(parent: number): void {
    const items: MenuItem[] = DUEL_GAMES.map((id) => ({ label: gameLcd(id), run: () => this.invite(id) }));
    this.set({ k: 'menu', items, index: 0, parent, text: 'Welches Spiel? A: weiter · B: OK' });
  }

  private invite(game: GameId): void {
    const peer = this.peer;
    if (!peer || !this.peerHere) {
      sfx.bad();
      this.set({ k: 'idle', t0: Date.now() });
      return this.tell(`${peer?.name ?? 'Dein Gegenüber'} ist gerade nicht da – Spiele gehen nur, wenn ihr beide da seid.`);
    }
    if (!duelFits(game, peer.dv)) {
      sfx.bad();
      this.set({ k: 'idle', t0: Date.now() });
      return this.tell(olderText(peer.name, game));
    }
    const duel = newId();
    const seed = newSeed();
    this.fx = [];
    this.set({ k: 'ask', t0: Date.now(), game, again: false, duel, seed });
    this.send({ k: 'invite', duel, game, seed, dv: DUEL_VERSION });
  }

  /** A on the end screen: a Revanche (accepting the other one's, or asking for one). */
  private revanche(p: Extract<Phase, { k: 'end' }>): void {
    const now = Date.now();
    const a = this.againIn;
    this.againIn = null;
    if (a) {
      this.send({ k: 'answer', duel: a.duel, yes: true });
      this.startCount(a.game, a.duel, a.seed, now + YES_MS);
      this.tell('Revanche! Gleich geht’s los.');
      return;
    }
    if (!this.peerHere) {
      this.set({ k: 'idle', t0: now });
      return this.tell(`${this.peer?.name ?? ''} ist gerade nicht da.`);
    }
    const duel = newId();
    const seed = newSeed();
    this.fx = [];
    this.set({ k: 'ask', t0: now, game: p.duel.game, again: true, duel, seed, prev: p.id });
    this.send({ k: 'again', duel, game: p.duel.game, seed, prev: p.id, dv: DUEL_VERSION });
  }

  private startCount(game: GameId, duel: string, seed: number, t0: number): void {
    this.fx = [];
    this.lastHeard = Date.now();
    this.set({ k: 'count', t0, game, duel, seed });
  }

  /** The other player invites (a dialog: Annehmen / Später). */
  private invited(m: Extract<Msg, { k: 'invite' }>): void {
    const busy = (DUEL.has(this.phase.k) && this.phase.k !== 'end') || this.asked !== null || TRAVEL.has(this.phase.k) || !this.ctl.canDuel();
    if (busy) return this.send({ k: 'answer', duel: m.duel, yes: false, busy: true });
    const peer = this.peer!;
    // the other device runs older rules of this game: no duel (it would get out of step), both are told
    if (!duelFits(m.game, m.dv ?? 1)) {
      this.send({ k: 'answer', duel: m.duel, yes: false, dv: DUEL_VERSION });
      sfx.bad();
      this.tell(`${peer.name} möchte „${gameName(m.game)}“ spielen, muss dafür aber neu laden.`);
      return;
    }
    if (this.phase.k === 'end') {
      this.note = null;
      this.againIn = null;
      this.set({ k: 'idle', t0: Date.now() });
    }
    sfx.call();
    this.ctl.notify(`${peer.name} fordert dich heraus`);
    const t0 = Date.now();
    void modal<boolean | null>(
      (close) => {
        this.asked = { duel: m.duel, t0, close };
        return [
          h('h2', { text: `${peer.name} fordert dich heraus` }),
          h('div', { class: 'versus', 'aria-hidden': 'true' }, petSticker({ ...this.myLook, bg: null }, 3), h('span', { class: 'versus-vs', text: 'gegen' }), petSticker({ ...peer.look, bg: null }, 3)),
          h('p', { text: this.inviteText(m.game) }),
          h('div', { class: 'invite-time' }, h('p', { class: 'small muted', text: `Die Einladung gilt ${EXPIRE_MS / 1000} Sekunden.` }), h('span', { class: 'invite-bar', 'aria-hidden': 'true', style: `animation-duration:${EXPIRE_MS}ms` })),
          h('div', { class: 'toolbar' }, button('Später', () => close(false), { class: 'btn' }), button('Annehmen', () => close(true), { class: 'btn primary' })),
        ];
      },
      { label: 'Herausforderung', onCancel: null },
    ).then((yes) => {
      // withdrawn, run out or the other one is gone meanwhile (dropAsked): nothing to answer
      if (this.asked?.duel !== m.duel) return;
      this.asked = null;
      // Später, Escape, or the scene is not on the device any more: no
      if (!yes || this.app.device.overlaid !== this) {
        this.send({ k: 'answer', duel: m.duel, yes: false });
        if (this.app.device.overlaid === this) this.tell(`Okay, später – ${peer.name} bekommt Bescheid.`);
        return;
      }
      if (!this.peerHere || DUEL.has(this.phase.k) || TRAVEL.has(this.phase.k)) {
        this.send({ k: 'answer', duel: m.duel, yes: false });
        this.tell(`${peer.name} ist gerade nicht da.`);
        return;
      }
      this.ctl.showDevice();
      this.send({ k: 'answer', duel: m.duel, yes: true });
      this.startCount(m.game, m.duel, m.seed, Date.now() + YES_MS);
      this.tell('Du hast angenommen. Gleich geht’s los!');
    });
  }

  /** Closes an open invitation dialog (withdrawn, run out, the other one is gone). */
  private dropAsked(): void {
    const a = this.asked;
    this.asked = null;
    a?.close(null);
  }

  // ---------- messages of the other player ----------

  /** A message of the other player about the duel (the scene checked it is from that player). */
  protected duelMsg(m: Msg): void {
    const p = this.phase;
    const now = Date.now();
    const peer = this.peer?.name ?? '';
    this.lastHeard = now;
    switch (m.k) {
      case 'invite':
        this.invited(m);
        return;
      case 'answer':
        if (p.k === 'ask' && p.duel === m.duel) {
          if (m.yes) {
            this.lastHeard = now;
            this.set({ k: 'yes', t0: now, game: p.game, duel: p.duel, seed: p.seed });
            sfx.happy();
            this.ctl.showDevice();
            this.tell(p.again ? `${peer} will auch eine Revanche! Gleich geht’s los.` : `${peer} sagt ja! Gleich geht’s los.`);
          } else {
            this.set({ k: 'idle', t0: now });
            sfx.bad();
            if (m.dv !== undefined && m.dv !== DUEL_VERSION) this.tell(m.dv > DUEL_VERSION ? newerText(p.game) : olderText(peer, p.game));
            else this.tell(p.again ? `${peer} möchte gerade keine Revanche.` : `${peer} hat gerade keine Zeit.`);
          }
        } else if (m.yes) this.send({ k: 'cancel', duel: m.duel });
        return;
      case 'again':
        if (!duelFits(m.game, m.dv ?? 1)) this.send({ k: 'answer', duel: m.duel, yes: false, dv: DUEL_VERSION });
        else if (p.k === 'end' && p.id === m.prev && !this.againIn) {
          this.againIn = { duel: m.duel, game: m.game, seed: m.seed };
          sfx.call();
          this.tellSection(`${peer} will eine Revanche!`, 'play');
        } else if (p.k === 'ask' && p.again && p.prev === m.prev) {
          // both want one: the smaller duel id is the one both play
          const pick = m.duel < p.duel ? { game: m.game, duel: m.duel, seed: m.seed } : { game: p.game, duel: p.duel, seed: p.seed };
          this.lastHeard = now;
          this.set({ k: 'yes', t0: now, ...pick });
          sfx.happy();
          this.ctl.showDevice();
          this.tell(`${peer} will auch eine Revanche! Gleich geht’s los.`);
        } else this.send({ k: 'answer', duel: m.duel, yes: false });
        return;
      case 'cancel':
        if (this.asked?.duel === m.duel) {
          // the inviting side cancels when its 30 s are over: that is the invitation running out, not a withdrawal
          const ranOut = now - this.asked.t0 >= EXPIRE_MS - 3000;
          this.dropAsked();
          this.tell(ranOut ? `Die Einladung von ${peer} ist abgelaufen.` : `${peer} hat die Einladung zurückgenommen.`);
        } else if ((p.k === 'ask' || p.k === 'yes' || p.k === 'count') && p.duel === m.duel) {
          this.set({ k: 'idle', t0: now });
          this.tell(`${peer} hat das Duell abgebrochen.`);
        } else if (p.k === 'play' && p.id === m.duel && !p.duel.outcome) {
          this.set({ k: 'idle', t0: now });
          this.tell(`${peer} hat das Duell abgebrochen.`);
        } else if (this.againIn?.duel === m.duel) this.againIn = null;
        return;
      case 'ping':
        // a duel this device is not in (any more): tell the other side
        if (!this.inDuel(m.duel)) this.send({ k: 'cancel', duel: m.duel });
        return;
      case 'move':
        if (p.k === 'play' && p.id === m.duel) p.duel.remote(m.m);
        else if ((p.k === 'yes' || p.k === 'count') && p.duel === m.duel) {
          if (this.early?.duel !== m.duel) this.early = { duel: m.duel, moves: [] };
          if (this.early.moves.length < 2000) this.early.moves.push(m.m);
        } else if (!this.inDuel(m.duel)) this.send({ k: 'cancel', duel: m.duel });
        return;
    }
  }

  private inDuel(id: string): boolean {
    const p = this.phase;
    if (p.k === 'play' || p.k === 'end') return p.id === id;
    if (p.k === 'ask' || p.k === 'yes' || p.k === 'count') return p.duel === id;
    return this.asked?.duel === id;
  }

  /** The duel's clock outside the pictures (every second, also while the page is hidden): run out, pings, gone. */
  timers(now: number): void {
    const p = this.phase;
    const peer = this.peer?.name ?? '';
    if (this.asked && now - this.asked.t0 >= EXPIRE_MS) {
      this.dropAsked();
      this.tell(`Die Einladung von ${peer} ist abgelaufen.`);
    }
    if (p.k === 'ask' && now - p.t0 >= EXPIRE_MS) {
      this.send({ k: 'cancel', duel: p.duel });
      this.set({ k: 'idle', t0: now });
      sfx.bad();
      this.tell(p.again ? `${peer} möchte gerade keine Revanche.` : `${peer} hat gerade keine Zeit. Die Einladung ist abgelaufen.`);
      return;
    }
    const id = p.k === 'play' || p.k === 'end' ? p.id : p.k === 'yes' || p.k === 'count' ? p.duel : null;
    if (!id) return;
    if (now - this.lastPing >= PING_MS) {
      this.lastPing = now;
      this.send({ k: 'ping', duel: id });
    }
    if (RUNNING.has(p.k) && !(p.k === 'play' && p.duel.outcome) && now - this.lastHeard > GONE_MS) this.peerGone();
  }

  /** The other player went quiet or left: a running duel is cancelled (no winner, no coins). */
  private peerGone(): void {
    const k = this.phase.k;
    this.set({ k: 'idle', t0: Date.now() });
    this.tell(`${this.peer?.name ?? ''} ist weg – Duell abgebrochen.`, 'alert');
    void k;
  }

  /** The duel phases' clock; true if the scene is in one. */
  protected duelUpdate(now: number): boolean {
    const p = this.phase;
    if (this.note && p.k !== 'end') this.note = null;
    switch (p.k) {
      case 'ask':
        return true;
      case 'yes':
        if (now - p.t0 >= YES_MS) this.set({ k: 'count', t0: now, game: p.game, duel: p.duel, seed: p.seed });
        return true;
      case 'count':
        this.countdown(p, now);
        return true;
      case 'play':
        p.duel.update(now);
        for (const m of p.duel.take()) this.send({ k: 'move', duel: p.id, m });
        if (p.duel.outcome && now - p.duel.endAt >= LAST_MS) this.finish(p.duel, p.id, now);
        return true;
      case 'end':
        return true;
    }
    return false;
  }

  /** The end screen: who won, the score; the reward follows once the server has counted the duel. */
  private finish(duel: Duel, id: string, now: number): void {
    const peer = this.peer;
    const name = peer?.name ?? '';
    const o = duel.outcome!;
    // each number with its name, in the order of the LCD: nobody has to guess whose is whose
    const score = `Du ${duel.me}, ${name} ${duel.opp}`;
    let text: string;
    if (duel instanceof HuepfenDuel) {
      const who = duel.stumbled;
      if (o === 'win') text = `${name} ist raus – gewonnen! ${score}.`;
      else if (o === 'lose') text = `Du bist raus – verloren. ${score}.`;
      else if (who === 'both') text = `Gleich weit – unentschieden. ${score}.`;
      else text = `Beide im Ziel – Gleichstand. ${score}.`;
    } else if (o === 'win') text = `Gewonnen! ${score}.`;
    else if (o === 'lose') text = `Verloren. ${score}.`;
    else text = `Unentschieden. ${score}.`;
    this.note = null;
    this.set({ k: 'end', duel, id, t0: now, text });
    sfx.happy();
    if (!peer) return;
    void this.ctl.recordDuel(peer, id, o).then(({ reward, note }) => {
      const p = this.phase;
      if (p.k !== 'end' || p.id !== id) return;
      if (reward) p.text = `${p.text} ${reward}`;
      this.note = note ? { at: Math.max(Date.now(), p.t0 + NOTE_MS), text: note } : null;
    });
  }

  /** A key in a duel phase. */
  protected duelKey(k: Key): void {
    const p = this.phase;
    const now = Date.now();
    switch (p.k) {
      case 'ask':
      case 'yes':
      case 'count':
        if (k === 'c') {
          this.send({ k: 'cancel', duel: p.duel });
          this.set({ k: 'idle', t0: now });
          this.tell(p.k === 'ask' ? 'Einladung zurückgenommen.' : 'Duell abgebrochen.');
        }
        return;
      case 'play':
        if (k === 'c') {
          if (!p.duel.outcome) this.send({ k: 'cancel', duel: p.id });
          this.set({ k: 'idle', t0: now });
          this.tell('Duell abgebrochen.');
        } else p.duel.press(k, true, now);
        return;
      case 'end':
        // the note on coins belongs to this end screen: it must not cover what comes next
        this.note = null;
        if (k === 'a') this.revanche(p);
        else {
          const asked = this.againIn;
          this.againIn = null;
          this.set({ k: 'idle', t0: now });
          if (asked) {
            this.send({ k: 'answer', duel: asked.duel, yes: false });
            this.tell(`Keine Revanche – ${this.peer?.name ?? ''} bekommt Bescheid.`);
          }
        }
        return;
    }
  }

  release(k: Key): void {
    const p = this.phase;
    if (p.k === 'play' && k !== 'c') p.duel.press(k, false, Date.now());
  }

  /** The other player left the room or went offline: a duel or an invitation is over. */
  protected peerLost(): boolean {
    this.dropAsked();
    this.againIn = null;
    const k = this.phase.k;
    if (!DUEL.has(k)) return false;
    const peer = this.peer?.name ?? '';
    this.set({ k: 'idle', t0: Date.now() });
    if (RUNNING.has(k)) this.tell(`${peer} ist weg – Duell abgebrochen.`, 'alert');
    else if (k === 'ask') this.tell(`${peer} ist nicht mehr da – die Einladung fällt aus.`, 'alert');
    else this.tell(`${peer} ist nicht mehr da.`, 'freunde');
    return true;
  }

  /** The page went out of sight: a running duel cannot go on (the other one is told). */
  hidden(): void {
    const p = this.phase;
    if (p.k === 'yes' || p.k === 'count') this.send({ k: 'cancel', duel: p.duel });
    else if (p.k === 'play' && !p.duel.outcome) this.send({ k: 'cancel', duel: p.id });
    else return;
    this.set({ k: 'idle', t0: Date.now() });
    this.tell('Duell abgebrochen.');
  }

  /** The scene is thrown away (account switch, sign-out): open dialogs close, a duel is cancelled. */
  dispose(): void {
    this.hidden();
    const p = this.phase;
    if (p.k === 'ask') this.send({ k: 'cancel', duel: p.duel });
    this.dropAsked();
    this.set({ k: 'idle', t0: Date.now() });
  }

  protected duelDraw(lcd: Lcd, now: number): boolean {
    const p = this.phase;
    const peer = this.peer;
    if (!peer) return false;
    if (p.k === 'ask') drawAsk(lcd, peer.name, this.myLook, peer.look, now);
    else if (p.k === 'yes') drawYes(lcd, peer.name, this.myLook, peer.look, now);
    else if (p.k === 'count') drawCount(lcd, Math.max(0, now - p.t0), this.myLook, peer.look, now);
    else if (p.k === 'play') p.duel.draw(lcd, now);
    else if (p.k === 'end') {
      drawDuelEnd(lcd, p.duel, now, p.t0);
      // whose number is whose, as in the score line of the game; a score of two digits leaves no room for it
      const name = lcdText(peer.name, 4);
      const room = (W - 2 * textWidth(`${p.duel.me}:${p.duel.opp}`)) / 2 - 4;
      if (Math.max(textWidth('DU', 'small'), textWidth(name, 'small')) <= room) {
        lcd.text('DU', 2, 11, 1, 'small');
        lcd.text(name, W - 2 - textWidth(name, 'small'), 11, 1, 'small');
      }
    } else return false;
    return true;
  }

  protected duelLine(): LineState | null {
    const p = this.phase;
    const peer = this.peer?.name ?? '';
    switch (p.k) {
      case 'ask': {
        if (p.again) return { text: `Revanche? Warte auf ${peer} …`, icon: 'play', hint: 'C: abbrechen' };
        const left = Math.max(1, Math.ceil((EXPIRE_MS - (Date.now() - p.t0)) / 1000));
        return { text: `„${gameName(p.game)}“ mit ${peer}? Warte auf Antwort … (noch ${left} s)`, icon: 'play', hint: 'C: abbrechen' };
      }
      case 'yes':
      case 'count':
        return { text: `„${gameName(p.game)}“ – macht euch bereit …`, icon: 'play', hint: 'C: abbrechen' };
      case 'play':
        return { text: PLAY_HELP[p.duel.game](peer), icon: 'play', hint: 'C: abbrechen' };
      case 'end':
        if (this.againIn) return { text: `${peer} will eine Revanche!`, icon: 'play', hint: 'A: ja · B: nein' };
        // the daily limit, a while after the result
        if (this.note && Date.now() >= this.note.at && Date.now() < this.note.at + showMs(this.note.text, 'event')) return { text: this.note.text, icon: 'coin' };
        return { text: p.text, icon: p.duel.outcome === 'win' ? 'heart' : 'play', hint: 'A: Revanche · B: zurück' };
    }
    return null;
  }

  protected say(text: string, icon: IconName = 'info'): void {
    this.told = null;
    this.app.device.line.post(text, 'say', icon);
  }

  protected news(text: string, icon: IconName = 'freunde'): void {
    this.app.device.line.post(text, 'event', icon);
  }

  protected get ownLook(): Look {
    const g = this.app.g;
    return { form: g.pet.form, hat: g.hat, bg: g.bg, senior: g.pet.stage === 'senior' };
  }

  protected get ownName(): string {
    return this.app.g.pet.name;
  }

  abstract update(now: number): void;
  abstract draw(lcd: Lcd, now: number): boolean;
  abstract press(k: Key): void;
  abstract icon(id: IconId): boolean | void;
  abstract off(id: IconId): boolean;
  abstract line(): LineState;

  tap(x: number, y: number): Key | void {
    const p = this.phase;
    // in a duel the left / right half of the screen are A / B (as in the games)
    if (p.k === 'play' || p.k === 'end') {
      const k: Key = x < W / 2 ? 'a' : 'b';
      if (p.k === 'end') sfx.click();
      this.duelKey(k);
      return p.k === 'play' ? k : undefined;
    }
    if (p.k === 'menu') {
      const row = menuRowAt(y, p.index, p.items.length);
      if (row >= 0) {
        sfx.click();
        p.items[row].run();
      }
      return;
    }
    if (p.k === 'idle' || p.k === 'greet') {
      sfx.click();
      this.openMenu();
    }
  }

  protected abstract openMenu(): void;

  /** A/B/C inside a menu. */
  protected menuKey(k: Key, back: () => void): void {
    const p = this.phase;
    if (p.k !== 'menu') return;
    if (k === 'a') p.index = (p.index + 1) % p.items.length;
    else if (k === 'b') p.items[p.index].run();
    else back();
  }

  protected tick(now: number): number {
    const dt = Math.max(0, Math.min(0.1, (now - this.last) / 1000));
    this.last = now;
    return dt;
  }
}

// ---------- the own pet visits a friend ----------

class GuestScene extends Scene {
  /** Gifts lying next to a sleeping pet, per friend. */
  private lying = new Map<string, string>();
  private here: Target | null = null;
  /** Where the trip goes (null = home). */
  private target: Target | null = null;
  /** The visit to this friend is not counted on the server yet (it is, once the own pet is there and the friend is at home). */
  private uncounted: string | null = null;
  /** A gift is on its way to the server. */
  private sending = false;

  get travelling(): boolean {
    return this.app.device.overlaid === this && TRAVEL.has(this.phase.k);
  }

  /** The friend whose room the own pet is in (or on its way to). */
  /** The username of the friend `id` whose room the own pet is in or on its way to (null: not known here). */
  hostName(id: string): string | null {
    for (const t of [this.here, this.target]) if (t?.id === id) return t.username;
    return null;
  }

  get friendId(): string | null {
    return this.app.device.overlaid === this ? (this.here?.id ?? this.target?.id ?? null) : null;
  }

  private get friend(): Target | null {
    return this.here;
  }

  /** The own pet has got to the room of `id` (coming in, or there), not on its way to it. */
  inRoom(id: string): boolean {
    return this.here?.id === id && this.target?.id === id;
  }

  /** Why the own pet cannot set off to `f` now (on the way, there already, in a duel); null: it can. */
  whyNot(f: { id: string; username: string }): string | null {
    if (this.travelling) return `${this.ownName} ist gerade unterwegs.`;
    if (this.app.device.overlaid === this && this.here?.id === f.id) return `Du bist schon bei ${f.username}.`;
    if (this.dueling) return 'Erst das Duell beenden.';
    return null;
  }

  /** Says on the device why the own pet cannot set off (see whyNot). */
  refuse(text: string): void {
    this.say(text, text.startsWith('Erst das Duell') ? 'play' : 'info');
  }

  /**
   * Start a visit (from home or from another friend's room). `room`: the friend's room, already joined to see that
   * the friend is at home (Visits.visit).
   */
  goTo(f: Target, room: VisitRoom | null = null): void {
    const device = this.app.device;
    const why = this.whyNot(f);
    if (why) {
      room?.ch?.close();
      this.refuse(why);
      return;
    }
    const now = Date.now();
    this.fx = [];
    if (device.overlaid !== this) {
      // from home: the pet leaves its room where it stands
      this.here = null;
      this.set({ k: 'out', t0: now, from: null, x0: device.petX });
      this.ctl.takeDevice(this);
    } else {
      if (this.here) this.ctl.leaveVisit();
      this.set({ k: 'out', t0: now, from: this.here, x0: LEFT_X });
    }
    this.target = f;
    this.uncounted = f.id;
    this.ctl.joinVisit(f.id, room);
    this.ctl.emit();
  }

  /** Counts the visit on the server once the own pet is in the room and the friend is at home; coins for the first today. */
  private count(): void {
    const f = this.here;
    const social = this.app.social;
    if (!f || this.uncounted !== f.id || !social || TRAVEL.has(this.phase.k) || !this.ctl.hostHome(f.id)) return;
    this.uncounted = null;
    const account = this.ctl.account;
    social.visit(f.id).then(
      (first) => {
        if (first && account && account === this.ctl.account) this.app.act(A.visitReward(this.app.g, Date.now(), f.username));
      },
      async (e: unknown) => toast(await errorMessage(e, 'Besuch fehlgeschlagen.'), 'alert', { error: true }),
    );
  }

  /** Back home (NACH HAUSE, or C in the room). */
  goHome(): void {
    if (TRAVEL.has(this.phase.k)) return;
    this.fx = [];
    this.target = null;
    this.uncounted = null;
    const f = this.friend;
    this.say(f && !f.mood.asleep ? `Tschüss, ${f.petName}!` : 'Auf nach Hause.');
    this.ctl.leaveVisit();
    this.set({ k: 'out', t0: Date.now(), from: this.here, x0: LEFT_X });
    this.ctl.emit();
  }

  /** The friend whose room the own pet is in (arrived or arriving; not on the way home). */
  get staying(): string | null {
    if (this.app.device.overlaid !== this || !this.here) return null;
    const k = this.phase.k;
    return k === 'out' || k === 'trip' || k === 'homeIn' ? null : this.here.id;
  }

  /**
   * The friend is not at home any more (went offline, out visiting, the room is gone): a duel or an invitation ends,
   * and the own pet walks home with `text`.
   */
  hostLeft(text: string): void {
    if (!this.staying) return;
    this.dispose();
    this.fx = [];
    this.target = null;
    this.uncounted = null;
    this.ctl.leaveVisit();
    this.news(text, 'freunde');
    this.set({ k: 'out', t0: Date.now(), from: this.here, x0: LEFT_X });
    this.ctl.emit();
  }

  /** `id` is no friend any more (or the account changed): the own pet is home right away (no walk). */
  sendHome(quiet = false): void {
    this.dispose();
    this.here = null;
    this.target = null;
    this.uncounted = null;
    this.fx = [];
    this.ctl.leaveVisit();
    const device = this.app.device;
    if (device.overlaid === this) {
      device.setOverlay(null);
      device.petX = 32;
      device.line.clear();
      if (!quiet) this.say(`${this.ownName} ist wieder zu Hause.`, 'geraet');
    }
    this.ctl.emit();
  }

  /** The friend's live look and mood (from the room), while it is online. */
  hostSeen(p: Peer): void {
    for (const t of [this.here, this.target]) {
      if (t?.id !== p.id) continue;
      t.look = p.look;
      t.mood = p.mood;
      t.petName = p.pet;
    }
  }

  /**
   * The friend is in the room or not (any more). Not there for long, the own pet goes home (Visits.second); until then
   * a duel or an invitation is over, and the menu shows SPIELEN as it is now.
   */
  onlineChanged(online: boolean): void {
    if (this.app.device.overlaid !== this || !this.here || TRAVEL.has(this.phase.k)) return;
    // a duel or an open invitation is over (also while a menu is open)
    if (!online) this.peerLost();
    // an open visit menu shows SPIELEN as it is now; the game choice needs both: back to the visit menu
    if (this.phase.k === 'menu' && this.phase.parent === null) this.openMenu(this.phase.index);
    else if (!online && this.phase.k === 'menu' && this.phase.parent === 0) this.openMenu(0);
  }

  /** A message of the friend whose room this is. */
  message(m: Msg): void {
    const f = this.friend;
    if (!f || m.from !== f.id || this.app.device.overlaid !== this) return;
    if (m.k === 'hallo') {
      if (this.phase.k === 'idle' || this.phase.k === 'greet' || this.phase.k === 'hallo') {
        this.fx = [];
        this.set({ k: 'hallo', t0: Date.now() });
        sfx.happy();
      }
      this.say(`${f.username} winkt dir zu.`, 'heart');
      return;
    }
    if (m.k === 'gift' || m.k === 'bye' || m.k === 'end') return;
    this.duelMsg(m);
  }

  // ---------- the duel ----------

  protected get peer(): PeerInfo | null {
    const f = this.friend;
    return f ? { id: f.id, name: f.username, look: f.look, dv: this.ctl.hostDuelVersion(f.id) } : null;
  }

  protected get peerHere(): boolean {
    const f = this.friend;
    return !!f && this.ctl.hostOnline(f.id);
  }

  protected send(b: Body): void {
    this.ctl.sendVisit(b);
  }

  protected get myLook(): Look {
    return this.ownLook;
  }

  protected inviteText(game: GameId): string {
    const f = this.friend!;
    return `Du bist gerade bei ${f.username} zu Besuch. ${f.username} möchte „${gameName(game)}“ gegen dich spielen. Das geht nur, solange ihr beide da seid.`;
  }

  update(now: number): void {
    this.timers(now);
    if (this.uncounted) this.count();
    const p = this.phase;
    const at = now - ('t0' in p ? p.t0 : now);
    switch (p.k) {
      case 'out':
        if (at >= OUT_MS) this.set({ k: 'trip', t0: now, to: this.target });
        break;
      case 'trip':
        if (at >= TRIP_MS) {
          if (p.to) {
            this.here = p.to;
            this.set({ k: 'in', t0: now });
            this.ctl.emit();
          } else {
            this.here = null;
            const x1 = Math.max(14, Math.min(50, this.app.device.petX));
            this.set({ k: 'homeIn', t0: now, x1 });
          }
        }
        break;
      case 'in':
        if (at >= IN_MS) this.arrived(now);
        break;
      case 'homeIn':
        if (at >= OUT_MS) {
          this.app.device.petX = p.x1;
          this.app.device.setOverlay(null);
          this.say(`${this.ownName} ist wieder zu Hause.`, 'geraet');
          this.ctl.emit();
        }
        break;
      case 'greet':
        if (at >= GREET_MS) this.set({ k: 'idle', t0: now });
        break;
      case 'hallo':
        if (at >= HALLO_MS) this.set({ k: 'idle', t0: now });
        break;
      case 'gift':
        if (!this.friend?.mood.asleep && !p.thanked && at >= GIFT_EATEN) {
          p.thanked = true;
          this.say(`Mampf! ${this.friend?.petName ?? ''} freut sich.`, 'heart');
        }
        if (at >= (this.friend?.mood.asleep ? 1200 : GIFT_MS)) this.set({ k: 'idle', t0: now });
        break;
      default:
        this.duelUpdate(now);
    }
  }

  /** In the friend's room: both pets greet each other; the message line says where you are. */
  private arrived(now: number): void {
    const f = this.friend!;
    this.set({ k: 'greet', t0: now });
    sfx.happy();
    if (f.mood.asleep) this.news(`Du bist bei ${f.username} zu Besuch. ${f.petName} schläft gerade.`);
    else if (f.mood.sad) {
      // a visit cheers a sad pet up (its card shows it, too)
      f.mood = { ...f.mood, sad: false };
      this.news(`Du bist bei ${f.username} zu Besuch. ${f.petName} war traurig – jetzt freut sich ${f.petName}.`);
    } else this.news(`Du bist bei ${f.username} zu Besuch. ${f.petName} ${f.mood.sick ? 'ist krank, freut sich aber' : 'freut sich'}.`);
    // counted (and the reward of the first visit today) after the arrival news: the message line keeps the order
    this.count();
    this.ctl.emit();
  }

  // ---------- input ----------

  press(k: Key): void {
    const p = this.phase;
    switch (p.k) {
      case 'menu':
        if (this.sending) return;
        this.menuKey(k, () => (p.parent !== null ? this.openMenu(p.parent) : this.set({ k: 'idle', t0: Date.now() })));
        return;
      case 'idle':
      case 'greet':
        if (k === 'c') this.goHome();
        else this.openMenu();
        return;
      case 'hallo':
      case 'gift':
        if (k === 'c') this.set({ k: 'idle', t0: Date.now() });
        return;
      default:
        // a duel takes the keys; on the way they wait
        if (DUEL.has(p.k)) this.duelKey(k);
        return;
    }
  }

  protected openMenu(index = 0): void {
    const f = this.friend;
    if (!f) return;
    const items: MenuItem[] = [
      { label: 'SPIELEN', disabled: !this.ctl.hostOnline(f.id), run: () => this.challenge() },
      { label: 'GESCHENK', run: () => this.giftMenu() },
      { label: 'HALLO', run: () => this.hallo() },
      { label: 'NACH HAUSE', run: () => this.goHome() },
    ];
    this.set({ k: 'menu', items, index, parent: null });
  }

  private giftMenu(): void {
    const g = this.app.g;
    const foods = GIFT_ITEMS.filter((i) => (g.inventory[i] ?? 0) > 0);
    if (!foods.length) {
      this.say('Du hast kein Essen zum Verschenken – im Laden gibt es welches.', 'gift');
      return;
    }
    const items: MenuItem[] = foods.map((id) => ({ label: `${lcdText(ITEM[id].name, 6)} ${g.inventory[id]}`, icon: id, run: () => void this.gift(id) }));
    this.set({ k: 'menu', items, index: 0, parent: 1 });
  }

  private async gift(item: string): Promise<void> {
    const f = this.friend!;
    const social = this.app.social;
    if (this.sending || !social || !(this.app.g.inventory[item] > 0)) return;
    this.sending = true;
    // a slow answer: the menu stays, the line says that something happens
    const slow = setTimeout(() => this.say(`Packe ${accusative(item)} ein …`, 'gift'), 400);
    try {
      // "Hallo!" as the note (the gift dialog of the profile offers the other ones)
      await social.sendGift(f.id, item, 0);
    } catch (e) {
      this.sending = false;
      sfx.bad();
      this.app.device.line.post(await errorMessage(e, 'Senden fehlgeschlagen.'), 'error');
      return;
    } finally {
      clearTimeout(slow);
    }
    this.sending = false;
    if (this.friend !== f || this.app.device.overlaid !== this) return;
    this.app.act(A.giftSent(this.app.g, item, f.username));
    this.fx = [];
    this.set({ k: 'gift', t0: Date.now(), item });
    if (this.ctl.hostOnline(f.id)) this.send({ k: 'gift', item });
    if (f.mood.asleep) {
      this.lying.set(f.id, item);
      this.say(`${f.petName} schläft gerade. ${nominative(item)} liegt für ${f.petName} bereit.`, 'gift');
    } else {
      this.lying.delete(f.id);
      this.say(`Du schenkst ${f.petName} ${accusative(item)}.`, 'gift');
    }
  }

  private hallo(): void {
    const f = this.friend!;
    this.fx = [];
    this.set({ k: 'hallo', t0: Date.now() });
    sfx.happy();
    if (this.ctl.hostOnline(f.id)) this.send({ k: 'hallo' });
    if (f.mood.asleep) this.say(`Psst – ${f.petName} schläft. ${this.ownName} winkt ganz leise.`, 'heart');
    else this.say(`${this.ownName} und ${f.petName} sagen Hallo.`, 'heart');
  }

  private challenge(): void {
    const f = this.friend!;
    if (!this.ctl.hostOnline(f.id)) {
      // the menu stays open: the entry only explains
      sfx.bad();
      this.say(`${f.username} ist gerade nicht da – Spiele gehen nur, wenn ihr beide da seid.`, 'play');
      return;
    }
    this.pickGame(0);
  }

  icon(id: IconId): boolean {
    if (this.travelling) {
      this.say(`${this.ownName} ist gerade unterwegs.`);
      return true;
    }
    if (id === 'play' && this.friend) {
      if (this.dueling) return true;
      this.challenge();
      return true;
    }
    if (!this.dueling) this.say('Das geht nur zu Hause.', 'geraet');
    return true;
  }

  off(id: IconId): boolean {
    if (this.travelling || DUEL.has(this.phase.k)) return true;
    return id !== 'play' || !this.friend || !this.ctl.hostOnline(this.friend.id);
  }

  line(): LineState {
    const told = this.toldLine();
    if (told) return told;
    const p = this.phase;
    const f = this.friend;
    switch (p.k) {
      case 'out':
      case 'trip':
        return { text: this.target ? `${this.ownName} geht zu ${this.target.username} …` : `${this.ownName} geht nach Hause …`, icon: 'freunde' };
      case 'in':
        return { text: `${this.ownName} kommt bei ${f?.username ?? ''} an …`, icon: 'freunde' };
      case 'homeIn':
        return { text: `${this.ownName} kommt nach Hause …`, icon: 'geraet' };
      case 'menu':
        return { text: p.text ?? 'A: weiter · B: OK', icon: p.text ? 'play' : 'info', hint: 'C: zurück' };
      case 'idle':
      case 'greet':
      case 'hallo':
      case 'gift':
        return { text: `Zu Besuch bei ${f?.username ?? ''}`, icon: 'freunde', hint: 'A: Menü · C: nach Hause' };
      default:
        return this.duelLine() ?? { text: `Zu Besuch bei ${f?.username ?? ''}`, icon: 'freunde', hint: 'A: Menü · C: nach Hause' };
    }
  }

  // ---------- drawing ----------

  draw(lcd: Lcd, now: number): boolean {
    const dt = this.tick(now);
    const p = this.phase;
    const at = 't0' in p ? now - p.t0 : 0;
    const f = this.friend;
    const own = this.ownLook;

    if (p.k === 'menu') {
      drawMenu(lcd, p.items, p.index, now);
      return false;
    }
    if (p.k === 'trip') {
      const label = p.to ? `ZU ${lcdText(p.to.username, 8)}` : 'NACH HAUSE';
      drawTrip(lcd, label, clamp01(at / TRIP_MS), !!p.to, own, now);
      return false;
    }
    if (p.k === 'homeIn' || (p.k === 'out' && !p.from)) {
      // the own room: walking out to the right, or coming home from the right
      drawRoomBg(lcd, own.bg, now);
      const k = ease(clamp01(at / OUT_MS));
      const x = p.k === 'out' ? p.x0 + (OFF_R - p.x0) * k : OFF_R + (p.x1 - OFF_R) * k;
      const w = walk(now);
      drawPose(lcd, { look: own, x, frame: w.frame, lift: w.lift, flip: p.k === 'homeIn' }, now);
      return false;
    }
    const room = p.k === 'out' ? p.from : f;
    if (!room) return false;
    if (p.k !== 'out' && this.duelDraw(lcd, now)) return false;
    const host = room.look;
    const asleep = !!room.mood.asleep;
    const sad = !!room.mood.sad && !asleep;
    const sick = !!room.mood.sick && !asleep;

    // the friend's room with both pets; a sleeping friend's room is dark (lights off, as on the friend's card)
    if (asleep) lcd.clear();
    else drawRoomBg(lcd, host.bg, now);
    const lying = this.lying.get(room.id);
    if (lying && !(p.k === 'gift' && !asleep)) drawGiftLying(lcd, lying);

    let guest: Pose = { look: own, x: LEFT_X, frame: idleFrame(this.st[0], now), flip: false };
    let other: Pose = asleep
      ? { look: host, x: RIGHT_X, frame: sleepFrame(now), flip: true, zzz: true }
      : sick
        ? { look: host, x: RIGHT_X, frame: sickFrame(now), flip: true }
        : sad
          ? { look: host, x: RIGHT_X, frame: sadFrame(now), flip: true }
          : { look: host, x: RIGHT_X, frame: idleFrame(this.st[1], now), flip: true };
    let heart = false;

    if (p.k === 'out') {
      // leaving the friend's room to the left; the friend's pet waves goodbye
      const k = ease(clamp01(at / OUT_MS));
      const w = walk(now);
      guest = { ...guest, x: p.x0 + (OFF_L - p.x0) * k, frame: w.frame, lift: w.lift, flip: true };
      if (!asleep && !sick && at < 900) other = { ...other, ...hop(at, 200) };
    } else if (p.k === 'in') {
      const k = ease(clamp01(at / IN_MS));
      const w = walk(now);
      guest = { ...guest, x: OFF_L + (LEFT_X - OFF_L) * k, frame: w.frame, lift: w.lift };
      // the friend's pet looks up when the visitor comes in (a sad one only cheers up at the greeting)
      if (!asleep && !sad && !sick && at > IN_MS * 0.6) other = { ...other, frame: 'happy' };
    } else if (p.k === 'greet' || p.k === 'hallo') {
      const len = p.k === 'greet' ? GREET_MS : HALLO_MS;
      const go = at < len - 300;
      if (go) guest = { ...guest, ...hop(at) };
      if (!asleep) {
        if (go && !sick) other = { ...other, ...hop(at, 260) };
        heart = at > 250;
        if (Math.floor(at / 380) !== Math.floor((at - dt * 1000) / 380)) addHearts(this.fx, now, 32, 22);
      } else if (Math.floor(at / 600) !== Math.floor((at - dt * 1000) / 600)) addHearts(this.fx, now, LEFT_X, 12, false);
    } else if (p.k === 'gift') {
      if (asleep) drawGift(lcd, p.item, at, 0, true);
      else {
        // falls in, the friend's pet eats it in three bites, then hops for joy
        const eatAt = at - 900;
        const bites = eatAt < 0 ? 0 : Math.min(4, Math.floor(eatAt / 650));
        drawGift(lcd, p.item, at, bites, true);
        if (eatAt >= 0 && bites < 4) {
          other = { ...other, frame: (eatAt % 650) / 650 < 0.45 ? 'eat0' : 'eat1' };
          if (Math.floor(eatAt / 650) !== Math.floor((eatAt - dt * 1000) / 650) && bites < 3) sfx.eat();
        } else if (bites >= 4) {
          other = { ...other, ...hop(eatAt) };
          if (Math.floor(at / 380) !== Math.floor((at - dt * 1000) / 380)) addHearts(this.fx, now, RIGHT_X, 12);
        }
        guest = { ...guest, frame: at > 600 ? 'happy' : guest.frame };
      }
    } else if (p.k === 'idle') {
      // now and then one of them looks around
      const cyc = Math.floor(now / 3700) % 5;
      if (cyc === 2) guest = { ...guest, flip: true };
      if (cyc === 4 && !asleep) other = { ...other, flip: false };
    }

    const box = drawPose(lcd, other, now);
    if (sad && p.k !== 'gift') drawWish(lcd, box, false);
    drawPose(lcd, guest, now);
    if (heart) drawBigHeart(lcd, now);
    this.fx = drawParticles(lcd, this.fx, now, dt);
    return asleep;
  }
}

// ---------- a friend's pet visits the own room ----------

class HostScene extends Scene {
  /** The own pet walks from where it stood to its place beside the guest. */
  private readonly from = { x: this.app.device.petX, t0: Date.now() };

  constructor(
    ctl: Visits,
    public guest: Peer,
    announce: boolean,
  ) {
    super(ctl);
    // when the device is the own room again, the pet still stands there
    this.app.device.petX = LEFT_X;
    this.set({ k: announce ? 'in' : 'idle', t0: Date.now() });
    if (announce) {
      this.news(`${guest.name} ist mit ${guest.pet} zu Besuch!`);
      sfx.call();
    }
  }

  /** The guest's live look (it may change while it is here). */
  guestSeen(p: Peer): void {
    if (p.id === this.guest.id) this.guest = p;
  }

  /** The guest went home (or offline): it walks out, then the device is the own room again. */
  guestLeft(): void {
    this.peerLost();
    this.fx = [];
    // (a duel cut short is still said while the guest walks out)
    const word = this.told;
    this.set({ k: 'leave', t0: Date.now() });
    this.told = word;
    this.news(`${this.guest.name} ist wieder nach Hause gegangen.`);
  }

  get leaving(): boolean {
    return this.phase.k === 'leave';
  }

  /** The guest's pet is shown again (after the device was used for something else). */
  again(): void {
    if (this.phase.k === 'leave') return;
    this.set({ k: 'idle', t0: Date.now() });
  }

  /** A message of this guest. */
  message(m: Msg): void {
    const p = this.phase;
    if (m.k === 'hallo') {
      if (p.k === 'idle' || p.k === 'greet' || p.k === 'hallo' || p.k === 'in') {
        this.fx = [];
        this.set({ k: 'hallo', t0: Date.now() });
        sfx.happy();
      }
      this.say(`${this.guest.name} winkt dir zu.`, 'heart');
      return;
    }
    if (m.k === 'gift') {
      if (p.k === 'idle' || p.k === 'greet' || p.k === 'hallo' || p.k === 'in') {
        this.fx = [];
        this.set({ k: 'gift', t0: Date.now(), item: m.item });
      }
      this.say(`${this.guest.name} schenkt ${this.ownName} ${accusative(m.item)}.`, 'gift');
      // the gift itself is in the mailbox: fetch it when the pet has eaten
      setTimeout(() => void this.app.poll(), GIFT_MS);
      return;
    }
    if (m.k === 'bye' || m.k === 'end') return;
    this.duelMsg(m);
  }

  update(now: number): void {
    this.timers(now);
    const p = this.phase;
    const at = 't0' in p ? now - p.t0 : 0;
    switch (p.k) {
      case 'in':
        if (at >= IN_MS) {
          this.set({ k: 'greet', t0: now });
          sfx.happy();
        }
        break;
      case 'greet':
        if (at >= GREET_MS) this.set({ k: 'idle', t0: now });
        break;
      case 'hallo':
        if (at >= HALLO_MS) this.set({ k: 'idle', t0: now });
        break;
      case 'gift':
        if (at >= GIFT_MS) this.set({ k: 'idle', t0: now });
        break;
      case 'leave':
        if (at >= OUT_MS) this.ctl.hostDone(this);
        break;
      default:
        this.duelUpdate(now);
    }
  }

  // ---------- the duel ----------

  protected get peer(): PeerInfo {
    return { id: this.guest.id, name: this.guest.name, look: this.guest.look, dv: this.guest.dv };
  }

  protected get peerHere(): boolean {
    return this.ctl.guestHere(this.guest.id);
  }

  protected send(b: Body): void {
    this.ctl.sendOwn(this.guest.id, b);
  }

  protected get myLook(): Look {
    return this.ownLook;
  }

  protected inviteText(game: GameId): string {
    return `${this.guest.pet} ist gerade bei ${this.ownName} zu Besuch. ${this.guest.name} möchte „${gameName(game)}“ gegen dich spielen. Das geht nur, solange ihr beide da seid.`;
  }

  press(k: Key): void {
    const p = this.phase;
    switch (p.k) {
      case 'menu':
        this.menuKey(k, () => (p.parent !== null ? this.openMenu(p.parent) : this.set({ k: 'idle', t0: Date.now() })));
        return;
      case 'idle':
      case 'greet':
        if (k !== 'c') this.openMenu();
        return;
      case 'hallo':
      case 'gift':
        if (k === 'c') this.set({ k: 'idle', t0: Date.now() });
        return;
      default:
        if (DUEL.has(p.k)) this.duelKey(k);
    }
  }

  protected openMenu(index = 0): void {
    this.set({
      k: 'menu',
      index,
      parent: null,
      items: [
        { label: 'HALLO', run: () => this.hallo() },
        { label: 'SPIELEN', run: () => this.pickGame(1) },
      ],
    });
  }

  private hallo(): void {
    this.fx = [];
    this.set({ k: 'hallo', t0: Date.now() });
    sfx.happy();
    this.send({ k: 'hallo' });
    this.say(`Du winkst ${this.guest.name} zu. ${this.ownName} und ${this.guest.pet} freuen sich.`, 'heart');
  }

  icon(id: IconId): boolean {
    const k = this.phase.k;
    if (id === 'play') {
      if (k === 'in' || k === 'leave' || this.dueling) return true;
      this.pickGame(1);
      return true;
    }
    if (this.dueling || k === 'leave') return true;
    // caring for the own pet: the device is the own room again (the guest stays; it comes back with its next greeting)
    this.ctl.hostAside(this);
    return false;
  }

  off(id: IconId): boolean {
    if (this.dueling || this.phase.k === 'leave') return true;
    return id === 'call';
  }

  line(): LineState {
    const told = this.toldLine();
    if (told) return told;
    const p = this.phase;
    switch (p.k) {
      case 'menu':
        return { text: p.text ?? 'A: weiter · B: OK', icon: p.text ? 'play' : 'info', hint: 'C: zurück' };
      case 'leave':
        return { text: `${this.guest.name} geht nach Hause …`, icon: 'freunde' };
      default:
        return this.duelLine() ?? { text: `${this.guest.name} ist mit ${this.guest.pet} zu Besuch`, icon: 'freunde', hint: 'A: Menü' };
    }
  }

  draw(lcd: Lcd, now: number): boolean {
    const dt = this.tick(now);
    const p = this.phase;
    const at = 't0' in p ? now - p.t0 : 0;
    if (p.k === 'menu') {
      drawMenu(lcd, p.items, p.index, now);
      return false;
    }
    if (this.duelDraw(lcd, now)) return false;
    return this.drawRoom(lcd, now, dt, p, at);
  }

  /** The own room with the own pet and the visitor (dark while the own pet sleeps with the light off). */
  private drawRoom(lcd: Lcd, now: number, dt: number, p: Phase, at: number): boolean {
    const g = this.app.g;
    const mine = this.ownLook;
    const asleep = g.pet.asleep;
    const sick = g.pet.sick > 0 && !asleep;
    // a sad pet cheers up when the visitor greets it
    const sad = hearts(g.pet.happy) <= 0 && !asleep && !sick && p.k === 'in';
    const dark = asleep && !g.pet.lightsOn;
    if (dark) lcd.clear();
    else drawRoomBg(lcd, mine.bg, now);
    let own: Pose = asleep ? { look: mine, x: LEFT_X, frame: sleepFrame(now), flip: false, zzz: true } : { look: mine, x: LEFT_X, frame: sick ? sickFrame(now) : sad ? sadFrame(now) : idleFrame(this.st[0], now), flip: false };
    let guest: Pose = { look: this.guest.look, x: RIGHT_X, frame: idleFrame(this.st[1], now), flip: true };
    let heart = false;
    const way = clamp01((now - this.from.t0) / ASIDE_MS);
    if (p.k === 'in' || p.k === 'leave') {
      const k = ease(clamp01(at / IN_MS));
      const w = walk(now);
      const x = p.k === 'in' ? OFF_R + (RIGHT_X - OFF_R) * k : RIGHT_X + (OFF_R - RIGHT_X) * k;
      guest = { ...guest, x, frame: w.frame, lift: w.lift, flip: p.k === 'in' };
      if (!asleep && !sick && !sad && p.k === 'in' && at > IN_MS * 0.6) own = { ...own, frame: 'happy' };
    } else if (p.k === 'greet' || p.k === 'hallo') {
      const len = p.k === 'greet' ? GREET_MS : HALLO_MS;
      if (at < len - 300) {
        if (!asleep && !sick) own = { ...own, ...hop(at) };
        guest = { ...guest, ...hop(at, 260) };
      }
      heart = at > 250 && !asleep;
      if (Math.floor(at / 380) !== Math.floor((at - dt * 1000) / 380)) addHearts(this.fx, now, asleep ? RIGHT_X : 32, asleep ? 12 : 22, !asleep);
    } else if (p.k === 'gift') {
      if (asleep) drawGift(lcd, p.item, at, 0, false);
      else {
        // falls in, the own pet eats it, then hops for joy
        const eatAt = at - 900;
        const bites = eatAt < 0 ? 0 : Math.min(4, Math.floor(eatAt / 650));
        drawGift(lcd, p.item, at, bites, false);
        if (eatAt >= 0 && bites < 4) {
          own = { ...own, frame: (eatAt % 650) / 650 < 0.45 ? 'eat0' : 'eat1', flip: false };
          if (Math.floor(eatAt / 650) !== Math.floor((eatAt - dt * 1000) / 650) && bites < 3) sfx.eat();
        } else if (bites >= 4) {
          own = { ...own, ...hop(eatAt) };
          if (Math.floor(at / 380) !== Math.floor((at - dt * 1000) / 380)) addHearts(this.fx, now, LEFT_X, 12);
        }
        guest = { ...guest, frame: at > 600 ? 'happy' : guest.frame };
      }
    } else if (p.k === 'idle') {
      const cyc = Math.floor(now / 3900) % 5;
      if (cyc === 1 && !asleep) own = { ...own, flip: true };
      if (cyc === 3) guest = { ...guest, flip: false };
    }
    if (way < 1 && !asleep) {
      const w = walk(now);
      own = { ...own, x: this.from.x + (LEFT_X - this.from.x) * way, frame: w.frame, lift: w.lift, flip: this.from.x > LEFT_X };
    }
    drawPose(lcd, own, now);
    drawPose(lcd, guest, now);
    if (heart) drawBigHeart(lcd, now);
    this.fx = drawParticles(lcd, this.fx, now, dt);
    return dark;
  }
}

// ---------- the controller ----------

/** The room the own pet is visiting: its channel and who is in it. */
interface VisitRoom {
  host: string;
  ch: LiveChannel | null;
  /** The room's presence came in at least once. */
  synced: boolean;
  /** Not allowed in / not reachable / closed (no channel now). */
  failed: boolean;
  /** When to try to join again (no channel): at once after the page was away, a while after a failure. */
  retryAt: number;
  peers: Map<string, Peer>;
}

export interface VisitsOptions {
  /** Show the device (phones: leave a subpage). */
  showDevice(): void;
  /** The Realtime connection (null: not configured). */
  transport(): LiveTransport | null;
}

export class Visits {
  /** Seconds since each friend's last heartbeat, and when that was asked. */
  private seen = new Map<string, number>();
  private seenAt = 0;
  private listeners = new Set<() => void>();
  private guestScene: GuestScene;
  private hostScene: HostScene | null = null;
  /** The own room: friends coming over. */
  private own: LiveChannel | null = null;
  private ownFailedAt = 0;
  /** Guests in the own room right now. */
  private guests = new Map<string, Peer>();
  /** Guests sent aside (the own pet was cared for meanwhile): shown again on their next message. */
  private aside = new Set<string>();
  /** When each guest left (a quick return is not announced again). */
  private left = new Map<string, number>();
  private room: VisitRoom | null = null;
  /** The user id of the confirmed account the visits belong to ('' = none). */
  account = '';
  private metaKey = { host: '', guest: '' };
  private hiddenAt: number | null = null;
  private lastBeat = 0;
  /** The note on the daily duel limit was shown (once per session). */
  private noted = false;
  private tallies = new Map<string, DuelTally>();
  /** The question for the friends' online status that is under way. */
  private asking: Promise<void> | null = null;
  /**
   * The own friends: ids (also friends whose pet is hidden) and their usernames where known. Only they get into the
   * own room, and only under their own name (a peer's presence key and name are chosen by its client).
   */
  private friendIds = new Set<string>();
  private friendNames = new Map<string, string>();
  /** When the friend list was last asked for (0: never) and whether a load is under way. */
  private friendsAt = 0;
  private friendsLoading = false;
  /**
   * Friends removed in this session, with the time: shut out of the own room at once (Realtime checks the policies
   * only when a channel is joined), until a friend list loaded after the removal has them again.
   */
  private removed = new Map<string, number>();
  /** The own room's latest presence (checked again when the friend list comes in). */
  private ownState: Record<string, unknown[]> = {};
  /** "Besuchen" was tapped: the friend's room is joined (quietly) to see whether the friend is at home. */
  private probe: { room: VisitRoom; friend: Profile; timer: ReturnType<typeof setTimeout> } | null = null;
  /** Friends found not at home although online, with the time (their card says "unterwegs" for a while). */
  private away = new Map<string, number>();
  /** Since when the friend whose room the own pet is in has not been there (null: it is there). */
  private goneSince: number | null = null;

  constructor(
    readonly app: App,
    private readonly opts: VisitsOptions,
  ) {
    this.guestScene = new GuestScene(this);
    app.onChange(() => this.sync());
    setInterval(() => this.second(), 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.hiddenAt = Date.now();
        this.guestScene.hidden();
        this.hostScene?.hidden();
      } else {
        this.hiddenAt = null;
        this.guestScene.back();
        this.hostScene?.back();
        this.beat(15_000);
      }
      this.sync();
    });
    window.addEventListener('pagehide', () => this.closeAll());
    window.addEventListener('pageshow', (e) => e.persisted && this.sync());
    window.addEventListener('offline', () => this.closeAll());
    window.addEventListener('online', () => this.sync());
    this.sync();
  }

  /** Calls `cb` when the online status of friends or the visited friend changes; returns the unsubscribe. */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  emit(): void {
    // the own pet may have left its room or come back: the own room shows it (or not)
    this.track();
    for (const cb of this.listeners) cb();
  }

  /** The friend whose room the own pet is in (or on its way to); null = at home. */
  get at(): string | null {
    return this.guestScene.friendId;
  }

  /** The own pet is in the room of `id` (not on its way there). */
  isIn(id: string): boolean {
    return this.guestScene.staying === id;
  }

  showDevice(): void {
    this.opts.showDevice();
  }

  notify(text: string): void {
    this.app.notify(text);
  }

  // ---------- account, page and connection ----------

  private get wanted(): boolean {
    return !!this.account && !!this.app.social && navigator.onLine !== false && (this.hiddenAt === null || Date.now() - this.hiddenAt < HIDDEN_KEEP_MS);
  }

  /** Follows the account, the page's visibility and the connection; shows the own pet's look in the rooms. */
  private sync(): void {
    const s = this.app.online;
    const key = s.status === 'active' && s.userId ? s.userId : '';
    if (key !== this.account) {
      this.reset();
      this.account = key;
      this.lastBeat = 0;
      if (key) {
        this.beat(0);
        void this.loadFriends();
      }
    }
    if (this.wanted) this.reopen();
    else this.closeAll();
    this.track();
  }

  /** Opens the own room and the visited room again (after a failure: a while later). */
  private reopen(): void {
    const now = Date.now();
    if (!this.own && now - this.ownFailedAt >= RETRY_MS) this.openOwn();
    const room = this.room;
    if (room && !room.ch && now >= room.retryAt && this.at === room.host) this.joinVisit(room.host);
  }

  /** Everything ends: channels closed, the device is the own pet's again, nothing waits (account switch, sign-out). */
  private reset(): void {
    this.guestScene.sendHome(true);
    this.guestScene = new GuestScene(this);
    this.dropHost();
    this.closeAll();
    this.seen.clear();
    this.seenAt = 0;
    this.tallies.clear();
    this.left.clear();
    this.aside.clear();
    this.noted = false;
    this.friendIds = new Set();
    this.friendNames = new Map();
    this.friendsAt = 0;
    this.removed.clear();
    this.ownState = {};
    this.away.clear();
    this.goneSince = null;
    this.emit();
  }

  private dropHost(): void {
    const h = this.hostScene;
    this.hostScene = null;
    if (!h) return;
    h.dispose();
    if (this.app.device.overlaid === h) this.app.device.setOverlay(null);
  }

  /** Closes both channels (page hidden too long, offline, gone); the scenes stay and notice the friends are away. */
  private closeAll(): void {
    this.endProbe(null);
    if (this.own) {
      this.own.close();
      this.own = null;
      this.ownPresence({});
    }
    if (this.room?.ch) {
      this.room.ch.close();
      this.room.ch = null;
      this.room.synced = false;
      this.room.failed = true;
      this.room.retryAt = 0;
      if (this.room.peers.size) {
        this.room.peers = new Map();
        this.guestScene.onlineChanged(false);
      }
    }
    this.metaKey = { host: '', guest: '' };
  }

  /** What the own player shows of itself in a room. */
  private meta(role: 'host' | 'guest'): PeerMeta {
    const g = this.app.g;
    const p = g.pet;
    const alive = hatched(p) && !g.daycare;
    return {
      v: PROTOCOL,
      dv: DUEL_VERSION,
      role,
      name: this.app.online.username ?? '',
      pet: p.name,
      look: { form: p.form, hat: g.hat, bg: g.bg, senior: p.stage === 'senior' },
      mood: alive ? { asleep: p.asleep, sick: p.sick > 0 && !p.asleep, sad: hearts(p.happy) <= 0 && !p.asleep && !(p.sick > 0) } : {},
    };
  }

  /** The own pet is in its own room (hatched, not out visiting, not in daycare): friends can come over. */
  private get home(): boolean {
    const g = this.app.g;
    return this.guestScene.friendId === null && hatched(g.pet) && !g.daycare;
  }

  /** Shows the own player in the own room (only while the own pet is at home) and in the room it visits. */
  private track(): void {
    if (this.own) {
      if (this.home) {
        const m = this.meta('host');
        const k = JSON.stringify(m);
        if (k !== this.metaKey.host) {
          const back = this.metaKey.host === AWAY;
          this.metaKey.host = k;
          this.own.track(m);
          // guests who waited are seen again
          if (back) this.ownPresence(this.ownState);
        }
      } else if (this.metaKey.host !== AWAY) {
        // out visiting (or no pet at home): not at home for friends; guests in the room go home by themselves
        this.metaKey.host = AWAY;
        this.own.untrack();
        this.ownPresence(this.ownState);
      }
    }
    // on the way the friend sees nobody yet: the pet comes in on both devices at the same time
    if (this.room?.ch && this.guestScene.inRoom(this.room.host)) {
      const m = this.meta('guest');
      const k = JSON.stringify(m);
      if (k !== this.metaKey.guest) {
        this.metaKey.guest = k;
        this.room.ch.track(m);
      }
    }
  }

  /** Every second: heartbeat, the scenes' timers, a guest waiting for the device, closing a long hidden room. */
  private second(): void {
    const now = Date.now();
    if (!this.account) return;
    if (!this.wanted && (this.own || this.room?.ch)) this.closeAll();
    else if (this.wanted) this.reopen();
    this.beat(HEARTBEAT_MS);
    this.checkHost(now);
    // a guest in the own room who is not on the friend list yet (a friendship from another device): ask again
    if (this.own && peersOf(this.ownState).size > 0) {
      const unknown = [...peersOf(this.ownState).keys()].some((id) => id !== this.account && !this.friendIds.has(id) && !this.removed.has(id));
      if (unknown) void this.loadFriends();
    }
    // the overlay's own update stops while the page is hidden: the duel timers go on here
    if (document.hidden) {
      this.guestScene.timers(now);
      this.hostScene?.timers(now);
    }
    // a guest is here and the device is free again (the own pet came home, a game is over)
    if (!this.hostScene) {
      const next = [...this.guests.values()].find((g) => !this.aside.has(g.id));
      if (next && this.deviceFree()) this.showHost(next, false);
    }
  }

  /** The friend whose room the own pet is in is not there any more (for a while): the own pet walks home. */
  private checkHost(now: number): void {
    const host = this.guestScene.staying;
    const r = host ? hostGone(this.hostHome(host), this.goneSince, now, HOST_GONE_MS) : { since: null, gone: false };
    this.goneSince = r.since;
    if (!r.gone || !host) return;
    this.goneSince = null;
    const name = this.guestScene.hostName(host) ?? '';
    const own = this.app.g.pet.name;
    // the own connection is gone (offline, the page was away long): not the friend's leaving
    const lost = !this.room?.ch || navigator.onLine === false;
    this.guestScene.hostLeft(lost ? `Die Verbindung zu ${name} ist weg – ${own} geht nach Hause.` : `${name} ist nicht mehr zu Hause – ${own} geht nach Hause.`);
  }

  /** "I am here", at most every `every` ms, only while the page is visible. */
  private beat(every: number): void {
    const social = this.app.social;
    if (!this.account || !social || document.hidden || navigator.onLine === false) return;
    const now = Date.now();
    if (now - this.lastBeat < every) return;
    this.lastBeat = now;
    social.heartbeat().catch(() => {
      /* next time */
    });
  }

  // ---------- friends list ----------

  /** Asks again who of the friends is online (Freunde page: when it opens and every 30 s). */
  refreshPresence(): Promise<void> {
    // the page opens on "Freunde": the list asks before this controller has heard of the account
    if (!this.account && this.app.online.status === 'active') this.sync();
    return (this.asking ??= this.askPresence().finally(() => (this.asking = null)));
  }

  /** The friends' online status is known (it was asked for at least once). */
  get presenceKnown(): boolean {
    return this.seenAt > 0;
  }

  private async askPresence(): Promise<void> {
    const social = this.app.social;
    if (!this.account || !social || navigator.onLine === false) return;
    const account = this.account;
    try {
      const m = await social.friendPresence();
      if (account !== this.account) return;
      this.seen = m;
      this.seenAt = Date.now();
      this.emit();
    } catch {
      /* backend without the live migration, or offline: no online status */
    }
  }

  /** Online now: in the room the own pet visits the host is there, a guest in the own room is, else the last heartbeat. */
  isOnline(userId: string): boolean {
    if (this.hostHome(userId) || this.guests.has(userId)) return true;
    const s = this.seen.get(userId);
    return s !== undefined && isOnline(s + (Date.now() - this.seenAt) / 1000);
  }

  /** The host `id` is in its room, which the own pet visits (as far as this device knows). */
  hostHome(id: string): boolean {
    const r = this.room;
    return r?.host === id && !!r.ch && r.synced && hostAt(r.peers, id);
  }

  /** Before going over to `f`: offline, visiting the own room, or ask its room (see beforeVisit). */
  private before(f: Profile): 'offline' | 'here' | 'check' {
    const id = f.user_id;
    if (this.at === id) return 'check';
    return beforeVisit({ online: this.isOnline(id), known: this.seenAt > 0, visitingMe: this.guests.has(id) });
  }

  /**
   * Why "Besuchen" is off on the friend's card and in its profile (null: it is on). Only for what is known without
   * asking the friend's room: offline. Whether an online friend is at home is asked when "Besuchen" is tapped.
   */
  visitOff(f: Profile): string | null {
    return this.before(f) === 'offline' ? `${f.username} ist gerade nicht zu Hause.` : null;
  }

  /** "Besuchen" was tapped for `f`: its room is being asked whether `f` is at home. */
  checking(id: string): boolean {
    return this.probe?.friend.user_id === id;
  }

  /** "online", "online · unterwegs" or "zuletzt vor 3 Std." for a friend card. */
  presenceText(f: Profile): string {
    const id = f.user_id;
    if (this.guests.has(id)) return 'online · bei dir zu Besuch';
    if (this.isOnline(id)) return Date.now() - (this.away.get(id) ?? -Infinity) < AWAY_SHOWN_MS ? 'online · unterwegs' : 'online';
    const s = this.seen.get(f.user_id);
    if (s !== undefined) return lastSeenText(Math.max(s + (Date.now() - this.seenAt) / 1000, 120));
    // no heartbeat known (yet): the last profile update gives a rough time
    const t = Date.parse(f.updated_at);
    return Number.isFinite(t) ? lastSeenText((Date.now() - t) / 1000, Date.now(), false) : 'offline';
  }

  /** The duels against a friend for the profile ("2 Siege · 1 Niederlage"). */
  async tally(userId: string): Promise<string> {
    const social = this.app.social;
    if (!this.account || !social) return 'noch keine';
    const known = this.tallies.get(userId);
    if (known) return tallyText(known);
    const t = await social.duelTally(userId);
    this.tallies.set(userId, t);
    return tallyText(t);
  }

  /** Why the own pet cannot go over to `f` right now (null: it can). */
  cannotVisit(f: Profile): string | null {
    const g = this.app.g;
    const p = g.pet;
    if (!this.account || !this.app.social) return 'Besuchen geht nur mit einem bestätigten Konto.';
    if (f.stage === 'gone') return `${f.username} hat gerade kein Haustier.`;
    if (f.stage === 'egg') return `${f.pet_name} ist noch ein Ei – besuchen geht, sobald es geschlüpft ist.`;
    if (f.daycare) return `${f.pet_name} ist in der Tagesstätte.`;
    if (p.stage === 'egg') return 'Dein Ei muss erst schlüpfen.';
    if (!hatched(p)) return 'Du hast gerade kein Haustier.';
    if (g.daycare) return `${p.name} ist in der Tagesstätte.`;
    if (p.asleep) return `${p.name} schläft gerade.`;
    if (this.app.device.playing) return 'Erst das Spiel zu Ende spielen.';
    return null;
  }

  /**
   * "Besuchen": the own pet goes over to `f` – if `f` is at home. Its room is joined quietly first: the own pet sets
   * off only if the friend is in it; else the room is left again and a message says why.
   */
  visit(f: Profile): void {
    const why = this.removed.has(f.user_id) ? 'Ihr seid keine Freunde mehr.' : this.cannotVisit(f);
    if (why) {
      toast(why, 'freunde');
      return;
    }
    const target = targetOf(f);
    const busy = this.guestScene.whyNot(target);
    if (busy) {
      // on the way, there already, in a duel: the device says it
      this.opts.showDevice();
      this.guestScene.refuse(busy);
      return;
    }
    if (this.checking(f.user_id)) return;
    const before = this.before(f);
    if (before !== 'check') {
      toast(before === 'here' ? `${f.pet_name} ist gerade bei dir zu Besuch.` : `${f.username} ist gerade nicht zu Hause.`, 'freunde');
      return;
    }
    this.endProbe(null);
    const room = this.openRoom(f.user_id);
    if (!room) {
      toast('Gerade keine Verbindung – versuch es gleich noch einmal.', 'alert', { error: true });
      return;
    }
    this.probe = { room, friend: f, timer: setTimeout(() => this.endProbe('error'), PROBE_MS) };
    this.emit();
  }

  /** The check whether the friend is at home is over (null: called off). Home: the own pet sets off. */
  private endProbe(result: 'home' | 'away' | 'error' | null): void {
    const p = this.probe;
    if (!p) return;
    this.probe = null;
    clearTimeout(p.timer);
    const f = p.friend;
    const id = f.user_id;
    if (result === 'home') {
      this.away.delete(id);
      // meanwhile the own pet may have set off elsewhere, fallen asleep, or the friendship ended
      const why = this.removed.has(id) ? 'Ihr seid keine Freunde mehr.' : this.cannotVisit(f);
      const busy = why ? null : this.guestScene.whyNot(targetOf(f));
      if (why || busy) {
        p.room.ch?.close();
        if (why) toast(why, 'freunde');
        else {
          this.opts.showDevice();
          this.guestScene.refuse(busy!);
        }
      } else {
        this.opts.showDevice();
        // the room's latest look of the friend's pet
        const t = targetOf(f);
        const hp = p.room.peers.get(id);
        if (hp) {
          t.look = hp.look;
          t.mood = hp.mood;
          t.petName = hp.pet;
        }
        this.guestScene.goTo(t, p.room);
      }
      this.emit();
      return;
    }
    p.room.ch?.close();
    if (result === 'away') {
      this.away.set(id, Date.now());
      toast(this.isOnline(id) ? `${f.pet_name} ist gerade unterwegs.` : `${f.username} ist gerade nicht zu Hause.`, 'freunde');
    } else if (result === 'error') toast(`Ob ${f.username} zu Hause ist, ließ sich gerade nicht prüfen – versuch es gleich noch einmal.`, 'alert', { error: true });
    this.emit();
  }

  /** `userId` is no friend any more: if the own pet is there (or on its way), it is home at once. */
  friendRemoved(userId: string): void {
    this.removed.set(userId, Date.now());
    this.friendIds.delete(userId);
    this.friendNames.delete(userId);
    if (this.at === userId) this.guestScene.sendHome();
    if (this.guests.has(userId)) {
      // the removed friend's client goes home by itself; its channel may stay joined until Realtime checks again,
      // but it is shut out here (ownPresence, ownMsg)
      this.sendOwn(userId, { k: 'end' });
      this.departed(userId, Date.now());
    }
    this.seen.delete(userId);
    this.emit();
  }

  /** `userId` is a friend (again): a request was accepted. The friend list is asked for again. */
  friendAdded(userId: string): void {
    this.removed.delete(userId);
    this.refreshFriends();
  }

  /** Asks for the friend list again (a friendship began). */
  refreshFriends(): void {
    this.friendsAt = 0;
    void this.loadFriends();
  }

  /**
   * The friend list (ids, usernames) from the server. `startedAt`: when that load began – a friend removed after it
   * stays removed.
   */
  friendsLoaded(ids: string[], profiles: Profile[], startedAt: number): void {
    const removedNow = (id: string) => (this.removed.get(id) ?? -Infinity) >= startedAt;
    this.friendIds = new Set(ids.filter((id) => !removedNow(id)));
    this.friendNames = new Map(profiles.filter((f) => this.friendIds.has(f.user_id)).map((f) => [f.user_id, f.username]));
    for (const id of this.friendIds) this.removed.delete(id);
    this.friendsAt = startedAt;
    // guests who were waiting for the list (or are no friends any more)
    this.ownPresence(this.ownState);
  }

  /** Loads the friend list (at most every 30 s unless asked for again with friendsAt = 0). */
  private async loadFriends(): Promise<void> {
    const social = this.app.social;
    const account = this.account;
    if (!account || !social || this.friendsLoading || Date.now() - this.friendsAt < 30_000) return;
    this.friendsLoading = true;
    const startedAt = Date.now();
    try {
      const { ids, profiles } = await social.friendList(account);
      if (account === this.account) this.friendsLoaded(ids, profiles, startedAt);
    } catch {
      /* next time */
    } finally {
      this.friendsLoading = false;
    }
  }

  /** A peer is the friend it claims to be: a current friend, not removed, under its own username (if known). */
  private trusted(p: Peer): boolean {
    if (!this.friendIds.has(p.id) || this.removed.has(p.id)) return false;
    const name = this.friendNames.get(p.id);
    return name === undefined || name === p.name;
  }

  // ---------- the device ----------

  /** No scene and no game on the device. */
  private deviceFree(): boolean {
    const d = this.app.device;
    const g = this.app.g;
    return d.overlaid === null && !d.playing && hatched(g.pet) && !g.daycare;
  }

  /** Duels can be answered (no own minigame running, a pet to play with). */
  canDuel(): boolean {
    const g = this.app.g;
    return !this.app.device.playing && hatched(g.pet) && !g.daycare;
  }

  takeDevice(s: GuestScene): void {
    const h = this.hostScene;
    if (h && this.app.device.overlaid === h) {
      h.dispose();
      this.aside.add(h.guest.id);
      this.hostScene = null;
    }
    this.app.device.setOverlay(s);
  }

  // ---------- the room the own pet visits ----------

  /**
   * Joins the room of `host` without showing the own player in it (Visits.visit checks first whether the friend is
   * at home). null: no Realtime, or not signed in.
   */
  private openRoom(host: string): VisitRoom | null {
    const t = this.account && !this.removed.has(host) ? this.opts.transport() : null;
    if (!t || !this.wanted) return null;
    const room: VisitRoom = { host, ch: null, synced: false, failed: false, retryAt: 0, peers: new Map() };
    room.ch = t.open(visitTopic(host), this.account, {
      message: (x) => {
        if (this.room !== room) return;
        const m = parseMsg(x, this.account);
        if (!m || m.from !== host) return;
        if (m.k === 'end') this.visitEnded(host);
        else this.guestScene.message(m);
      },
      presence: (state) => {
        const probe = this.probe?.room === room ? this.probe : null;
        if (this.room !== room && !probe) return;
        const was = this.hostHome(host);
        room.synced = true;
        // the host under its own name only (the friend card's username)
        const name = probe ? probe.friend.username : this.guestScene.hostName(host);
        room.peers = new Map([...peersOf(state)].filter(([id, p]) => id !== host || name === null || p.name === name));
        if (probe) {
          this.endProbe(hostAt(room.peers, host) ? 'home' : 'away');
          return;
        }
        const hp = room.peers.get(host);
        if (hp?.role === 'host') this.guestScene.hostSeen(hp);
        const now = this.hostHome(host);
        if (was !== now) this.guestScene.onlineChanged(now);
        this.emit();
      },
      status: (s) => {
        if (this.probe?.room === room) {
          if (s === 'failed') {
            room.ch = null;
            this.endProbe('error');
          }
          return;
        }
        if (this.room !== room) return;
        if (s === 'failed') {
          const was = this.hostHome(host);
          room.ch = null;
          room.failed = true;
          room.retryAt = Date.now() + RETRY_MS;
          room.peers = new Map();
          if (was) this.guestScene.onlineChanged(false);
          this.emit();
        } else if (s === 'joined') this.metaKey.guest = '';
        this.track();
      },
    });
    return room;
  }

  /**
   * The own pet is in the room of `host` (or on its way there): `room` is the room joined to check that the host is
   * at home; without it (coming back after the page was away) the room is joined again.
   */
  joinVisit(host: string, room: VisitRoom | null = null): void {
    this.leaveVisit();
    this.goneSince = null;
    const r = room?.host === host && room.ch ? room : this.openRoom(host);
    if (!r) {
      // no Realtime (or not wanted now): tried again when the page is back (reopen)
      this.room = { host, ch: null, synced: false, failed: true, retryAt: this.opts.transport() && this.account ? 0 : Infinity, peers: new Map() };
      return;
    }
    this.room = r;
    this.metaKey.guest = '';
    this.track();
  }

  /** The host ended the visit (it removed the friendship): the own pet is home at once. */
  private visitEnded(host: string): void {
    this.removed.set(host, Date.now());
    this.friendIds.delete(host);
    this.friendNames.delete(host);
    this.seen.delete(host);
    if (this.at !== host) return;
    this.guestScene.sendHome(true);
    toast('Der Besuch ist beendet.', 'freunde');
  }

  /** The own pet leaves the room it visits (goes home or on to another friend). */
  leaveVisit(): void {
    const room = this.room;
    if (!room) return;
    this.room = null;
    if (room.ch) {
      room.ch.send(msg(this.account, room.host, { k: 'bye' }));
      room.ch.close();
    }
    this.metaKey.guest = '';
  }

  /** The friend is in its room, as far as this device knows (the visit's games, greetings and gifts go live). */
  hostOnline(id: string): boolean {
    return this.hostHome(id);
  }

  /** The duel version of the host of the room the own pet visits (from its presence; not known: this one's). */
  hostDuelVersion(id: string): number {
    return (this.room?.host === id ? this.room.peers.get(id)?.dv : undefined) ?? DUEL_VERSION;
  }

  sendVisit(b: Body): void {
    const room = this.room;
    if (room?.ch) room.ch.send(msg(this.account, room.host, b));
  }

  // ---------- the own room: guests ----------

  private openOwn(): void {
    const t = this.opts.transport();
    if (!t || !this.account) return;
    const me = this.account;
    const ch = t.open(visitTopic(me), me, {
      message: (x) => {
        if (this.own === ch) this.ownMsg(x);
      },
      presence: (state) => {
        if (this.own === ch) this.ownPresence(state);
      },
      status: (s) => {
        if (this.own !== ch) return;
        if (s === 'failed') {
          this.own = null;
          this.ownFailedAt = Date.now();
          this.ownPresence({});
        } else if (s === 'joined') {
          this.metaKey.host = '';
          this.track();
        }
      },
    });
    this.own = ch;
    this.metaKey.host = '';
    this.track();
  }

  private ownPresence(state: Record<string, unknown[]>): void {
    const now = Date.now();
    this.ownState = state;
    const all = [...peersOf(state)].filter(([id, p]) => id !== this.account && p.role === 'guest');
    // someone not on the friend list yet (a new friend?): ask for the list again (at most every 30 s)
    if (all.some(([id]) => !this.friendIds.has(id) && !this.removed.has(id))) void this.loadFriends();
    // while the own pet is out, nobody is at home to visit
    const next = new Map(this.home ? all.filter(([, p]) => this.trusted(p)) : []);
    for (const [id, p] of next) {
      const was = this.guests.get(id);
      this.guests.set(id, p);
      if (was) {
        this.hostScene?.guestSeen(p);
        continue;
      }
      this.arrived(p, now);
    }
    for (const id of [...this.guests.keys()]) if (!next.has(id)) this.departed(id, now);
  }

  private arrived(p: Peer, now: number): void {
    this.app.noteLiveVisitor(p.name);
    const back = now - (this.left.get(p.id) ?? -Infinity) < BACK_MS;
    this.aside.delete(p.id);
    if (!back) this.notify(`${p.name} ist zu Besuch`);
    if (this.hostScene) {
      if (!back && this.hostScene.guest.id !== p.id) toast(`${p.name} ist mit ${p.pet} zu Besuch!`, 'freunde');
      return;
    }
    if (this.deviceFree()) this.showHost(p, !back);
    else if (!back) toast(`${p.name} ist mit ${p.pet} zu Besuch!`, 'freunde');
  }

  private departed(id: string, now: number): void {
    this.guests.delete(id);
    this.left.set(id, now);
    this.aside.delete(id);
    if (this.hostScene?.guest.id === id && !this.hostScene.leaving) {
      if (this.app.device.overlaid === this.hostScene) this.hostScene.guestLeft();
      else this.dropHost();
    }
  }

  private showHost(p: Peer, announce: boolean): void {
    this.dropHost();
    const s = new HostScene(this, p, announce);
    this.hostScene = s;
    this.app.device.setOverlay(s);
  }

  /** The guest has walked out: the device is the own room again. */
  hostDone(s: HostScene): void {
    if (this.hostScene !== s) return;
    this.hostScene = null;
    if (this.app.device.overlaid === s) this.app.device.setOverlay(null);
  }

  /** The player cares for the own pet: the guest's scene steps aside until the guest does something. */
  hostAside(s: HostScene): void {
    if (this.hostScene !== s) return;
    this.aside.add(s.guest.id);
    this.hostScene = null;
    s.dispose();
    if (this.app.device.overlaid === s) this.app.device.setOverlay(null);
  }

  guestHere(id: string): boolean {
    return !!this.own && this.guests.has(id);
  }

  sendOwn(to: string, b: Body): void {
    this.own?.send(msg(this.account, to, b));
  }

  private ownMsg(x: unknown): void {
    const m = parseMsg(x, this.account);
    // only guests in the room (friends under their own name, see ownPresence); 'end' is the host's word
    if (!m || m.k === 'end' || this.removed.has(m.from)) return;
    const p = this.guests.get(m.from);
    if (!p) return;
    if (m.k === 'bye') {
      this.departed(m.from, Date.now());
      return;
    }
    let s = this.hostScene;
    if (s?.guest.id !== m.from || this.app.device.overlaid !== s) {
      // this guest is not on the device: a greeting, a gift or an invitation brings it back if the device is free
      if ((m.k === 'hallo' || m.k === 'gift' || m.k === 'invite') && (this.deviceFree() || (s && this.app.device.overlaid === s && !s.dueling))) {
        this.aside.delete(m.from);
        this.showHost(p, false);
        s = this.hostScene;
      } else {
        if (m.k === 'hallo') toast(`${p.name} winkt dir zu.`, 'heart');
        else if (m.k === 'gift') {
          toast(`${p.name} schenkt ${this.app.g.pet.name} ${accusative(m.item)}.`, 'gift');
          setTimeout(() => void this.app.poll(), 1500);
        } else if (m.k === 'invite') this.sendOwn(m.from, { k: 'answer', duel: m.duel, yes: false, busy: true });
        else if (m.k !== 'cancel' && m.k !== 'answer') this.sendOwn(m.from, { k: 'cancel', duel: m.duel });
        return;
      }
    }
    s?.message(m);
  }

  // ---------- duel results ----------

  /** Counts a finished duel on the server; coins once per duel id (mailbox). Returns the reward text and a note. */
  async recordDuel(peer: PeerInfo, id: string, o: Outcome): Promise<{ reward: string; note?: string }> {
    this.app.act(A.duelPlayed(this.app.g));
    this.tallies.delete(peer.id);
    const social = this.app.social;
    const account = this.account;
    if (!account || !social) return { reward: '' };
    let paid: boolean;
    try {
      paid = await social.duelResult(peer.id, id, o);
    } catch {
      return { reward: '' };
    }
    if (account !== this.account) return { reward: '' };
    if (!paid) return { reward: '', note: `Heute gibt es für Duelle mit ${peer.name} keine Münzen mehr – nur für ${DUEL_REWARDS_PER_DAY} am Tag.` };
    const ev = this.app.sync.mail({ id: `duel:${id}`, kind: 'duel', coins: DUEL_COINS[o] });
    if (!ev) return { reward: '' };
    // the duel coins are part of the result text (the amount actually credited): no extra "+8 Münzen" message;
    // coins of an achievement reached by them are still announced
    let coins = 0;
    const rest: GameEvent[] = [];
    for (const e of ev) {
      if (e.kind === 'coins' && e.why === 'Duell') coins += e.amount;
      else rest.push(e);
    }
    this.app.act(rest);
    const first = !this.noted;
    this.noted = true;
    return { reward: coins > 0 ? `+${coins} Münzen.` : '', note: first ? `Münzen gibt es für ${DUEL_REWARDS_PER_DAY} Duelle am Tag pro Freundschaft.` : undefined };
  }
}

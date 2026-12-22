/**
 * The handheld: an egg-shaped shell with the LCD, eight printed icons around it and three buttons.
 * A = next (icon / menu entry), B = OK, C = back. Icons and menu rows can also be clicked / tapped directly.
 * Keyboard: ←/→ or 1/2/3 = A/B/C, Enter = B, Escape/Backspace = C.
 */
import { H, Lcd, W } from '../art/lcd.ts';
import { drawClock, drawMenu, drawStatus, lcdText, menuRowAt, STATUS_PAGES, type MenuEntry } from '../art/screens.ts';
import { drawVisit, ANIM_MS, drawBackground, drawPetAt, drawRoom, GROUND, newSceneState, petBounds, petSize, touchEgg, type Anim, type AnimKind, type Look, type PetMood } from '../art/scene.ts';
import { DIRTY_POOP, HUNGRY, ITEM, ITEMS, STAGE_MIN } from '../game/rules.ts';
import { calling, nextNeed, whimText } from '../game/info.ts';
import { hatched } from '../game/sim.ts';
import type { Game, Pet } from '../game/types.ts';
import { GAMES, type MiniGame, type Result } from '../minigames/games.ts';
import { h } from './dom.ts';
import { icon } from './icons.ts';
import { calm, moment } from './motion.ts';
import { MessageLine, type LineState } from './msgline.ts';
import { haptic, sfx } from './sound.ts';
import { Swing } from './swing.ts';
import { BEZEL, type Box, EGG_PATH, ICONS_BOTTOM, ICONS_TOP, KEY_HIT, KEYS, LCD, place, SEAM_PATH, VIEW, WORDMARK } from './shell-geometry.ts';

export interface DeviceHost {
  game(): Game;
  feed(food: string): void;
  clean(): void;
  medicine(): void;
  light(): void;
  scold(): void;
  praise(): void;
  toy(id: string): void;
  /** null = may play, else the reason why not (already shown to the player). */
  startGame(): boolean;
  gameOver(r: Result): void;
}

export type IconId = 'feed' | 'light' | 'play' | 'medicine' | 'clean' | 'status' | 'discipline' | 'call';
export type Key = 'a' | 'b' | 'c';

/**
 * Visits: something else owns the LCD, the keys and the icons for a while – the walk to a friend,
 * the friend's room, the visit menu. The device only forwards input and asks it what to draw and say.
 */
export interface DeviceOverlay {
  /** Every frame, also while the device is hidden (timers of the scene). */
  update(now: number): void;
  /** True = lights off (dark screen, the pixels glow faintly). */
  draw(lcd: Lcd, now: number): boolean;
  /** A key went down. */
  press(k: Key): void;
  /** A key went up again (games that hold a key). */
  release?(k: Key): void;
  /** A tap on the LCD, in LCD pixels. A returned key counts as held until the finger lifts (then `release`). */
  tap(x: number, y: number): Key | void;
  /** A printed icon was tapped. `false`: the overlay stepped aside (setOverlay(null)), the icon does its usual thing. */
  icon(id: IconId): boolean | void;
  /** Icons that are dimmed (no use right now). */
  off(id: IconId): boolean;
  /** The default of the message line. */
  line(): LineState;
  /** A duel runs (nothing may cover the device). */
  readonly dueling?: boolean;
  /** Its line (waiting for an answer, a result) must be seen now: news wait. */
  readonly holds?: boolean;
}
const ICON_ORDER: IconId[] = ['feed', 'light', 'play', 'medicine', 'clean', 'status', 'discipline'];
const ICON_LABEL: Record<IconId, string> = {
  feed: 'Füttern',
  light: 'Licht',
  play: 'Spielen',
  medicine: 'Medizin',
  clean: 'Putzen',
  status: 'Status',
  discipline: 'Erziehen',
  call: 'Ruf',
};
const KEY_INFO: Record<Key, { cap: string; label: string }> = {
  a: { cap: 'Wählen', label: 'Taste A: weiter' },
  b: { cap: 'OK', label: 'Taste B: OK' },
  c: { cap: 'Zurück', label: 'Taste C: zurück' },
};
const IDLE_MS = 125;
const COACH_KEY = 'pixelpet-coach';
/**
 * The first minute: warm the egg, feed the newborn, play with it, and at last the keys. The step follows from the game;
 * `data-coach` on the device makes the part that is meant move.
 */
type CoachStep = 'egg' | 'feed' | 'menu' | 'play' | 'keys';
const COACH_KEYS: LineState = { text: 'Tipp: A wählen · B OK · C zurück', icon: 'info', hint: 'oder ein Symbol antippen' };
/** The hint to play goes by itself after a while. */
const COACH_PLAY_MS = 90_000;
/** Answers of the egg (every third touch says something). */
const EGG_SAYS = ['Klopf, klopf – da bewegt sich etwas!', 'Dein Ei wird schön warm.', 'Von innen klopft es zurück!', 'Es wackelt vor Vorfreude.'];
/** While the pet calls, the device rattles again after this long. */
const CALL_AGAIN_MS = 24_000;
/** Scenes on the LCD that nothing should cover. */
const BIG: AnimKind[] = ['hatch', 'evolve', 'marry'];
/** From here on (ms) the scene shows who it is: news, gauges and icons do not tell before. */
const REVEAL: Partial<Record<AnimKind, number>> = { hatch: 1600, evolve: 2250 };

interface MenuItem extends MenuEntry {
  run: () => void;
}

type Mode =
  | { kind: 'room' }
  | { kind: 'menu'; items: MenuItem[]; index: number }
  | { kind: 'status'; page: number }
  | { kind: 'clock' }
  | { kind: 'game'; game: MiniGame };

/**
 * The one clock for everything that reaches a minigame: frames (rAF time), key presses, taps and the pause.
 * Date.now() can drift from the rAF clock on phones (e.g. after sleep), which would break countdowns and pauses.
 */
const clock = () => performance.timeOrigin + performance.now();

export class Device {
  readonly el: HTMLElement;
  private readonly lcd: Lcd;
  private readonly canvas: HTMLCanvasElement;
  private readonly icons = new Map<IconId, HTMLButtonElement>();
  private readonly keys = new Map<Key, HTMLButtonElement>();
  private readonly keyDownAt = new Map<Key, number>();
  private readonly keyUp = new Map<Key, number>();
  /** Keyboard keys that are down (their key-up counts wherever the focus is by then). */
  private readonly held = new Map<string, Key>();
  /** The message line; placed by the page (under the device, or next to it in landscape). */
  readonly line = new MessageLine();
  /**
   * Keyboard shortcuts (arrows, 1/2/3, Enter, Escape) only while the device is the active view;
   * set by the page navigation (off while a subpage covers the device on phones).
   */
  keysActive = true;
  /** The rules of the running minigame, shown in the message line while it runs. */
  private gameHelp = '';
  /** Try-on from the shop, shown on the LCD where the device is visible next to the shop (wide, landscape). */
  private preview: Partial<Pick<Game, 'hat' | 'bg'>> | null = null;
  private selected = -1;
  /** The selection came from tapping an icon (not from A): it goes once the icon's action is done. */
  private tapped = false;
  private mode: Mode = { kind: 'room' };
  private anim: Anim | null = null;
  private readonly scene = newSceneState();
  private raf = 0;
  private iconState = '';
  private dirty = true;
  private overlay: DeviceOverlay | null = null;
  private readonly swing: Swing;
  private rattledAt = 0;
  private eggTouches = 0;
  /** First start: guidance is on until the player got around once. */
  private coaching = false;
  private coachPlaySince = 0;

  constructor(private readonly host: DeviceHost) {
    this.canvas = h('canvas', { class: 'lcd', role: 'img', 'aria-label': 'Bildschirm des Haustiers' });
    this.lcd = new Lcd(this.canvas, 8);

    const iconRow = (ids: IconId[], pos: string) => {
      const row = h('div', { class: `icon-row ${pos}` });
      for (const id of ids) {
        const b = h('button', { type: 'button', class: 'icon', 'data-icon': id, title: ICON_LABEL[id], 'aria-label': ICON_LABEL[id] });
        b.append(h('span', { class: 'icon-glyph' }, icon(id)), h('span', { class: 'icon-label', text: ICON_LABEL[id] }));
        b.addEventListener('click', () => {
          this.touch();
          this.coachInput(id);
          sfx.key();
          if (this.overlay && this.overlay.icon(id) !== false) return;
          if (id === 'call') {
            this.explainCall();
            return;
          }
          this.selected = ICON_ORDER.indexOf(id);
          this.tapped = true;
          this.paintIcons();
          this.activate(id);
          // a direct action (light, clean, medicine) is done at once; menus keep the icon marked while open
          this.settleTap();
        });
        this.icons.set(id, b);
        row.append(b);
      }
      return row;
    };

    const key = (k: Key) => {
      const info = KEY_INFO[k];
      const b = h('button', { type: 'button', class: `key k${k}`, 'aria-label': info.label, 'aria-keyshortcuts': { a: '1 ArrowLeft', b: '2 ArrowRight Enter', c: '3 Escape' }[k] });
      b.append(h('span', { class: 'key-face', 'aria-hidden': 'true' }, h('span', { class: 'key-letter', text: k.toUpperCase() })));
      let pointer: number | null = null;
      b.addEventListener('pointerdown', (e) => {
        if (e.button !== 0 || pointer !== null) return;
        e.preventDefault();
        pointer = e.pointerId;
        b.setPointerCapture(e.pointerId);
        this.press(k, true);
      });
      const up = (e: PointerEvent) => {
        if (e.pointerId !== pointer) return;
        pointer = null;
        this.press(k, false);
      };
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      b.addEventListener('lostpointercapture', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
      // keyboard activation of the focused button
      b.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
          e.preventDefault();
          e.stopPropagation();
          this.press(k, true);
          this.press(k, false);
        }
      });
      const g = KEYS[k];
      place(b, { x: g.cx - KEY_HIT, y: g.cy - KEY_HIT, w: 2 * KEY_HIT, h: 2 * KEY_HIT });
      // the visible cap is smaller than the touch area
      b.style.setProperty('--cap-inset', `${((KEY_HIT - g.r) / (2 * KEY_HIT)) * 100}%`);
      this.keys.set(k, b);
      return b;
    };

    this.canvas.addEventListener('pointerdown', (e) => this.tap(e));

    const top = iconRow(['feed', 'light', 'play', 'medicine'], 'top');
    const bottom = iconRow(['clean', 'status', 'discipline', 'call'], 'bottom');
    place(top, ICONS_TOP);
    place(bottom, ICONS_BOTTOM);
    const screen = h('div', { class: 'screen-lcd' }, this.canvas);
    place(screen, LCD);
    const mark = h('div', { class: 'wordmark', 'aria-hidden': 'true', text: 'Pixelpet' });
    place(mark, WORDMARK);
    const shell = shellSvg();
    this.el = h(
      'section',
      { class: 'device', 'aria-label': 'Pixelpet-Handheld' },
      shell,
      mark,
      top,
      screen,
      bottom,
      h('div', { class: 'keys', role: 'group', 'aria-label': 'Tasten A, B und C' }, key('a'), key('b'), key('c')),
    );

    this.swing = new Swing(this.el);
    this.pushable(shell);

    try {
      this.coaching = !localStorage.getItem(COACH_KEY);
    } catch {
      /* storage blocked */
    }

    window.addEventListener('keydown', (e) => {
      if (!this.keysActive || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.target instanceof Element && e.target.closest('[role="tablist"], [role="radiogroup"]')) return;
      if (document.querySelector('dialog[open]')) return;
      const map: Record<string, Key> = { ArrowLeft: 'a', ArrowRight: 'b', '1': 'a', '2': 'b', '3': 'c', Escape: 'c', Backspace: 'c' };
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement)) map.Enter = 'b';
      const k = map[e.key];
      if (!k) return;
      e.preventDefault();
      if (e.repeat || this.held.has(e.key)) return;
      this.held.set(e.key, k);
      this.press(k, true);
    });
    const letGo = (key: string) => {
      const k = this.held.get(key);
      if (!k || !this.held.delete(key)) return;
      this.press(k, false);
    };
    window.addEventListener('keyup', (e) => letGo(e.key));
    window.addEventListener('blur', () => [...this.held.keys()].forEach(letGo));

    // in sight again (back from a section) or another size: painted before the browser shows it, never the old picture
    new ResizeObserver(() => {
      if (!this.raf || this.el.offsetWidth === 0) return;
      this.swing.settle();
      // (games and visits are drawn every frame anyway, by the clock of the frames)
      if (!this.playing && !this.overlay) this.draw(clock());
    }).observe(screen);
  }

  /**
   * Redraws every frame only while a game or an animation runs (or right after input);
   * otherwise at a calm ~8 fps, which is plenty for the idle room. Nothing while the tab is hidden.
   */
  start(): void {
    let last = 0;
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      if (document.hidden) return;
      const now = performance.timeOrigin + t;
      this.syncPause(now);
      const busy = (this.mode.kind === 'game' && this.el.offsetWidth > 0) || this.anim !== null || (this.overlay !== null && this.el.offsetWidth > 0);
      if (!busy && !this.dirty && now - last < IDLE_MS) return;
      last = now;
      this.dirty = false;
      this.draw(now);
    };
    this.raf = requestAnimationFrame(loop);
    // a game must not run on while the tab is in the background
    document.addEventListener('visibilitychange', () => this.syncPause(clock()));
  }

  /**
   * A minigame only runs while the player can see and play it: it pauses behind a subpage (phones),
   * in a background tab or under a dialog, and continues with a short 3-2-1 afterwards.
   */
  private syncPause(now: number): void {
    const m = this.mode;
    if (m.kind !== 'game') return;
    const hold = !this.keysActive || document.hidden || this.el.offsetWidth === 0 || document.querySelector('dialog[open]') !== null;
    if (hold) {
      if (!m.game.paused) this.touch();
      m.game.pause(now);
    } else if (m.game.paused) m.game.resume(now);
  }

  /** Redraw on the next frame (input, new message, new animation). */
  private touch(): void {
    this.dirty = true;
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  /** Short feedback of the device in the message line (replaced by the next one, back to the default after a few seconds). */
  say(text: string): void {
    this.touch();
    this.line.post(text, 'say');
  }

  animate(kind: AnimKind, item?: string, extra: Pick<Anim, 'look' | 'partner' | 'gain' | 'learned' | 'poop' | 'from'> = {}): void {
    this.anim = { kind, start: clock(), item, ...extra };
    // the big scenes are seen: nothing else on the LCD (a running game ends first, see draw)
    if (BIG.includes(kind) && !this.playing) this.mode = { kind: 'room' };
    this.holdNews();
  }

  /** News never cover the rules of a running minigame or a duel and never run ahead of a big scene: they show afterwards. */
  private holdNews(): void {
    this.line.setHold(this.mode.kind === 'game' || this.secret || (!!this.overlay?.holds && this.el.offsetWidth > 0));
  }

  private get secret(): boolean {
    return this.untilReveal > 0;
  }
  private get untilReveal(): number {
    const a = this.anim;
    return a ? (REVEAL[a.kind] ?? 0) - (clock() - a.start) : 0;
  }

  /**
   * Whatever would tell the end of a big scene (its coins, a number at "Mehr") waits for it. True if nothing has to wait;
   * else `run` is called when the scene has shown who it is (which starts later if a game has to end first).
   */
  told(run: () => void): boolean {
    const ms = this.untilReveal;
    if (ms <= 0) return true;
    setTimeout(() => this.told(run) && run(), ms);
    return false;
  }

  /** A game, a duel or a big scene is on the LCD: nothing else should ask for attention now. */
  get busy(): boolean {
    return this.playing || !!this.overlay?.dueling || this.bigScene;
  }

  private get bigScene(): boolean {
    return this.anim !== null && BIG.includes(this.anim.kind);
  }

  /** The first minute's guidance waits for the player to feed the newborn. */
  get guiding(): boolean {
    const step = this.coachStep(this.host.game());
    return step === 'feed' || step === 'menu';
  }

  /** Something gives the whole device a push (degrees per second). */
  push(v: number): void {
    this.swing.push(v);
  }

  /** The pet calls: the device rattles on its chain. */
  call(): void {
    this.rattledAt = clock();
    this.swing.shake();
  }

  /** Show a hat / background on the LCD without wearing it (null: the real look again). */
  setPreview(p: Partial<Pick<Game, 'hat' | 'bg'>> | null): void {
    this.preview = p;
    this.touch();
  }

  get playing(): boolean {
    return this.mode.kind === 'game';
  }

  /** Back to the room (e.g. the pet fell asleep or a new save was loaded). */
  reset(): void {
    this.touch();
    this.mode = { kind: 'room' };
    this.anim = null;
  }

  /** Hands the LCD, keys and icons to `o` (null: the device is the pet's own again). */
  setOverlay(o: DeviceOverlay | null): void {
    if (!o && this.overlay)
      for (const [id, b] of this.icons) {
        b.classList.remove('off');
        b.setAttribute('aria-label', ICON_LABEL[id]);
      }
    this.overlay = o;
    this.mode = { kind: 'room' };
    this.anim = null;
    this.selected = -1;
    this.tapped = false;
    this.iconState = '';
    this.paintIcons();
    this.touch();
  }

  get overlaid(): DeviceOverlay | null {
    return this.overlay;
  }

  /** Where the pet stands in its room (centre x in LCD pixels), and puts it there. */
  get petX(): number {
    return this.scene.x;
  }
  set petX(x: number) {
    const s = this.scene;
    s.x = s.from = s.to = x;
    s.t0 = s.t1 = 0;
    s.nextMove = clock() + 1500;
  }

  // ---------- input ----------

  /** Pressed look of a key (min. 110 ms, so quick taps and keyboard presses are visible too). */
  private showKey(k: Key, down: boolean): void {
    const b = this.keys.get(k);
    if (!b) return;
    clearTimeout(this.keyUp.get(k));
    if (down) {
      this.keyDownAt.set(k, performance.now());
      b.classList.add('pressed');
      return;
    }
    const wait = Math.max(0, 110 - (performance.now() - (this.keyDownAt.get(k) ?? 0)));
    this.keyUp.set(k, window.setTimeout(() => b.classList.remove('pressed'), wait));
  }

  /** The plastic body can be pushed with a tap or pulled aside; keys, icons and the LCD do their own thing. */
  private pushable(shell: SVGElement): void {
    let id: number | null = null;
    let x0 = 0;
    let far = 1;
    let pulled = false;
    shell.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || id !== null) return;
      id = e.pointerId;
      x0 = e.clientX;
      far = Math.max(120, e.clientY - this.el.parentElement!.getBoundingClientRect().top);
      pulled = false;
      shell.setPointerCapture(id);
    });
    shell.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      const dx = e.clientX - x0;
      if (!pulled && Math.abs(dx) < 5) return;
      pulled = true;
      this.swing.hold((-Math.atan(dx / far) * 180) / Math.PI);
    });
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      id = null;
      if (pulled) this.swing.hold(null);
      else {
        // a tap on the left pushes it to the right, and the other way round
        const r = this.el.getBoundingClientRect();
        const side = (x0 - (r.left + r.width / 2)) / (r.width / 2);
        this.swing.push(side < 0 ? -10 + side * 4 : 10 + side * 4);
      }
      haptic(12);
      moment('nudge');
      this.nudged();
    };
    shell.addEventListener('pointerup', up);
    shell.addEventListener('pointercancel', up);
    // (also when the device goes out of sight in the middle of it)
    shell.addEventListener('lostpointercapture', up);
  }

  /** Whoever is inside feels it: the egg wobbles, the pet hops. No effect on its values. */
  private nudged(): void {
    if (this.overlay || this.mode.kind !== 'room' || this.anim) return;
    const g = this.host.game();
    const p = g.pet;
    this.touch();
    if (g.daycare) return;
    if (p.stage === 'egg') {
      touchEgg(this.scene, clock());
      const n = this.eggTouches++;
      if (n % 3 === 0) this.say(EGG_SAYS[(n / 3) % EGG_SAYS.length]);
    } else if (hatched(p) && p.lightsOn && !p.asleep && !p.sick) this.animate('poke');
  }

  /** The first minute: using what is meant (or, at its end, anything) finishes the guidance. */
  private coachInput(id: IconId | null): void {
    if (!this.coaching) return;
    const step = this.coachStep(this.host.game());
    if (step === 'keys' || (step === 'play' && id === 'play')) this.coachDone();
  }

  private coachStep(g: Game): CoachStep | null {
    if (!this.coaching) return null;
    const p = g.pet;
    if (g.daycare || p.stage === 'gone') return null;
    if (p.stage === 'egg') return 'egg';
    if (this.bigScene) return null;
    if (this.mode.kind === 'menu') return 'menu';
    if (this.mode.kind !== 'room' || this.overlay) return null;
    if (!p.asleep && p.hunger <= HUNGRY) return 'feed';
    if (calling(g)) return null;
    if (p.stage === 'baby' && !g.stats.gamesPlayed) {
      this.coachPlaySince ||= Date.now();
      if (Date.now() - this.coachPlaySince < COACH_PLAY_MS) return 'play';
    }
    return 'keys';
  }

  private coachDone(): void {
    this.coaching = false;
    try {
      localStorage.setItem(COACH_KEY, '1');
    } catch {
      /* ignore */
    }
  }

  private press(k: Key, down: boolean): void {
    this.touch();
    if (down) this.coachInput(null);
    this.showKey(k, down);
    sfx.key(down);
    // the thumb gives the toy a tiny push (not in games, where keys are hammered)
    if (down && !this.playing && !this.overlay) this.swing.push({ a: -2.2, b: 1.2, c: 2.2 }[k]);
    if (this.overlay) {
      if (!down) {
        this.overlay.release?.(k);
        return;
      }
      this.overlay.press(k);
      return;
    }
    const m = this.mode;
    if (m.kind === 'game') {
      if (k === 'c') {
        if (!down) return;
        // on the result screen C takes the result (coins, mood) instead of throwing it away
        if (m.game.over) {
          m.game.press('b', true, clock() + 1000);
          m.game.press('b', false, clock() + 1000);
          this.checkGame();
          if (this.mode.kind !== 'game') return;
        }
        this.mode = { kind: 'room' };
        return;
      }
      m.game.press(k, down, clock());
      this.checkGame();
      return;
    }
    if (!down) return;
    if (m.kind === 'menu') {
      if (k === 'a') m.index = (m.index + 1) % m.items.length;
      else if (k === 'b') {
        const item = m.items[m.index];
        this.mode = { kind: 'room' };
        item.run();
      } else this.mode = { kind: 'room' };
      return;
    }
    if (m.kind === 'clock') {
      this.mode = { kind: 'room' };
      return;
    }
    if (m.kind === 'status') {
      if (k === 'c') this.mode = { kind: 'room' };
      else m.page = (m.page + 1) % STATUS_PAGES;
      return;
    }
    // room
    if (k === 'a') {
      // navigating with A from here on: the selection stays (with its key hint)
      this.tapped = false;
      this.selected = (this.selected + 1) % ICON_ORDER.length;
      this.paintIcons();
      // the message line shows "<icon>: B bestätigt" right away (older device chatter makes room)
      this.line.dropSay();
    } else if (k === 'b') {
      if (this.selected >= 0) this.activate(ICON_ORDER[this.selected]);
      else if (this.host.game().pet.stage === 'egg') this.nudged(); // the hand on the egg, for the keyboard
      else {
        // nothing chosen yet: start with the first icon
        this.selected = 0;
        this.paintIcons();
        this.line.dropSay();
      }
    } else if (this.selected >= 0) {
      this.selected = -1;
      this.paintIcons();
    } else this.mode = { kind: 'clock' };
  }

  private tap(e: PointerEvent): void {
    this.touch();
    // (offsetX / Y: right also while the device swings)
    const x = (e.offsetX / this.canvas.clientWidth) * W;
    const y = (e.offsetY / this.canvas.clientHeight) * H;
    if (this.overlay) {
      const o = this.overlay;
      const k = o.tap(x, y);
      if (k) {
        const up = (ev: PointerEvent) => {
          if (ev.pointerId !== e.pointerId) return;
          o.release?.(k);
          window.removeEventListener('pointerup', up);
          window.removeEventListener('pointercancel', up);
        };
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
      }
      return;
    }
    const m = this.mode;
    if (m.kind === 'game') {
      const k = x < W / 2 ? 'a' : 'b';
      m.game.press(k, true, clock());
      const up = (ev: PointerEvent) => {
        if (ev.pointerId !== e.pointerId) return;
        m.game.press(k, false, clock());
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
      this.checkGame();
    } else if (m.kind === 'menu') {
      const row = menuRowAt(y, m.index, m.items.length);
      if (row >= 0) {
        sfx.key();
        this.mode = { kind: 'room' };
        m.items[row].run();
      }
    } else if (m.kind === 'status') {
      sfx.key();
      m.page = (m.page + 1) % STATUS_PAGES;
    } else if (m.kind === 'clock') this.mode = { kind: 'room' };
    else {
      haptic();
      this.nudged();
    }
  }

  private checkGame(): void {
    const m = this.mode;
    if (m.kind === 'game' && m.game.result) {
      const r = m.game.result;
      this.mode = { kind: 'room' };
      // the result's own messages may show at once, in their order
      this.holdNews();
      this.host.gameOver(r);
    }
  }

  private activate(id: IconId): void {
    const g = this.host.game();
    // (what was said before does not belong to what opens now)
    this.line.dropSay();
    switch (id) {
      case 'feed': {
        const items: MenuItem[] = [
          { label: 'MAHLZEIT', icon: 'meal', run: () => this.host.feed('meal') },
          { label: 'SNACK', icon: 'snack', run: () => this.host.feed('snack') },
        ];
        for (const [food, n] of Object.entries(g.inventory)) {
          if (n > 0 && ITEM[food]) items.push({ label: `${lcdText(ITEM[food].name, 6)} ${n}`, icon: food, run: () => this.host.feed(food) });
        }
        this.mode = { kind: 'menu', items, index: 0 };
        break;
      }
      case 'play': {
        if (!this.host.startGame()) return;
        const items: MenuItem[] = GAMES.map((info) => ({
          label: info.lcd,
          run: () => {
            if (!this.host.startGame()) return;
            this.gameHelp = info.help;
            this.line.dropSays();
            this.line.setHold(true);
            this.mode = { kind: 'game', game: info.create(clock()) };
          },
        }));
        for (const toy of g.owned.filter((o) => ITEM[o]?.kind === 'toy')) items.push({ label: lcdText(ITEM[toy].name), run: () => this.host.toy(toy) });
        this.mode = { kind: 'menu', items, index: 0 };
        break;
      }
      case 'discipline':
        this.mode = {
          kind: 'menu',
          index: 0,
          items: [
            { label: 'SCHIMPFEN', run: () => this.host.scold() },
            { label: 'LOBEN', run: () => this.host.praise() },
          ],
        };
        break;
      case 'status':
        this.mode = { kind: 'status', page: 0 };
        break;
      case 'light':
        this.host.light();
        break;
      case 'medicine':
        this.host.medicine();
        break;
      case 'clean':
        this.host.clean();
        break;
    }
  }

  private explainCall(): void {
    const p = this.host.game().pet;
    if (!hatched(p)) this.say('Gerade ruft niemand.');
    else if (p.asleep && p.lightsOn) this.say(`${p.name} schläft – mach das Licht aus.`);
    else if (p.hunger <= 0) this.say(`${p.name} hat Hunger!`);
    else if (p.poop >= DIRTY_POOP) this.say('Hier muss dringend geputzt werden.');
    else if (p.happy <= 0) this.say(`${p.name} ist traurig und möchte spielen.`);
    else if (p.whim) this.say(whimText(p.name));
    else if (p.sick) this.say(`${p.name} ist krank – Medizin geben.`);
    else this.say('Gerade ruft niemand.');
  }

  /** After a tapped icon's action (back in the room): no selection, so the line shows the pet's need again. */
  private settleTap(): void {
    if (!this.tapped || this.mode.kind !== 'room') return;
    this.tapped = false;
    this.selected = -1;
    this.paintIcons();
  }

  private paintIcons(): void {
    ICON_ORDER.forEach((id, i) => {
      const b = this.icons.get(id)!;
      b.classList.toggle('selected', i === this.selected);
      b.setAttribute('aria-pressed', String(i === this.selected));
    });
  }

  /** "Active" icons hint at what the pet needs right now; the call icon pulses while it calls. */
  private paintState(g: Game): void {
    const o = this.overlay;
    if (o) {
      const offs = [...this.icons.keys()].filter((id) => o.off(id));
      const key = `overlay:${offs.join()}`;
      if (key === this.iconState) return;
      this.iconState = key;
      for (const [id, b] of this.icons) {
        const off = offs.includes(id);
        b.classList.remove('active', 'on', 'idle');
        b.classList.toggle('off', off);
        b.setAttribute('aria-label', off ? `${ICON_LABEL[id]} (geht gerade nicht)` : ICON_LABEL[id]);
      }
      return;
    }
    const p = g.pet;
    const live = hatched(p) && !g.daycare;
    const awake = live && !p.asleep;
    const on: Partial<Record<IconId, boolean>> = {
      feed: awake && p.hunger <= HUNGRY,
      light: live && p.asleep === p.lightsOn,
      play: awake && p.happy <= 25,
      medicine: live && p.sick > 0,
      clean: live && p.poop > 0,
      discipline: awake && !!p.whim,
      call: calling(g),
    };
    // nothing to do there right now: the picture steps back (the button still says why)
    const idle: Partial<Record<IconId, boolean>> = {
      feed: !awake || p.hunger >= 100,
      light: !live,
      play: !awake || p.sick > 0,
      medicine: !live || !p.sick,
      clean: !live || !p.poop,
      discipline: !awake,
      call: !on.call,
    };
    const key = [...this.icons.keys()].map((id) => (on[id] ? '!' : idle[id] ? '-' : '.')).join('');
    if (key === this.iconState) return;
    this.iconState = key;
    for (const [id, b] of this.icons) {
      b.classList.toggle('active', !!on[id]);
      b.classList.toggle('idle', !!idle[id] && !on[id]);
      b.setAttribute('aria-label', on[id] ? (id === 'call' ? 'Ruf: dein Haustier braucht etwas' : `${ICON_LABEL[id]} (braucht dein Haustier jetzt)`) : idle[id] && id !== 'call' ? `${ICON_LABEL[id]} (gerade nicht nötig)` : ICON_LABEL[id]);
    }
    this.icons.get('call')!.classList.toggle('on', !!on.call);
  }

  // ---------- drawing ----------

  private look(g: Game): Look {
    return { form: g.pet.form, hat: g.hat, bg: g.bg, senior: g.pet.stage === 'senior' };
  }

  private draw(now: number): void {
    this.holdNews();
    this.settleTap();
    const g = this.host.game();
    const lcd = this.lcd;
    const m = this.mode;
    let dark = false;
    const inEgg = this.secret && this.anim?.kind === 'hatch';
    if (!inEgg) this.line.meters.update(g);
    if (this.anim) {
      // a big scene waits for the end of a game
      if (m.kind === 'game' && this.bigScene) this.anim.start = now;
      else if (now - this.anim.start > ANIM_MS[this.anim.kind]) this.anim = null;
    }
    const coach = this.coachStep(g) ?? undefined;
    if (this.el.dataset.coach !== coach) {
      if (coach) this.el.dataset.coach = coach;
      else delete this.el.dataset.coach;
    }
    if (m.kind === 'room' && !this.overlay && !calm() && now - this.rattledAt > CALL_AGAIN_MS && calling(g)) this.call();
    // hidden behind a subpage (phones): only the message line and the icons keep up (a running game is paused)
    // (update may hand the device back: its walk home is over)
    this.overlay?.update(now);
    if (this.overlay) {
      if (this.el.offsetWidth > 0) {
        lcd.flush(this.overlay.draw(lcd, now));
      }
      this.paintState(g);
      this.line.setDevice(this.overlay.line());
      return;
    }
    if (this.el.offsetWidth === 0) {
      this.paintState(g);
      this.line.setDevice(this.lineState(g, true));
      return;
    }

    if (m.kind === 'menu') {
      drawMenu(lcd, m.items, m.index, now);
    } else if (m.kind === 'status') {
      drawStatus(lcd, g, m.page, now);
    } else if (m.kind === 'clock') {
      drawClock(lcd, now);
    } else if (m.kind === 'game') {
      m.game.frame(lcd, now, this.look(g));
      this.checkGame();
    } else {
      dark = drawRoom(lcd, this.preview ? { ...g, ...this.preview } : g, this.scene, this.anim, now).dark;
    }
    lcd.flush(dark);
    if (inEgg) this.line.setDevice({ text: 'Dein Ei schlüpft!', icon: 'heart' });
    else {
      this.paintState(g);
      this.line.setDevice(this.lineState(g));
    }
  }

  /** The default of the message line: first-start tip, controls of the current screen, or what the pet needs. */
  private lineState(g: Game, hidden = false): LineState {
    const m = this.mode;
    // behind a subpage the keys are out of sight: only what the pet needs
    if (hidden) return m.kind === 'game' ? { text: 'Spiel pausiert', icon: 'play', hint: 'geht beim Gerät weiter' } : this.needState(g);
    const coach = this.coachState(g);
    if (coach) return coach;
    if (m.kind === 'game') return m.game.paused ? { text: 'Spiel pausiert', icon: 'play', hint: 'C: Ende' } : { text: this.gameHelp || 'Minispiel', icon: 'play', hint: 'C: Ende' };
    if (m.kind === 'menu') return { text: 'A: weiter · B: OK', icon: 'info', hint: 'C: zurück' };
    if (m.kind === 'status') return { text: 'A oder B: blättern', icon: 'status', hint: 'C: zurück' };
    if (m.kind === 'clock') return { text: 'Die Uhr', icon: 'info', hint: 'C: zurück' };
    const call = calling(g);
    if (this.selected >= 0 && !call) {
      const id = ICON_ORDER[this.selected];
      return { text: `${ICON_LABEL[id]}: B bestätigt`, icon: id, hint: 'C: zurück' };
    }
    return this.needState(g, true);
  }

  /** What the guidance says now (null: nothing, the usual line). */
  private coachState(g: Game): LineState | null {
    const name = g.pet.name;
    switch (this.coachStep(g)) {
      case 'feed':
        return { text: `${name} hat Hunger – tippe auf „Füttern“.`, icon: 'feed' };
      case 'menu':
        return { text: 'A wählt aus, B nimmt es.', icon: 'info', hint: 'oder antippen' };
      case 'play':
        return { text: `${name} will spielen – tippe auf „Spielen“.`, icon: 'play', hint: 'bringt Münzen' };
      case 'keys':
        return this.selected < 0 ? COACH_KEYS : null;
      default:
        return null;
    }
  }

  private needState(g: Game, keys = false): LineState {
    const call = calling(g);
    const need = g.pet.stage === 'egg' && !g.daycare ? eggText(g.pet) : nextNeed(g.pet, g);
    if (g.pet.stage === 'egg' && !g.daycare && keys) return { text: need, icon: 'heart', hint: 'Antippen wärmt es' };
    const fine = !call && hatched(g.pet) && !g.daycare && need.endsWith('rundum zufrieden.');
    return { text: need, icon: call ? 'call' : fine ? 'heart' : 'info', hint: fine && keys ? 'C: Uhr' : undefined };
  }
}

/** The egg: roughly when it hatches (the game counts whole minutes). */
function eggText(p: Pet): string {
  const min = Math.max(0, (STAGE_MIN.egg ?? 0) - p.stageMin);
  if (min <= 0) return 'Dein Ei schlüpft gleich!';
  return `Dein Ei schlüpft in etwa ${min === 1 ? 'einer Minute' : `${min} Minuten`}.`;
}

interface MiniEntry {
  canvas: HTMLCanvasElement;
  draw: (now: number) => void;
  seen: boolean;
}
const minis = new Set<MiniEntry>();
let miniRaf = 0;
let miniLast = 0;

/** One shared, throttled (~8 fps) loop for all mini LCDs; draws only connected, visible ones and drops removed ones. */
function miniLoop(t: number): void {
  miniRaf = minis.size ? requestAnimationFrame(miniLoop) : 0;
  if (document.hidden || t - miniLast < IDLE_MS) return;
  miniLast = t;
  const now = performance.timeOrigin + t;
  const vh = window.innerHeight;
  for (const m of minis) {
    if (!m.canvas.isConnected) {
      if (m.seen) minis.delete(m);
      continue;
    }
    m.seen = true;
    const r = m.canvas.getBoundingClientRect();
    if (r.bottom < 0 || r.top > vh || r.width === 0) continue;
    m.draw(now);
  }
}

/** A small, animated LCD of another pet (visits, friends list). */
export function miniLcd(look: Look, scale = 4, mood: PetMood = {}): { el: HTMLElement; stop: () => void } {
  const canvas = h('canvas', { class: 'lcd mini', role: 'img', 'aria-label': 'Haustier' });
  const el = h('div', { class: 'mini-screen' }, canvas);
  const lcd = new Lcd(canvas, scale);
  const st = newSceneState();
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let drawn = false;
  const draw = (now: number) => {
    if (still && drawn) return;
    drawn = true;
    lcd.flush(drawVisit(lcd, look, st, now, mood));
  };
  draw(Date.now());
  const entry: MiniEntry = { canvas, draw, seen: false };
  minis.add(entry);
  if (!miniRaf) miniRaf = requestAnimationFrame(miniLoop);
  return { el, stop: () => minis.delete(entry) };
}

/**
 * A close-up of the own pet (subpage header on phones, try-on in the shop): a crop of the LCD around the pet,
 * background included, drawn at a whole-number scale so hats stay readable. Shares the throttled loop.
 */
export function closeUp(getLook: () => Look, targetH = 96): { el: HTMLElement; canvas: HTMLCanvasElement; refresh: () => void } {
  const canvas = h('canvas', { class: 'lcd mini', role: 'img', 'aria-label': 'Dein Haustier' });
  const el = h('div', { class: 'mini-screen live closeup' }, canvas);
  const full = new Lcd(document.createElement('canvas'), 1);
  const mask = new Lcd(document.createElement('canvas'), 1);
  let out: Lcd | null = null;
  let dims = '';
  const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastKey = '';
  const draw = (now: number) => {
    const look = getLook();
    const frame = still ? 'idle0' : now % 4200 < 160 ? 'blink' : Math.floor(now / 700) % 2 ? 'idle1' : 'idle0';
    const key = `${look.form}|${look.hat}|${look.bg}|${look.senior}|${frame}|${look.bg && !still ? Math.floor(now / 250) : ''}`;
    if (key === lastKey) return;
    lastKey = key;
    // the crop: the pet with a little room around it, 4:3, at least a third of the screen; its size depends on the
    // form only (the tallest hat), so the header does not jump while hats are tried on
    const ch = cropRows(look);
    const cw = Math.min(W, Math.round((ch * 4) / 3));
    if (dims !== `${cw}x${ch}`) {
      dims = `${cw}x${ch}`;
      // a whole number of screen pixels per LCD pixel, close to the wanted height
      let css = Math.max(2, Math.ceil(targetH / ch));
      if (css > 2 && ch * css > targetH * 1.3) css--;
      const dpr = Math.min(3, Math.max(1, Math.ceil(window.devicePixelRatio || 1)));
      out = new Lcd(canvas, css * dpr, cw, ch);
      canvas.style.width = `${cw * css}px`;
      canvas.style.height = `${ch * css}px`;
    }
    full.clear();
    const cx = W / 2;
    // a chosen background shows (that is what is tried on), kept off the pet by a 1 px gap; the plain room is left out
    if (look.bg) {
      drawBackground(full, look.bg, still ? 0 : now);
      mask.clear();
      drawPetAt(mask, look, cx, GROUND, frame, false);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++)
          if (mask.get(x - 1, y) || mask.get(x + 1, y) || mask.get(x, y - 1) || mask.get(x, y + 1) || mask.get(x, y)) full.px(x, y, 0);
    }
    const sw = Math.round(petSize(look.form).w * 0.7);
    for (let i = 0; i < sw; i++) full.px(Math.round(cx - sw / 2) + i, GROUND + 1, 2);
    drawPetAt(full, look, cx, GROUND, frame, false);
    const x0 = Math.round(cx - cw / 2);
    const y0 = Math.max(0, Math.min(H - ch, GROUND + 3 - ch));
    const o = out!;
    o.clear();
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) o.px(x, y, full.get(x0 + x, y0 + y));
    o.flush(false);
  };
  draw(Date.now());
  minis.add({ canvas, draw, seen: false });
  if (!miniRaf) miniRaf = requestAnimationFrame(miniLoop);
  return {
    el,
    canvas,
    refresh: () => {
      lastKey = '';
      draw(Date.now());
    },
  };
}

const cropCache = new Map<string, number>();
/** Rows of the close-up for a form: the tallest look with any hat, plus room. */
function cropRows(look: Look): number {
  const key = `${look.form}|${look.senior}`;
  let rows = cropCache.get(key);
  if (rows === undefined) {
    const hats = [null, ...ITEMS.filter((i) => i.kind === 'hat').map((i) => i.id)];
    const tallest = Math.max(...hats.map((hat) => petBounds({ ...look, hat, bg: null }, 'idle0').h));
    rows = Math.min(H, Math.max(20, tallest + 7));
    cropCache.set(key, rows);
  }
  return rows;
}

const NS = 'http://www.w3.org/2000/svg';
function svgEl(tag: string, attrs: Record<string, string | number>, ...kids: SVGElement[]): SVGElement {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  e.append(...kids);
  return e;
}

/**
 * The shell, flat-shaded with the room's light (upper left): side wall, face, light edge, shadow plane; the
 * two-coloured plate with the LCD, the key wells, and the ball chain it hangs from. Its shadow lies on the wall
 * behind it. Colours: src/styles/device.css.
 */
function shellSvg(): SVGElement {
  const path = (d: string, cls: string, extra: Record<string, string | number> = {}) => svgEl('path', { d, class: cls, ...extra });
  const box = (b: Box, grow: number, rx: number, cls: string, extra: Record<string, string | number> = {}) =>
    svgEl('rect', { x: b.x - grow, y: b.y - grow, width: b.w + 2 * grow, height: b.h + 2 * grow, rx, class: cls, ...extra });
  const clip = (id: string, ...kids: SVGElement[]) => svgEl('clipPath', { id }, ...kids);
  // everything but the shifted outline: clipped to the outline this leaves a clean shadow plane on one side
  const around = 'M-60 -60H160V200H-60Z';
  const chain = (cls: string) => svgEl('line', { x1: 50, y1: -5.5, x2: 50, y2: -400, class: cls });
  const ks = (['a', 'b', 'c'] as const).flatMap((k) => {
    const { cx, cy, r } = KEYS[k];
    return [svgEl('circle', { cx: cx + 0.5, cy: cy + 1.3, r: r + 1.5, class: 'well-light' }), svgEl('circle', { cx, cy: cy + 0.7, r: r + 1.5, class: 'well' })];
  });
  return svgEl(
    'svg',
    { class: 'shell-svg', viewBox: `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`, 'aria-hidden': 'true', focusable: 'false' },
    svgEl('defs', {}, clip('pp-egg', svgEl('path', { d: EGG_PATH })), clip('pp-plate', box(BEZEL, 2, 8, ''))),
    // on the wall
    svgEl('g', { class: 'wall-shadow', transform: 'translate(7 8)' }, chain('chain'), svgEl('circle', { cx: 50, cy: 0, r: 5, class: 'ring' }), path(EGG_PATH, 'cast')),
    // chain, ring, lug
    chain('chain'),
    chain('chain-shine'),
    svgEl('circle', { cx: 50, cy: 0, r: 5, class: 'ring' }),
    path('M46.2 -3.2A5 5 0 0 1 51.5 -4.8', 'ring-shine'),
    path('M43 12V6.5A4 4 0 0 1 47 2.500H53A4 4 0 0 1 57 6.500V12Z', 'side'),
    path('M43 12V6.5A4 4 0 0 1 47 2.500H52A4 4 0 0 1 55.600 6.500V12Z', 'face'),
    svgEl('circle', { cx: 50, cy: 0, r: 5, class: 'ring', 'stroke-dasharray': '9 40', 'stroke-dashoffset': -3.4 }),
    // body
    path(EGG_PATH, 'side', { transform: 'translate(.7 1.900)' }),
    path(EGG_PATH, 'face'),
    svgEl(
      'g',
      { 'clip-path': 'url(#pp-egg)' },
      path(`${around}${EGG_PATH}`, 'shade', { transform: 'translate(-5.500 -4.500)', 'fill-rule': 'evenodd' }),
      path(`${around}${EGG_PATH}`, 'edge-light', { transform: 'translate(1.100 1.300)', 'fill-rule': 'evenodd' }),
    ),
    path(SEAM_PATH, 'seam'),
    // plate and LCD
    box(BEZEL, 2, 8, 'plate-side', { transform: 'translate(.5 1.100)' }),
    box(BEZEL, 2, 8, 'plate'),
    svgEl('g', { 'clip-path': 'url(#pp-plate)' }, path(`M${BEZEL.x + BEZEL.w - 6} 20H120V120H${BEZEL.x + 34}Z`, 'plate-shade')),
    box(BEZEL, 0, 5, 'bezel'),
    // (both reach a little under the LCD, or a hairline of the bezel shines through between them)
    path(`M${LCD.x - 1.2} ${LCD.y + LCD.h + 1.2}V${LCD.y - 1.2}H${LCD.x + LCD.w + 1.2}l-1.7 1.7H${LCD.x + 0.5}V${LCD.y + LCD.h - 0.5}Z`, 'bezel-dark'),
    path(`M${LCD.x - 1.2} ${LCD.y + LCD.h + 1.2}H${LCD.x + LCD.w + 1.2}V${LCD.y - 1.2}l-1.7 1.7V${LCD.y + LCD.h - 0.5}H${LCD.x + 0.5}Z`, 'bezel-light'),
    ...ks,
  );
}

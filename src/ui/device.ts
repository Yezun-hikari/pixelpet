/**
 * The handheld: an egg-shaped shell with the LCD, eight printed icons around it and three buttons.
 * A = next (icon / menu entry), B = OK, C = back. Icons and menu rows can also be clicked / tapped directly.
 * Keyboard: ←/→ or 1/2/3 = A/B/C, Enter = B, Escape/Backspace = C.
 */
import { H, Lcd, W } from '../art/lcd.ts';
import { drawClock, drawMenu, drawStatus, lcdText, menuRowAt, STATUS_PAGES, type MenuEntry } from '../art/screens.ts';
import { drawVisit, ANIM_MS, drawBackground, drawPetAt, drawRoom, GROUND, newSceneState, petBounds, petSize, type Anim, type AnimKind, type Look, type PetMood } from '../art/scene.ts';
import { FOOD, TOY } from '../art/sprites.ts';
import { DIRTY_POOP, HUNGRY, ITEM, ITEMS, STAGE_MIN } from '../game/rules.ts';
import { calling, nextNeed, whimText } from '../game/info.ts';
import { hatched } from '../game/sim.ts';
import type { Game, Pet } from '../game/types.ts';
import { GAMES, type MiniGame, type Result } from '../minigames/games.ts';
import { h } from './dom.ts';
import { icon, type IconName } from './icons.ts';
import { MessageLine, type LineState } from './msgline.ts';
import { haptic, sfx } from './sound.ts';
import { spriteFigure, svgEl, wordmark } from './print.ts';
import { BEZEL, EGG_PATH, ICONS_BOTTOM, ICONS_TOP, KEY_HIT, KEYS, LCD, place, PLATE_PATH, VIEW, WORDMARK } from './shell-geometry.ts';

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
/** First start: the short how-to in the message line once the pet has hatched and needs nothing (the keys pulse as well). */
const COACH_LINE: LineState = { text: 'Tipp: A wählen · B OK · C zurück', icon: 'geraet', hint: 'oder ein Symbol antippen' };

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
          this.coachDone();
          sfx.click();
          haptic();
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
    const mark = h('div', { class: 'wordmark', 'aria-hidden': 'true' }, wordmark());
    place(mark, WORDMARK);
    this.el = h(
      'section',
      { class: 'device', 'aria-label': 'Pixelpet-Handheld' },
      blisterBack(),
      shellSvg(),
      mark,
      top,
      screen,
      bottom,
      h('div', { class: 'keys', role: 'group', 'aria-label': 'Tasten A, B und C' }, key('a'), key('b'), key('c')),
      blisterFront(),
    );

    // first visit: the keys pulse and the message line explains them, until the first use
    try {
      if (!localStorage.getItem(COACH_KEY)) this.el.classList.add('coach');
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
      if (!e.repeat) this.press(k, true);
    });
    window.addEventListener('keyup', (e) => {
      if (!this.keysActive || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const map: Record<string, Key> = { ArrowLeft: 'a', ArrowRight: 'b', '1': 'a', '2': 'b', '3': 'c', Escape: 'c', Backspace: 'c', Enter: 'b' };
      const k = map[e.key];
      if (!k) return;
      this.press(k, false);
    });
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

  animate(kind: AnimKind, item?: string, extra: Pick<Anim, 'look' | 'partner'> = {}): void {
    this.anim = { kind, start: Date.now(), item, ...extra };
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
    s.nextMove = Date.now() + 1500;
  }

  // ---------- input ----------

  /** Pressed look of a key (min. 110 ms, so quick taps and keyboard presses are visible too). */
  private showKey(k: Key, down: boolean): void {
    const b = this.keys.get(k);
    if (!b) return;
    if (down) {
      this.keyDownAt.set(k, performance.now());
      b.classList.add('pressed');
      return;
    }
    const wait = Math.max(0, 110 - (performance.now() - (this.keyDownAt.get(k) ?? 0)));
    setTimeout(() => b.classList.remove('pressed'), wait);
  }

  private coachDone(): void {
    if (!this.el.classList.contains('coach')) return;
    this.el.classList.remove('coach');
    try {
      localStorage.setItem(COACH_KEY, '1');
    } catch {
      /* ignore */
    }
  }

  private press(k: Key, down: boolean): void {
    this.touch();
    if (down) this.coachDone();
    this.showKey(k, down);
    if (down) haptic();
    if (this.overlay) {
      if (!down) {
        this.overlay.release?.(k);
        return;
      }
      sfx.click();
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
    sfx.click();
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
    const r = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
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
        sfx.click();
        this.mode = { kind: 'room' };
        m.items[row].run();
      }
    } else if (m.kind === 'status') {
      sfx.click();
      m.page = (m.page + 1) % STATUS_PAGES;
    } else if (m.kind === 'clock') this.mode = { kind: 'room' };
  }

  private checkGame(): void {
    const m = this.mode;
    if (m.kind === 'game' && m.game.result) {
      const r = m.game.result;
      this.mode = { kind: 'room' };
      this.host.gameOver(r);
    }
  }

  private activate(id: IconId): void {
    const g = this.host.game();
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
        b.classList.remove('active', 'on');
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
    const key = Object.entries(on)
      .map(([k, v]) => (v ? k : ''))
      .join();
    if (key === this.iconState) return;
    this.iconState = key;
    for (const [id, b] of this.icons) b.classList.toggle('active', !!on[id]);
    const call = this.icons.get('call')!;
    call.classList.toggle('on', !!on.call);
    call.setAttribute('aria-label', on.call ? 'Ruf: dein Haustier braucht etwas' : 'Ruf');
  }

  // ---------- drawing ----------

  private look(g: Game): Look {
    return { form: g.pet.form, hat: g.hat, bg: g.bg, senior: g.pet.stage === 'senior' };
  }

  private draw(now: number): void {
    // news never cover the rules of a running minigame (they show once it is over)
    this.line.setHold(this.mode.kind === 'game');
    this.settleTap();
    const g = this.host.game();
    const lcd = this.lcd;
    const m = this.mode;
    let dark = false;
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
      if (this.anim && now - this.anim.start > ANIM_MS[this.anim.kind]) this.anim = null;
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
      if (this.anim && now - this.anim.start > ANIM_MS[this.anim.kind]) this.anim = null;
    }
    lcd.flush(dark);
    this.paintState(g);
    this.line.setDevice(this.lineState(g));
  }

  /** The default of the message line: first-start tip, controls of the current screen, or what the pet needs. */
  private lineState(g: Game, hidden = false): LineState {
    const m = this.mode;
    // behind a subpage the keys are out of sight: only what the pet needs
    if (hidden) return m.kind === 'game' ? { text: 'Spiel pausiert', icon: 'play', hint: 'geht beim Gerät weiter' } : this.needState(g);
    if (this.el.classList.contains('coach')) return this.coachState(g);
    if (m.kind === 'game') return m.game.paused ? { text: 'Spiel pausiert', icon: 'play', hint: 'C: Ende' } : { text: this.gameHelp || 'Minispiel', icon: 'play', hint: 'C: Ende' };
    if (m.kind === 'menu') return { text: 'A: weiter · B: OK', icon: 'geraet', hint: 'C: zurück' };
    if (m.kind === 'status') return { text: 'A oder B: blättern', icon: 'status', hint: 'C: zurück' };
    if (m.kind === 'clock') return { text: 'Die Uhr', icon: 'geraet', hint: 'C: zurück' };
    const call = calling(g);
    if (this.selected >= 0 && !call) {
      const id = ICON_ORDER[this.selected];
      return { text: `${ICON_LABEL[id]}: B bestätigt`, icon: id, hint: 'C: zurück' };
    }
    return this.needState(g, true);
  }

  /** First start: the egg first, then the hungry newborn (which icon to tap), otherwise the key tip. */
  private coachState(g: Game): LineState {
    const p = g.pet;
    if (!hatched(p) || g.daycare) return this.needState(g);
    if (!p.asleep && p.hunger <= HUNGRY) return { text: `${p.name} hat Hunger – tippe auf „Füttern“.`, icon: 'feed' };
    if (calling(g)) return this.needState(g);
    return COACH_LINE;
  }

  private needState(g: Game, keys = false): LineState {
    const call = calling(g);
    const need = g.pet.stage === 'egg' && !g.daycare ? eggText(g.pet) : nextNeed(g.pet, g);
    const fine = !call && hatched(g.pet) && !g.daycare && need.endsWith('rundum zufrieden.');
    return { text: need, icon: call ? 'call' : fine ? 'heart' : needIcon(g.pet, g), hint: fine && keys ? 'C: Uhr' : undefined };
  }
}

/** The symbol on the toy that helps with what the message line says (same order as nextNeed). */
function needIcon(p: Pet, g: Game): IconName {
  if (!hatched(p) || g.daycare) return 'geraet';
  if (p.asleep) return 'light';
  if (p.sick) return 'medicine';
  if (!p.lightsOn) return 'light';
  if (p.poop) return 'clean';
  if (p.hunger <= HUNGRY) return 'feed';
  if (p.happy <= 25) return 'play';
  return 'status';
}

/** The egg: roughly when it hatches (the game counts whole minutes). */
function eggText(p: Pet): string {
  const min = Math.max(0, (STAGE_MIN.egg ?? 0) - p.stageMin);
  if (min <= 0) return 'Dein Ei schlüpft gleich!';
  return `Dein Ei schlüpft in etwa ${min === 1 ? 'einer Minute' : `${min} Minuten`} – schau gleich wieder rein.`;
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

/** Food or a toy as a printed picture. */
export function itemFigure(id: string): SVGElement | null {
  const s = FOOD[id] ?? TOY[id];
  return s ? spriteFigure(s) : null;
}

let shells = 0;

/** The moulded toy in flat print tones, lit from the top left: body, coloured face plate, bezel, key wells, ball chain. */
function shellSvg(): SVGElement {
  const clip = `pp-egg-${++shells}`;
  const plate = `pp-plate-${shells}`;
  // the ball chain: from the lug over the shoulder of the egg, ending in its connector
  const at = (t: number, a: number, b: number, c: number, d: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d;
  const balls = Array.from({ length: 24 }, (_, i) => {
    const t = i / 23;
    return svgEl('circle', { cx: at(t, 54, 70, 100, 93).toFixed(2), cy: at(t, 1.5, -10, 2, 33).toFixed(2), r: 1.15 });
  });
  const wells = (['a', 'b', 'c'] as const).flatMap((k) => [
    svgEl('circle', { cx: KEYS[k].cx, cy: KEYS[k].cy, r: KEYS[k].r + 1.7, class: 'well' }),
    svgEl('path', { d: ring(KEYS[k].cx, KEYS[k].cy, KEYS[k].r + 1.7), class: 'well-lip' }),
  ]);
  return svgEl(
    'svg',
    { class: 'shell-svg', viewBox: `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`, 'aria-hidden': 'true', focusable: 'false' },
    svgEl('defs', {}, svgEl('clipPath', { id: clip }, svgEl('path', { d: EGG_PATH })), svgEl('clipPath', { id: plate }, svgEl('path', { d: PLATE_PATH }))),
    // the back half of the shell, a step darker, and the lug
    svgEl('path', { d: EGG_PATH, class: 'sh-edge', transform: 'translate(0.9 1.7)' }),
    svgEl('path', { d: 'M42.5 13V5.5A7.5 7.5 0 0 1 57.5 5.5V13Z', class: 'sh-edge' }),
    svgEl('path', { d: 'M42.5 13V5.5A7.5 7.5 0 0 1 55.5 1.5C51 3 49.5 6 49.5 13Z', class: 'sh-mid' }),
    svgEl('circle', { cx: 50.5, cy: 4.6, r: 2.7, class: 'lug-hole' }),
    svgEl('g', { class: 'chain' }, ...balls),
    svgEl(
      'g',
      { 'clip-path': `url(#${clip})` },
      svgEl('rect', { x: 0, y: 0, width: 100, height: 140, class: 'sh-lo' }),
      svgEl('path', { d: EGG_PATH, class: 'sh-mid', transform: 'translate(-4.5 -4)' }),
    ),
    // one long reflection on the left shoulder
    svgEl('path', { d: 'M7.3 76C8.5 51 20 24 37.5 14.7C24 27 13.5 50 11 75.5C10.7 78.5 7.2 78.7 7.3 76Z', class: 'sh-hi' }),
    svgEl('path', { d: PLATE_PATH, class: 'sh-edge', transform: 'translate(0.8 1)' }),
    svgEl('path', { d: PLATE_PATH, class: 'plate' }),
    svgEl('g', { 'clip-path': `url(#${plate})` }, svgEl('path', { d: 'M100 40V120H0C40 112 78 96 100 40Z', class: 'plate-lo' })),
    svgEl('rect', { x: BEZEL.x, y: BEZEL.y, width: BEZEL.w, height: BEZEL.h, rx: 5, class: 'bezel' }),
    svgEl('path', { d: `M${BEZEL.x + 5} ${BEZEL.y + BEZEL.h - 1.4}H${BEZEL.x + BEZEL.w - 6}A4.6 4.6 0 0 0 ${BEZEL.x + BEZEL.w - 1.4} ${BEZEL.y + BEZEL.h - 6}V${BEZEL.y + 5}`, class: 'bezel-lip' }),
    ...wells,
  );
}

/** A lit crescent on the lower right rim of a round well. */
function ring(cx: number, cy: number, r: number): string {
  const x0 = cx + r * Math.cos(-0.5);
  const y0 = cy + r * Math.sin(-0.5);
  const x1 = cx + r * Math.cos(2.1);
  const y1 = cy + r * Math.sin(2.1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}A${r * 1.12} ${r * 1.12} 0 0 0 ${x0.toFixed(2)} ${y0.toFixed(2)}Z`;
}

const BLISTER_VIEW = '-8 -14 116 158';
const DOME = 'M50 -11C82 -11 104 6 104 40V92C104 124 84 141 50 141S-4 124 -4 92V40C-4 6 18 -11 50 -11Z';
/** The heat-sealed rim and the shade the clear dome throws on the card. */
function blisterBack(): SVGElement {
  const id = 'pp-dome';
  return svgEl(
    'svg',
    { class: 'blister', viewBox: BLISTER_VIEW, 'aria-hidden': 'true', focusable: 'false' },
    svgEl('mask', { id, maskUnits: 'userSpaceOnUse', x: -8, y: -14, width: 130, height: 170 }, svgEl('rect', { x: -8, y: -14, width: 130, height: 170, fill: '#fff' }), svgEl('path', { d: DOME, fill: '#000' })),
    svgEl('g', { mask: `url(#${id})` }, svgEl('path', { d: DOME, class: 'dome-shade', transform: 'translate(2.8 3.6)' })),
    svgEl('path', { d: DOME, class: 'dome-floor' }),
  );
}
/** The clear dome itself: only its reflections, sharp like on moulded plastic. */
function blisterFront(): SVGElement {
  return svgEl(
    'svg',
    { class: 'blister', viewBox: BLISTER_VIEW, 'aria-hidden': 'true', focusable: 'false' },
    svgEl('path', { d: DOME, class: 'dome-rim' }),
    svgEl('path', { d: 'M-1.5 88V42C-1.5 14 15 -4.5 41 -8C20 -1.5 4.5 14 4.2 42L3.6 88C3.5 91 -1.5 91 -1.5 88Z', class: 'dome-hi' }),
    svgEl('path', { d: 'M-1.3 97C-1.2 94.5 3.4 94.5 3.6 97C3.9 101 4.3 104 5.2 107C6 110 1.5 111.3 0.5 108.2C-0.7 104.5 -1.3 101 -1.3 97Z', class: 'dome-hi' }),
    svgEl('path', { d: 'M101.5 70V92C101.5 118 86 135.5 60 138.3C83 133 98 117 98.7 92L99.5 70C99.6 68 101.5 68 101.5 70Z', class: 'dome-lo' }),
  );
}

/** The real toy as a drawing with a real screen, for the leaflet (`press`: the key that is pushed) and the colour picker. */
export function deviceDrawing(opts: { press?: Key; screen?: (lcd: Lcd) => void; selected?: IconId } = {}): HTMLElement {
  const el = h('div', { class: 'drawing', 'aria-hidden': 'true' }, shellSvg());
  const print = svgEl('svg', { class: 'drawing-print', viewBox: `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}` });
  const put = (ids: IconId[], box: typeof ICONS_TOP, y: number) =>
    ids.forEach((id, i) => {
      const cx = box.x + (box.w / 4) * (i + 0.5);
      const on = opts.selected === id;
      if (on) print.append(svgEl('rect', { x: cx - 6.5, y: y - 6.5, width: 13, height: 13, class: 'drawing-sel' }));
      const g = icon(id);
      for (const [k, v] of Object.entries({ x: cx - 4.5, y: y - 4.5, width: 9, height: 9, class: on ? 'drawing-icon on' : 'drawing-icon' })) g.setAttribute(k, String(v));
      print.append(g);
    });
  put(['feed', 'light', 'play', 'medicine'], ICONS_TOP, 34);
  put(['clean', 'status', 'discipline', 'call'], ICONS_BOTTOM, 100);
  for (const k of ['a', 'b', 'c'] as const) {
    const { cx, cy, r } = KEYS[k];
    print.append(svgEl('circle', { cx, cy, r, class: 'drawing-key-lo' }), svgEl('circle', { cx: cx - 0.7, cy: cy - 0.8, r: r - 1, class: opts.press === k ? 'drawing-key on' : 'drawing-key' }));
    const t = svgEl('text', { x: cx - 0.7, y: cy + 1.9, class: opts.press === k ? 'drawing-letter on' : 'drawing-letter' });
    t.textContent = k.toUpperCase();
    print.append(t);
  }
  const canvas = h('canvas', { class: 'lcd still' });
  const lcd = new Lcd(canvas, 4);
  lcd.clear();
  opts.screen?.(lcd);
  lcd.flushFlat();
  place(canvas, LCD);
  el.append(print, canvas);
  return el;
}

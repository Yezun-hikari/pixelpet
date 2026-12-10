/**
 * The handheld: LCD with eight icons around it and three buttons.
 * A = next (icon / menu entry), B = OK, C = back. Icons and menu rows can also be clicked / tapped directly.
 * Keyboard: ←/→ or 1/2/3 = A/B/C, Enter = B, Escape/Backspace = C.
 */
import { H, Lcd, spriteCanvas, W } from '../art/lcd.ts';
import { drawClock, drawMenu, drawStatus, lcdText, menuRowAt, STATUS_PAGES, type MenuEntry } from '../art/screens.ts';
import { ANIM_MS, drawPet, drawRoom, newSceneState, type Anim, type AnimKind, type Look } from '../art/scene.ts';
import { FOOD, ICONS, TOY } from '../art/sprites.ts';
import { ITEM } from '../game/rules.ts';
import { hatched, needsCare } from '../game/sim.ts';
import type { Game } from '../game/types.ts';
import { GAMES, type MiniGame, type Result } from '../minigames/games.ts';
import { h } from './dom.ts';
import { sfx } from './sound.ts';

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

type IconId = 'feed' | 'light' | 'play' | 'medicine' | 'clean' | 'status' | 'discipline' | 'call';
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
const ICON_SPRITE: Record<IconId, string> = {
  feed: 'feed',
  light: 'light',
  play: 'play',
  medicine: 'medicine',
  clean: 'clean',
  status: 'status',
  discipline: 'scold',
  call: 'call',
};

interface MenuItem extends MenuEntry {
  run: () => void;
}

type Mode =
  | { kind: 'room' }
  | { kind: 'menu'; items: MenuItem[]; index: number }
  | { kind: 'status'; page: number }
  | { kind: 'clock' }
  | { kind: 'game'; game: MiniGame };

export class Device {
  readonly el: HTMLElement;
  private readonly lcd: Lcd;
  private readonly canvas: HTMLCanvasElement;
  private readonly icons = new Map<IconId, HTMLButtonElement>();
  private readonly msg: HTMLElement;
  private selected = -1;
  private mode: Mode = { kind: 'room' };
  private anim: Anim | null = null;
  private readonly scene = newSceneState();
  private raf = 0;

  constructor(private readonly host: DeviceHost) {
    this.canvas = h('canvas', { class: 'lcd', role: 'img', 'aria-label': 'Bildschirm' });
    this.lcd = new Lcd(this.canvas, 8);
    this.msg = h('p', { class: 'device-msg', 'aria-live': 'polite' });

    const iconRow = (ids: IconId[]) => {
      const row = h('div', { class: 'icon-row' });
      for (const id of ids) {
        const b = h('button', { type: 'button', class: 'icon', 'data-icon': id, title: ICON_LABEL[id], 'aria-label': ICON_LABEL[id] });
        b.append(spriteCanvas(ICONS[ICON_SPRITE[id]], 3, { color: '#2b2b2b' }), h('span', { text: ICON_LABEL[id] }));
        b.addEventListener('click', () => {
          sfx.click();
          if (id === 'call') {
            this.explainCall();
            return;
          }
          this.selected = ICON_ORDER.indexOf(id);
          this.paintIcons();
          this.activate(id);
        });
        this.icons.set(id, b);
        row.append(b);
      }
      return row;
    };

    const key = (label: string, cls: string, k: 'a' | 'b' | 'c', title: string) => {
      const b = h('button', { type: 'button', class: `key ${cls}`, 'aria-label': title, title });
      b.append(h('span', { text: label }));
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        this.press(k, true);
      });
      const up = () => this.press(k, false);
      b.addEventListener('pointerup', up);
      b.addEventListener('pointercancel', up);
      // keyboard activation of the focused button
      b.addEventListener('keydown', (e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
          e.preventDefault();
          e.stopPropagation();
          this.press(k, true);
          this.press(k, false);
        }
      });
      return b;
    };

    this.canvas.addEventListener('pointerdown', (e) => this.tap(e));

    this.el = h(
      'section',
      { class: 'device', 'aria-label': 'Haustier' },
      h('div', { class: 'shell' }, iconRow(['feed', 'light', 'play', 'medicine']), h('div', { class: 'screen' }, this.canvas), iconRow(['clean', 'status', 'discipline', 'call'])),
      h('div', { class: 'keys' }, key('A', 'ka', 'a', 'A: weiter'), key('B', 'kb', 'b', 'B: OK'), key('C', 'kc', 'c', 'C: zurück')),
      this.msg,
    );

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (document.querySelector('dialog[open]')) return;
      const map: Record<string, 'a' | 'b' | 'c'> = { ArrowLeft: 'a', ArrowRight: 'b', '1': 'a', '2': 'b', '3': 'c', Escape: 'c', Backspace: 'c' };
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) map.Enter = 'b';
      const k = map[e.key];
      if (!k) return;
      e.preventDefault();
      if (!e.repeat) this.press(k, true);
    });
    window.addEventListener('keyup', (e) => {
      const map: Record<string, 'a' | 'b'> = { ArrowLeft: 'a', ArrowRight: 'b', '1': 'a', '2': 'b' };
      const k = map[e.key];
      if (k) this.press(k, false);
    });
  }

  start(): void {
    const loop = (now: number) => {
      this.draw(performance.timeOrigin + now);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
  }

  say(text: string): void {
    this.msg.textContent = text;
  }

  animate(kind: AnimKind, item?: string): void {
    this.anim = { kind, start: Date.now(), item };
  }

  get playing(): boolean {
    return this.mode.kind === 'game';
  }

  /** Back to the room (e.g. the pet fell asleep or a new save was loaded). */
  reset(): void {
    this.mode = { kind: 'room' };
  }

  // ---------- input ----------

  private press(k: 'a' | 'b' | 'c', down: boolean): void {
    const m = this.mode;
    if (m.kind === 'game') {
      if (k === 'c') {
        if (down) this.mode = { kind: 'room' };
        return;
      }
      m.game.press(k, down, Date.now());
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
      this.selected = (this.selected + 1) % ICON_ORDER.length;
      this.paintIcons();
      this.say(ICON_LABEL[ICON_ORDER[this.selected]]);
    } else if (k === 'b') {
      if (this.selected >= 0) this.activate(ICON_ORDER[this.selected]);
    } else if (this.selected >= 0) {
      this.selected = -1;
      this.paintIcons();
    } else this.mode = { kind: 'clock' };
  }

  private tap(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    const m = this.mode;
    if (m.kind === 'game') {
      const k = x < W / 2 ? 'a' : 'b';
      m.game.press(k, true, Date.now());
      const up = () => {
        m.game.press(k, false, Date.now());
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointerup', up);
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
            this.say(info.help);
            this.mode = { kind: 'game', game: info.create(Date.now()) };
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
    else if (p.happy <= 0) this.say(`${p.name} ist traurig und möchte spielen.`);
    else if (p.whim) this.say(`${p.name} hat eine Laune – erziehen hilft.`);
    else if (p.sick) this.say(`${p.name} ist krank – gib Medizin.`);
    else this.say('Gerade ruft niemand.');
  }

  private paintIcons(): void {
    ICON_ORDER.forEach((id, i) => this.icons.get(id)!.classList.toggle('selected', i === this.selected));
  }

  // ---------- drawing ----------

  private look(g: Game): Look {
    return { form: g.pet.form, hat: g.hat, bg: g.bg, senior: g.pet.stage === 'senior' };
  }

  private draw(now: number): void {
    const g = this.host.game();
    const lcd = this.lcd;
    const m = this.mode;
    let dark = false;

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
      dark = drawRoom(lcd, g, this.scene, this.anim, now).dark;
      if (this.anim && now - this.anim.start > ANIM_MS[this.anim.kind]) this.anim = null;
    }
    lcd.flush(dark);

    // the call icon lights up while the pet needs something
    const calling = (needsCare(g.pet) || g.pet.whim) && !g.daycare;
    const call = this.icons.get('call')!;
    call.classList.toggle('on', calling);
    call.classList.toggle('blink', calling && Math.floor(now / 500) % 2 === 0);
  }
}

/** A small, animated LCD of another pet (visits, friends list). */
export function miniLcd(look: Look, scale = 4): { el: HTMLCanvasElement; stop: () => void } {
  const el = h('canvas', { class: 'lcd mini', role: 'img', 'aria-label': 'Haustier' });
  const lcd = new Lcd(el, scale);
  let raf = 0;
  let x = 16;
  let dir = 1;
  let next = 0;
  const loop = (t: number) => {
    const now = performance.timeOrigin + t;
    lcd.clear();
    if (now > next) {
      next = now + 600;
      if (Math.random() < 0.2) dir = -dir;
      x = Math.max(4, Math.min(28, x + dir * 2));
    }
    drawPet(lcd, look, look.form === 'egg' ? 16 : x, 14, Math.floor(now / 500), dir < 0);
    lcd.flush(false);
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  return { el, stop: () => cancelAnimationFrame(raf) };
}

export function itemIcon(id: string, scale = 4): HTMLCanvasElement | null {
  const s = FOOD[id] ?? TOY[id];
  return s ? spriteCanvas(s, scale) : null;
}

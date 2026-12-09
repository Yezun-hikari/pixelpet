/**
 * The handheld: LCD with eight icons around it and three buttons.
 * A = next (icon / menu entry), B = OK, C = back. Icons and menu rows can also be clicked / tapped directly.
 * Keyboard: ←/→ or 1/2/3 = A/B/C, Enter = B, Escape/Backspace = C.
 */
import { Lcd, spriteCanvas } from '../art/lcd.ts';
import { ANIM_MS, drawPet, drawRoom, newSceneState, type Anim, type AnimKind, type Look } from '../art/scene.ts';
import { FOOD, HEART, HEART_EMPTY, ICONS, TOY } from '../art/sprites.ts';
import { ITEM, STAGE_NAME } from '../game/rules.ts';
import { hatched, hearts, needsCare } from '../game/sim.ts';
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

interface MenuItem {
  label: string;
  run: () => void;
}

type Mode =
  | { kind: 'room' }
  | { kind: 'menu'; items: MenuItem[]; index: number }
  | { kind: 'status'; page: number }
  | { kind: 'game'; game: MiniGame };

/** LCD text: upper case, umlauts → base letters, at most `n` characters. */
const lcdText = (s: string, n = 10) =>
  s.toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/g, 'SS').slice(0, n);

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
    if (m.kind === 'status') {
      if (k === 'c') this.mode = { kind: 'room' };
      else m.page = (m.page + 1) % this.statusPages().length;
      return;
    }
    // room
    if (k === 'a') {
      this.selected = (this.selected + 1) % ICON_ORDER.length;
      this.paintIcons();
      this.say(ICON_LABEL[ICON_ORDER[this.selected]]);
    } else if (k === 'b') {
      if (this.selected >= 0) this.activate(ICON_ORDER[this.selected]);
    } else {
      this.selected = -1;
      this.paintIcons();
    }
  }

  private tap(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * 48;
    const y = ((e.clientY - r.top) / r.height) * 32;
    const m = this.mode;
    if (m.kind === 'game') {
      const k = x < 24 ? 'a' : 'b';
      m.game.press(k, true, Date.now());
      const up = () => {
        m.game.press(k, false, Date.now());
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointerup', up);
      this.checkGame();
    } else if (m.kind === 'menu') {
      const top = Math.max(0, Math.min(m.index - 2, m.items.length - 5));
      const row = top + Math.floor(y / 6.4);
      if (row < m.items.length) {
        sfx.click();
        this.mode = { kind: 'room' };
        m.items[row].run();
      }
    } else if (m.kind === 'status') {
      sfx.click();
      m.page = (m.page + 1) % this.statusPages().length;
    }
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
          { label: 'MAHLZEIT', run: () => this.host.feed('meal') },
          { label: 'SNACK', run: () => this.host.feed('snack') },
        ];
        for (const [food, n] of Object.entries(g.inventory)) {
          if (n > 0 && ITEM[food]) items.push({ label: `${lcdText(ITEM[food].name, 6)} ${n}`, run: () => this.host.feed(food) });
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

  private statusPages(): ((lcd: Lcd) => void)[] {
    const g = this.host.game();
    const p = g.pet;
    const heartsRow = (lcd: Lcd, v: number) => {
      const n = hearts(v);
      for (let i = 0; i < 4; i++) lcd.sprite(i < n ? HEART : HEART_EMPTY, 5 + i * 10, 16);
    };
    const bar = (lcd: Lcd, v: number) => {
      lcd.rect(4, 15, 40, 7);
      lcd.rect(6, 17, Math.round((36 * v) / 100), 3, 1, true);
    };
    return [
      (lcd) => {
        lcd.textCenter(lcdText(p.name, 12), 1);
        lcd.text(lcdText(STAGE_NAME[p.stage], 12), 1, 9);
        const d = Math.floor(p.ageMin / 1440);
        lcd.text(`ALTER ${d}T`, 1, 17);
        lcd.text(`GEWICHT ${Math.round(p.weight)}`, 1, 25);
      },
      (lcd) => {
        lcd.textCenter('HUNGER', 3);
        heartsRow(lcd, p.hunger);
      },
      (lcd) => {
        lcd.textCenter('LAUNE', 3);
        heartsRow(lcd, p.happy);
      },
      (lcd) => {
        lcd.textCenter('DISZIPLIN', 3);
        bar(lcd, p.discipline);
        lcd.textCenter(`${Math.round(p.discipline)}%`, 25);
      },
      (lcd) => {
        lcd.textCenter('GESUNDHEIT', 3);
        bar(lcd, p.health);
        lcd.textCenter(p.sick ? 'KRANK!' : `${Math.round(p.health)}%`, 25);
      },
      (lcd) => {
        lcd.text(`GEN ${p.generation}`, 1, 1);
        lcd.text(`FEHLER ${p.mistakes}`, 1, 9);
        lcd.text(`MUENZEN`, 1, 17);
        lcd.text(`${g.coins}`, 1, 25);
      },
    ];
  }

  private draw(now: number): void {
    const g = this.host.game();
    const lcd = this.lcd;
    const m = this.mode;
    let dark = false;

    if (m.kind === 'menu') {
      lcd.clear();
      const top = Math.max(0, Math.min(m.index - 2, m.items.length - 5));
      m.items.slice(top, top + 5).forEach((it, i) => {
        const row = top + i;
        const y = 1 + i * 6;
        if (row === m.index) lcd.text('>', 0, y);
        lcd.text(it.label, 5, y);
      });
      // food preview icon on the right for the highlighted entry
      const label = m.items[m.index].label;
      const food = label.startsWith('MAHL') ? 'meal' : label.startsWith('SNACK') ? 'snack' : null;
      if (food && m.items.length <= 5) lcd.sprite(FOOD[food], 41, 26);
    } else if (m.kind === 'status') {
      lcd.clear();
      const pages = this.statusPages();
      pages[m.page % pages.length](lcd);
      for (let i = 0; i < pages.length; i++) lcd.px(48 - pages.length * 2 + i * 2, 31, i === m.page ? 1 : 2);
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

/**
 * LCD screens that are not the room: menus, status pages, clock.
 * The device (src/ui/device.ts) only decides WHICH screen is shown; HOW it looks lives here.
 */
import { ageYears, weightGrams } from '../game/info.ts';
import { STAGE_NAME } from '../game/rules.ts';
import { hearts } from '../game/sim.ts';
import type { Game } from '../game/types.ts';
import { H, W, textWidth, type Lcd } from './lcd.ts';
import { COIN, FOOD, fontGlyph, HEART_EMPTY, HEART_FULL, petSprite, TOY, type Sprite } from './sprites.ts';

/** LCD text: capitals (umlauts stay, the font has them), at most `n` characters. */
export const lcdText = (s: string, n = 10) => s.toUpperCase().slice(0, n);

// ---------- menus ----------

/** Visible menu rows, row height and top margin (in LCD pixels). */
export const MENU_ROWS = 4;
const ROW_H = 11;
const MENU_Y = 2;
export const menuTop = (index: number, count: number) => Math.max(0, Math.min(index - 1, count - MENU_ROWS));

/** Which menu row was tapped (y in LCD pixels); -1 = none. */
export function menuRowAt(y: number, index: number, count: number): number {
  const r = Math.floor((y - MENU_Y) / ROW_H);
  if (r < 0 || r >= MENU_ROWS) return -1;
  const row = menuTop(index, count) + r;
  return row < count ? row : -1;
}

export interface MenuEntry {
  label: string;
  /** optional icon key (FOOD/TOY) shown in front of the label */
  icon?: string;
}

const iconOf = (k?: string): Sprite | null => (k ? (FOOD[k] ?? TOY[k] ?? null) : null);

/** Fits a sprite into a box of w×h by cropping evenly (icons are at most 9×8 anyway). */
function fit(s: Sprite, w: number, h: number): Sprite {
  const dy = Math.max(0, Math.floor((s.length - h) / 2));
  const rows = s.slice(dy, dy + h);
  const sw = rows[0].length;
  const dx = Math.max(0, Math.floor((sw - w) / 2));
  return rows.map((r) => r.slice(dx, dx + w));
}

export function drawMenu(lcd: Lcd, items: MenuEntry[], index: number, now: number): void {
  lcd.clear();
  const top = menuTop(index, items.length);
  const icons = items.some((it) => iconOf(it.icon));
  const scroll = items.length > MENU_ROWS;
  const right = scroll ? W - 5 : W - 1;
  items.slice(top, top + MENU_ROWS).forEach((it, i) => {
    const y = MENU_Y + i * ROW_H;
    const sel = top + i === index;
    let x = 4;
    const icon = iconOf(it.icon);
    if (icons) {
      if (icon && !sel) {
        const s = fit(icon, 9, 8);
        lcd.sprite(s, 2 + Math.floor((9 - s[0].length) / 2), y + 1 + Math.floor((8 - s.length) / 2));
      }
      x = 13;
    }
    // labels that do not fit are cut with "…"
    let label = it.label;
    while (label.length > 1 && x + textWidth(label) > right - 1) label = label.slice(0, -1);
    if (label !== it.label) label = label.slice(0, -1) + '…';
    if (sel) {
      // selection: a half-tone bar with a pointer
      lcd.round(0, y - 1, right + 1, ROW_H, 2, true);
      if (icon) {
        const s = fit(icon, 9, 8);
        lcd.sprite(s, 2 + Math.floor((9 - s[0].length) / 2), y + 1 + Math.floor((8 - s.length) / 2));
      }
      if (!icons) lcd.sprite(['#..', '##.', '###', '##.', '#..'], 1 + (Math.floor(now / 400) % 2), y + 2);
    }
    lcd.text(label, sel && !icons ? x + 2 : x, y + 1);
  });
  if (scroll) {
    // scrollbar with a thumb
    const trackY = MENU_Y + 5;
    const trackH = MENU_ROWS * ROW_H - 12;
    for (let y = 0; y < trackH; y++) lcd.px(W - 2, trackY + y, 2);
    const th = Math.max(3, Math.round((trackH * MENU_ROWS) / items.length));
    const ty = trackY + Math.round(((trackH - th) * top) / Math.max(1, items.length - MENU_ROWS));
    lcd.rect(W - 3, ty, 2, th, 1, true);
    if (top > 0) lcd.sprite(['.#.', '###'], W - 3, MENU_Y);
    if (top + MENU_ROWS < items.length) lcd.sprite(['###', '.#.'], W - 3, MENU_Y + MENU_ROWS * ROW_H - 4);
  }
}

// ---------- status ----------

export const STATUS_PAGES = 6;

function title(lcd: Lcd, s: string): void {
  lcd.textCenter(s, 2);
  for (let x = 4; x < W - 4; x += 2) lcd.px(x, 11, 2);
}

function heartsRow(lcd: Lcd, v: number, now: number): void {
  const n = hearts(v);
  for (let i = 0; i < 4; i++) {
    const x = 5 + i * 14;
    const beat = i === n - 1 && Math.floor(now / 400) % 3 === 0 ? -1 : 0;
    lcd.sprite(i < n ? HEART_FULL : HEART_EMPTY, x, 22 + beat);
  }
}

function bar(lcd: Lcd, v: number, y: number): void {
  lcd.round(4, y, W - 8, 9, 1, false);
  const w = Math.round(((W - 12) * Math.max(0, Math.min(100, v))) / 100);
  for (let x = 0; x < W - 12; x++) for (let j = 0; j < 5; j++) lcd.px(6 + x, y + 2 + j, x < w ? 1 : (x + j) % 2 ? 0 : 2);
}

export function drawStatus(lcd: Lcd, g: Game, page: number, now: number): void {
  const p = g.pet;
  lcd.clear();
  switch (page % STATUS_PAGES) {
    case 0: {
      title(lcd, lcdText(p.name, 12));
      const s = petSprite(p.form, Math.floor(now / 700) % 2 ? 'idle1' : 'idle0', p.stage === 'senior');
      const sx = Math.max(1, 13 - (s[0].length >> 1));
      lcd.sprite(s, sx, H - 4 - s.length);
      const tx = 28;
      lcd.text(lcdText(STAGE_NAME[p.stage], 9), tx, 15, 1, 'small');
      lcd.text('ALTER', tx, 23, 2, 'small');
      lcd.text(`${ageYears(p)} J`, tx + 1 + textWidth('ALTER', 'small') + 3, 23, 1, 'small');
      lcd.text('GEWICHT', tx, 31, 2, 'small');
      lcd.text(`${weightGrams(p)} G`, tx, 38, 1, 'small');
      break;
    }
    case 1:
      title(lcd, 'HUNGER');
      heartsRow(lcd, p.hunger, now);
      break;
    case 2:
      title(lcd, 'LAUNE');
      heartsRow(lcd, p.happy, now);
      break;
    case 3:
      title(lcd, 'DISZIPLIN');
      bar(lcd, p.discipline, 18);
      lcd.textCenter(`${Math.round(p.discipline)}%`, 31);
      break;
    case 4:
      title(lcd, 'GESUNDHEIT');
      bar(lcd, p.health, 18);
      if (p.sick && Math.floor(now / 500) % 2) lcd.textCenter('KRANK!', 31);
      else if (!p.sick) lcd.textCenter(`${Math.round(p.health)}%`, 31);
      break;
    default: {
      title(lcd, `GEN. ${p.generation}`);
      lcd.text('FEHLER', 4, 16, 2, 'small');
      lcd.text(`${p.mistakes}`, W - 4 - textWidth(`${p.mistakes}`), 15);
      lcd.text('MÜNZEN', 4, 27, 2, 'small');
      lcd.sprite(COIN, W - 12 - textWidth(`${g.coins}`), 27);
      lcd.text(`${g.coins}`, W - 4 - textWidth(`${g.coins}`), 26);
    }
  }
  // page dots
  const n = STATUS_PAGES;
  const x0 = Math.floor((W - (n * 4 - 2)) / 2);
  for (let i = 0; i < n; i++) {
    const cur = i === page % n;
    lcd.rect(x0 + i * 4, H - 3, 2, 2, cur ? 1 : 2, true);
  }
}

// ---------- clock ----------

const DAYS = ['SO', 'MO', 'DI', 'MI', 'DO', 'FR', 'SA'];

/** Big digits: the big font at double size. */
export function bigText(lcd: Lcd, s: string, x: number, y: number, v = 1): number {
  let cx = Math.round(x);
  for (const ch of s) {
    const g = fontGlyph(ch);
    g.forEach((row, r) => {
      for (let c = 0; c < row.length; c++) if (row[c] === '#') lcd.rect(cx + c * 2, y + r * 2, 2, 2, v, true);
    });
    cx += g[0].length * 2 + 2;
  }
  return cx - Math.round(x) - 2;
}

export const bigWidth = (s: string) => textWidth(s) * 2;

/** The clock (C in the room without a selection). */
export function drawClock(lcd: Lcd, now: number): void {
  lcd.clear();
  const d = new Date(now);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const colon = d.getSeconds() % 2 === 0;
  const wd = bigWidth;
  const total = wd(hh) + 2 + 2 + 2 + wd(mm);
  const x0 = Math.floor((W - total) / 2);
  const y = 8;
  bigText(lcd, hh, x0, y);
  const cx = x0 + wd(hh) + 2;
  lcd.rect(cx, y + 3, 2, 2, colon ? 1 : 2, true);
  lcd.rect(cx, y + 9, 2, 2, colon ? 1 : 2, true);
  bigText(lcd, mm, cx + 4, y);
  // seconds as a thin progress line
  const sec = d.getSeconds();
  for (let i = 0; i < 60; i += 2) lcd.px(2 + i, 26, i <= sec ? 1 : 2);
  const date = `${DAYS[d.getDay()]} ${d.getDate()}.${d.getMonth() + 1}.`;
  lcd.textCenter(date, 32);
  // day / night symbol
  const night = d.getHours() >= 20 || d.getHours() < 7;
  lcd.sprite(night ? ['.###', '##..', '#...', '##..', '.###'] : ['#.#.#', '.###.', '##.##', '.###.', '#.#.#'], 2, 2, { value: 2 });
}

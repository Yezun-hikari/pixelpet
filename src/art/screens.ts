/**
 * LCD screens that are not the room: menus, status pages, clock.
 * The device (src/ui/device.ts) only decides WHICH screen is shown; HOW it looks lives here.
 */
import { ageYears, weightGrams } from '../game/info.ts';
import { STAGE_NAME } from '../game/rules.ts';
import { hearts } from '../game/sim.ts';
import type { Game } from '../game/types.ts';
import { H, W, textWidth, type Font, type Lcd } from './lcd.ts';
import { drawBust, petBounds } from './scene.ts';
import { COIN, FOOD, fontGlyph, HEART_EMPTY, HEART_FULL, TOY, type Sprite } from './sprites.ts';

/** LCD text: capitals (umlauts stay, the font has them), at most `n` characters. */
export const lcdText = (s: string, n = 10) => s.toUpperCase().slice(0, n);

/** Shortens a text to `maxW` pixels; cut texts end in "…". */
export function clipText(s: string, maxW: number, font: Font = 'big'): string {
  if (textWidth(s, font) <= maxW) return s;
  const dots = font === 'big' ? '…' : '.';
  let t = s;
  while (t.length > 1 && textWidth(t.trimEnd() + dots, font) > maxW) t = t.slice(0, -1);
  return t.trimEnd() + dots;
}

// ---------- menus ----------

/** Visible menu rows, row height and top margin (in LCD pixels). */
export const MENU_ROWS = 4;
const ROW_H = 11;
const MENU_Y = 3;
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
  /** shown in half tone: can be chosen, but only explains why it does not work right now */
  disabled?: boolean;
}

const iconOf = (k?: string): Sprite | null => (k ? (FOOD[k] ?? TOY[k] ?? null) : null);

/** Fits a sprite into a box of w×h: empty rows go first, then it is cropped evenly. */
function fit(s: Sprite, w: number, h: number): Sprite {
  while (s.length > h && /^[.]*$/.test(s[0])) s = s.slice(1);
  while (s.length > h && /^[.]*$/.test(s[s.length - 1])) s = s.slice(0, -1);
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
  const right = scroll ? W - 5 : W - 2;
  items.slice(top, top + MENU_ROWS).forEach((it, i) => {
    const y = MENU_Y + i * ROW_H;
    const sel = top + i === index;
    // icon menus: a 10×10 icon box on the left; text menus: room for the pointer
    const x = icons ? 14 : 8;
    const label = clipText(it.label, right - 1 - x);
    const icon = iconOf(it.icon);
    if (sel) {
      // selection: a frame around the row (dark text stays on the light screen), a pointer in text menus
      lcd.round(1, y - 1, right, ROW_H, 1, false);
      if (!icons) lcd.sprite(['#..', '##.', '###', '##.', '#..'], 3 + (Math.floor(now / 400) % 2), y + 2);
    }
    if (icon) {
      const s = fit(icon, 10, 9);
      const ix = 2;
      lcd.sprite(s, ix + 1 + Math.floor((10 - s[0].length) / 2) - 1, y + Math.floor((9 - s.length) / 2));
    }
    lcd.text(label, x, y + 1, it.disabled ? 2 : 1);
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

/** Stage names short enough for the status column (32 px in the small font). */
const STAGE_LCD: Record<string, string> = { egg: 'EI', baby: 'BABY', child: 'KIND', teen: 'TEEN', adult: 'GROSS', senior: 'SENIOR', gone: 'STERN' };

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
      title(lcd, clipText(lcdText(p.name, 12), W - 6));
      // portrait box 24×28 on the left (a bust if the pet is taller), text column from x = 30
      const look = { form: p.form, hat: null, bg: null, senior: p.stage === 'senior' };
      const frame = Math.floor(now / 700) % 2 ? 'idle1' : 'idle0';
      // the cane only if it still fits the box
      const cane = petBounds(look, 'idle0').w <= 25;
      drawBust(lcd, look, 14, 41, 28, frame, cane);
      const tx = 30;
      const col = W - 2 - tx;
      lcd.text(clipText(STAGE_LCD[p.stage] ?? lcdText(STAGE_NAME[p.stage]), col, 'small'), tx, 14, 1, 'small');
      lcd.text('ALTER', tx, 21, 1, 'small');
      // one real day is one year: in its first day the pet is "<1 J", not "0 J"
      const age = ageYears(p);
      lcd.text(clipText(`${age < 1 ? '<1' : age} J`, col, 'small'), tx, 27, 1, 'small');
      lcd.text('GEWICHT', tx, 33, 1, 'small');
      lcd.text(clipText(`${weightGrams(p)} G`, col, 'small'), tx, 39, 1, 'small');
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
      lcd.text('FEHLER', 4, 16, 1, 'small');
      lcd.text(`${p.mistakes}`, W - 4 - textWidth(`${p.mistakes}`), 15);
      lcd.text('MÜNZEN', 4, 28, 1, 'small');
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

const SUN: Sprite = ['...#...', '.#...#.', '..###..', '#.###.#', '..###..', '.#...#.', '...#...'];
const MOON: Sprite = ['..###..', '.##....', '##.....', '##.....', '##.....', '.##....', '..###..'];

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
  // day / night symbol in front of the date
  const night = d.getHours() >= 20 || d.getHours() < 7;
  const icon = night ? MOON : SUN;
  const row = icon[0].length + 4 + textWidth(date);
  const dx = Math.floor((W - row) / 2);
  lcd.sprite(icon, dx, 32);
  lcd.text(date, dx + icon[0].length + 4, 32);
}

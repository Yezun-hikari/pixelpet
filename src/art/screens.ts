/**
 * LCD screens that are not the room: menus, status pages, clock.
 * The device (src/ui/device.ts) only decides WHICH screen is shown; HOW it looks lives here.
 */
import { STAGE_NAME } from '../game/rules.ts';
import { hearts } from '../game/sim.ts';
import type { Game } from '../game/types.ts';
import { H, W, type Lcd } from './lcd.ts';
import { FOOD, HEART, HEART_EMPTY } from './sprites.ts';

/** LCD text: upper case, umlauts → base letters, at most `n` characters. */
export const lcdText = (s: string, n = 10) =>
  s.toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/g, 'SS').slice(0, n);

/** Visible menu rows and the first visible row for a selection. */
export const MENU_ROWS = 5;
const ROW_H = 6;
export const menuTop = (index: number, count: number) => Math.max(0, Math.min(index - 2, count - MENU_ROWS));

/** Which menu row was tapped (y in LCD pixels); -1 = none. */
export function menuRowAt(y: number, index: number, count: number): number {
  const row = menuTop(index, count) + Math.floor(y / ROW_H);
  return row < count ? row : -1;
}

export interface MenuEntry {
  label: string;
  /** optional icon key (FOOD/TOY) for a preview */
  icon?: string;
}

export function drawMenu(lcd: Lcd, items: MenuEntry[], index: number, _now: number): void {
  lcd.clear();
  const top = menuTop(index, items.length);
  items.slice(top, top + MENU_ROWS).forEach((it, i) => {
    const y = 1 + i * ROW_H;
    if (top + i === index) lcd.text('>', 0, y);
    lcd.text(it.label, 5, y);
  });
  const icon = items[index]?.icon;
  if (icon && FOOD[icon]) lcd.sprite(FOOD[icon], W - 7, H - 6);
}

export const STATUS_PAGES = 6;

export function drawStatus(lcd: Lcd, g: Game, page: number, _now: number): void {
  const p = g.pet;
  lcd.clear();
  const heartsRow = (v: number) => {
    const n = hearts(v);
    for (let i = 0; i < 4; i++) lcd.sprite(i < n ? HEART : HEART_EMPTY, 5 + i * 10, 16);
  };
  const bar = (v: number) => {
    lcd.rect(4, 15, 40, 7);
    lcd.rect(6, 17, Math.round((36 * v) / 100), 3, 1, true);
  };
  switch (page % STATUS_PAGES) {
    case 0:
      lcd.textCenter(lcdText(p.name, 12), 1);
      lcd.text(lcdText(STAGE_NAME[p.stage], 12), 1, 9);
      lcd.text(`ALTER ${Math.floor(p.ageMin / 1440)}T`, 1, 17);
      lcd.text(`GEWICHT ${Math.round(p.weight)}`, 1, 25);
      break;
    case 1:
      lcd.textCenter('HUNGER', 3);
      heartsRow(p.hunger);
      break;
    case 2:
      lcd.textCenter('LAUNE', 3);
      heartsRow(p.happy);
      break;
    case 3:
      lcd.textCenter('DISZIPLIN', 3);
      bar(p.discipline);
      lcd.textCenter(`${Math.round(p.discipline)}%`, 25);
      break;
    case 4:
      lcd.textCenter('GESUNDHEIT', 3);
      bar(p.health);
      lcd.textCenter(p.sick ? 'KRANK!' : `${Math.round(p.health)}%`, 25);
      break;
    default:
      lcd.text(`GEN ${p.generation}`, 1, 1);
      lcd.text(`FEHLER ${p.mistakes}`, 1, 9);
      lcd.text('MUENZEN', 1, 17);
      lcd.text(`${g.coins}`, 1, 25);
  }
  for (let i = 0; i < STATUS_PAGES; i++) lcd.px(W - STATUS_PAGES * 2 + i * 2, H - 1, i === page % STATUS_PAGES ? 1 : 2);
}

/** The clock (C in the room without a selection). */
export function drawClock(lcd: Lcd, now: number): void {
  lcd.clear();
  const d = new Date(now);
  const t = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  lcd.textCenter(t, 13);
}

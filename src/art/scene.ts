/** Draws the pet's room on the LCD: pet, poop, icons, animations. */
import type { Game } from '../game/types.ts';
import { H, Lcd, W } from './lcd.ts';
import { ANGER, CANE, DROP, FOOD, HATS, HEART, NOTE, PETS, POOP, SICK, STAR, TOY, type Sprite } from './sprites.ts';

export type AnimKind = 'eat' | 'happy' | 'sad' | 'refuse' | 'clean' | 'heal' | 'hatch' | 'evolve' | 'toy';

export interface Anim {
  kind: AnimKind;
  start: number;
  item?: string;
}

export const ANIM_MS: Record<AnimKind, number> = {
  eat: 2400,
  happy: 1800,
  sad: 1800,
  refuse: 1500,
  clean: 1400,
  heal: 1600,
  hatch: 2500,
  evolve: 3000,
  toy: 2400,
};

/** What a pet looks like for drawing: also used for friends' pets from their public profile. */
export interface Look {
  form: keyof typeof PETS;
  hat: string | null;
  bg: string | null;
  senior: boolean;
}

/** Topmost and horizontal bounds of a sprite's pixels. */
function bounds(s: Sprite): { top: number; left: number; right: number } {
  let top = s.length,
    left = 99,
    right = -1;
  s.forEach((row, y) => {
    for (let x = 0; x < row.length; x++)
      if (row[x] === '#') {
        top = Math.min(top, y);
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
  });
  return { top, left, right };
}

/** Second frame: squash by dropping the top row one pixel (simple breathing). */
function squash(s: Sprite): Sprite {
  const b = bounds(s);
  return s.map((_, y) => (y <= b.top ? '.'.repeat(16) : y === b.top + 1 ? s[b.top] : s[y]));
}

export function drawBackground(lcd: Lcd, bg: string | null, t: number): void {
  if (!bg) return;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let on = false;
      if (bg === 'punkte') on = x % 6 === 0 && (y + (Math.floor(x / 6) % 2) * 3) % 6 === 0;
      else if (bg === 'sterne') on = (x * 7 + y * 13) % 41 === 0 || ((x * 3 + y * 5) % 67 === 0 && Math.floor(t / 600) % 2 === 0);
      else if (bg === 'wiese') on = (y === 29 || (y === 28 && x % 3 === 0)) || ((x * 11 + y * 3) % 53 === 0 && y > 20);
      else if (bg === 'wellen') on = y > 26 && (y - 27) === Math.round(1 + Math.sin((x + t / 300) / 2));
      if (on) lcd.px(x, y, 2);
    }
}

export function drawPet(lcd: Lcd, look: Look, x: number, y: number, frame: number, flip: boolean): void {
  const base = PETS[look.form];
  const s = frame % 2 && look.form !== 'egg' ? squash(base) : base;
  lcd.sprite(s, x, y, { flip });
  const b = bounds(s);
  if (look.hat && HATS[look.hat]) {
    const hat = HATS[look.hat];
    const w = hat[0].length;
    const left = flip ? 15 - b.right : b.left;
    const right = flip ? 15 - b.left : b.right;
    const cx = Math.round(x + (left + right) / 2 - (w - 1) / 2);
    lcd.sprite(hat, cx, y + b.top - hat.length, { flip });
  }
  if (look.senior) lcd.sprite(CANE, flip ? x - 1 : x + 15, y + 9, { flip });
}

export interface SceneState {
  x: number;
  dir: 1 | -1;
  nextMove: number;
}

export function newSceneState(): SceneState {
  return { x: 14, dir: 1, nextMove: 0 };
}

/** One frame of the room. `now` is wall time in ms. */
export function drawRoom(lcd: Lcd, g: Game, st: SceneState, anim: Anim | null, now: number): { dark: boolean } {
  const p = g.pet;
  lcd.clear();
  const frame = Math.floor(now / 500);
  const look: Look = { form: p.form, hat: g.hat, bg: g.bg, senior: p.stage === 'senior' };
  const a = anim && now - anim.start < ANIM_MS[anim.kind] ? anim : null;
  const at = a ? now - a.start : 0;

  if (g.daycare) {
    // a little house with a sign
    lcd.textCenter('KITA', 3);
    lcd.sprite(['.....##.....', '....####....', '...######...', '..########..', '.##########.', '############', '.#........#.', '.#.##..##.#.', '.#.##..##.#.', '.#........#.', '.#..####..#.', '.#..#..#..#.', '.####..####.'], 18, 12);
    lcd.text('ZZZ', 32 + (frame % 2), 12, 2);
    return { dark: false };
  }

  if (p.stage === 'gone') {
    const bob = Math.round(Math.sin(now / 600) * 2);
    drawPet(lcd, { ...look, hat: null, senior: false }, 16, 8 + bob, 0, false);
    lcd.sprite(['..####..', '.#....#.', '..####..'], 20, 4 + bob);
    lcd.sprite(STAR, 4, 4 + (frame % 2));
    lcd.sprite(STAR, 39, 9 + ((frame + 1) % 2));
    lcd.sprite(STAR, 8, 22 + (frame % 2));
    lcd.sprite(STAR, 35, 24);
    return { dark: false };
  }

  if (p.stage === 'egg') {
    const wobble = frame % 4 === 1 ? 1 : frame % 4 === 3 ? -1 : 0;
    drawPet(lcd, look, 16 + wobble, 12, 0, false);
    return { dark: false };
  }

  drawBackground(lcd, g.bg, now);

  // lights off → dark screen
  if (!p.lightsOn) {
    if (p.asleep) {
      drawPet(lcd, look, 14, 14, 0, false);
      lcd.text('Z', 34, 8 - (frame % 2), 1);
      lcd.text('Z', 39, 4 + (frame % 2), 1);
    }
    return { dark: true };
  }

  // wandering
  let x = st.x;
  let y = 14;
  let flip = st.dir < 0;
  if (!p.asleep && !a && now >= st.nextMove) {
    st.nextMove = now + 500;
    if (Math.random() < 0.15) st.dir = st.dir > 0 ? -1 : 1;
    if (Math.random() < 0.6) st.x = Math.max(2, Math.min(p.poop ? 20 : 28, st.x + st.dir * 2));
    x = st.x;
    flip = st.dir < 0;
  }

  if (a) {
    x = 10;
    flip = false;
    switch (a.kind) {
      case 'eat': {
        const food = FOOD[a.item ?? 'meal'] ?? FOOD.meal;
        const bites = Math.min(3, Math.floor(at / 600));
        const shown = food.map((r) => (bites ? r.slice(0, Math.max(0, r.length - bites * 2)) : r));
        lcd.sprite(shown, 30, 22);
        y = 14 + (frame % 2);
        break;
      }
      case 'toy': {
        const toy = TOY[a.item ?? 'ball'] ?? TOY.ball;
        lcd.sprite(toy, 30 + Math.round(Math.sin(at / 150) * 3), 18 - Math.abs(Math.round(Math.sin(at / 200) * 8)));
        y = 14 - (frame % 2) * 2;
        break;
      }
      case 'happy':
        y = 14 - (frame % 2) * 3;
        lcd.sprite(NOTE, 30, 4 + (frame % 2));
        lcd.sprite(HEART, 36, 8 - (frame % 2));
        break;
      case 'sad':
        lcd.sprite(DROP, 28, 10 + (Math.floor(at / 200) % 4));
        break;
      case 'refuse':
        flip = frame % 2 === 0;
        lcd.sprite(ANGER, 28, 8);
        break;
      case 'clean': {
        // a wave wipes from left to right
        const wx = Math.floor((at / ANIM_MS.clean) * W);
        for (let yy = 0; yy < H; yy++) lcd.px(wx, yy, 1);
        break;
      }
      case 'heal':
        lcd.sprite(['.#.', '###', '.#.'], 30, 6 + (frame % 2));
        lcd.sprite(['.#.', '###', '.#.'], 36, 10 - (frame % 2));
        break;
      case 'hatch':
      case 'evolve': {
        if (Math.floor(at / 200) % 2 === 0) {
          lcd.clear(at < 1200 ? 1 : 0);
          return { dark: false };
        }
        break;
      }
    }
  }

  if (p.asleep) {
    drawPet(lcd, look, x, 14, 0, flip);
    lcd.text('Z', 34, 8 - (frame % 2), 1);
    lcd.text('Z', 39, 4 + (frame % 2), 1);
  } else drawPet(lcd, look, x, y, frame, flip);

  // poop on the right, stacked
  for (let i = 0; i < p.poop; i++) {
    const px = 42 - (i >> 1) * 6;
    const py = i % 2 ? 18 : 25;
    lcd.sprite(POOP, px, py - (frame % 2 && !p.asleep ? 1 : 0));
  }
  if (p.poop && frame % 2) lcd.sprite(['#.#', '...', '.#.'], 43, 14);

  if (p.sick) lcd.sprite(SICK, 2, 2 + (frame % 2));
  if (p.whim && frame % 2) lcd.sprite(ANGER, 22, 6);
  return { dark: false };
}

/**
 * Visits: drawing helpers for the visit scenes on the LCD – two pets in one room, the walk between
 * rooms, the challenge screens. Everything is drawn with the game's own sprites and fonts.
 */
import { H, W, type Lcd } from './lcd.ts';
import { bitten, blinking, drawBackground, drawPetAt, drawZzz, GROUND, petSize, type Look, type SceneState } from './scene.ts';
import { bigText, bigWidth, clipText, lcdText } from './screens.ts';
import { FOOD, HEART, HEART_SMALL, NOTE, type FrameName, type Sprite } from './sprites.ts';

/** Where the two pets stand in a room with a visitor: the left one and the right one (centre x). */
export const LEFT_X = 15;
export const RIGHT_X = 49;
/** Off-screen x for walking in / out. */
export const OFF_L = -14;
export const OFF_R = W + 14;
/** Where a gift lands: between the two pets. */
const GIFT_X = 27;

export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
export const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

/** A small house (the trip between two rooms). */
const HOUSE: Sprite = [
  '.....#.....',
  '....#+#....',
  '...#+++#...',
  '..#+++++#..',
  '.#+++++++#.',
  '###########',
  '.#.......#.',
  '.#.##..#.#.',
  '.#.##....#.',
  '.#.##....#.',
  '.#########.',
];
const STEP_A: Sprite = ['##', '#.'];
const STEP_B: Sprite = ['.#', '##'];

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  s: Sprite;
  until: number;
  v: number;
}

/** One pet as drawn in a scene. */
export interface Pose {
  look: Look;
  x: number;
  frame: FrameName;
  flip: boolean;
  lift?: number;
  /** Zzz above the head. */
  zzz?: boolean;
}

/** A pet with its shadow, standing on the ground. Returns its box. */
export function drawPose(lcd: Lcd, p: Pose, now: number): { x: number; y: number; w: number; h: number } {
  const lift = p.lift ?? 0;
  const { w } = petSize(p.look.form);
  const sw = Math.max(2, Math.round(w * 0.7) - lift);
  for (let i = 0; i < sw; i++) lcd.px(Math.round(p.x - sw / 2) + i, GROUND + 1, 2);
  const box = drawPetAt(lcd, p.look, p.x, GROUND - lift, p.frame, p.flip);
  if (p.zzz) drawZzz(lcd, box.x + box.w, box.y - 2, now);
  return box;
}

/** Breathing and blinking while standing. */
export function idleFrame(st: SceneState, now: number): FrameName {
  return blinking(st, now) ? 'blink' : Math.floor(now / 700) % 2 ? 'idle1' : 'idle0';
}

export function sleepFrame(now: number): FrameName {
  return Math.floor(now / 900) % 2 ? 'sleep0' : 'sleep1';
}

/** A walking step: frame and a 1 px bounce. */
export function walk(now: number): { frame: FrameName; lift: number } {
  const odd = Math.floor(now / 220) % 2;
  return { frame: odd ? 'idle1' : 'idle0', lift: odd };
}

/** Hopping for joy (`at` = ms since the start, `phase` shifts the hops of a second pet). */
export function hop(at: number, phase = 0): { frame: FrameName; lift: number } {
  const t = ((at + phase) % 520) / 520;
  return { frame: 'happy', lift: Math.round(Math.sin(t * Math.PI) * 5) };
}

/** The room of a pet: its background (or the plain room). */
export function drawRoomBg(lcd: Lcd, bg: string | null, now: number): void {
  lcd.clear();
  drawBackground(lcd, bg, now);
}

/** A big heart bobbing between the two pets. */
export function drawBigHeart(lcd: Lcd, now: number, x = 29, y = 5): void {
  lcd.sprite(HEART, x, y + (Math.floor(now / 260) % 2));
}

export function addHearts(fx: Particle[], now: number, x: number, y: number, notes = true): void {
  if (fx.length > 8) return;
  const s = notes && Math.random() < 0.4 ? NOTE : HEART_SMALL;
  fx.push({ x: x + (Math.random() - 0.5) * 8, y, vx: (Math.random() - 0.5) * 10, vy: -12, s, until: now + 1300, v: 1 });
}

export function drawParticles(lcd: Lcd, fx: Particle[], now: number, dt: number): Particle[] {
  const live = fx.filter((f) => f.until > now);
  for (const f of live) {
    f.x += f.vx * dt;
    f.y += f.vy * dt;
    lcd.sprite(f.s, f.x, f.y, { value: f.v });
  }
  return live;
}

const mirror = (s: Sprite): Sprite => s.map((r) => [...r].reverse().join(''));

/**
 * A gift between the two pets: falls in (0..fallMs), then is eaten from the right side (`bites` 0..4).
 * `eater` is on the right (guest view) or on the left (host view) – the bites face the eater.
 */
export function drawGift(lcd: Lcd, item: string, at: number, bites: number, eaterRight: boolean): void {
  const food = FOOD[item] ?? FOOD.apfel;
  const h = food.length;
  const land = GROUND - h + 1;
  const fall = clamp01(at / 600);
  // falls with a little bounce at the end
  let y = -h + (land + h) * fall * fall;
  if (at > 600 && at < 900) y = land - Math.round(Math.sin(((at - 600) / 300) * Math.PI) * 3);
  if (bites >= 4) return;
  if (eaterRight) lcd.sprite(bitten(mirror(food), bites), GIFT_X, y, { flip: true });
  else lcd.sprite(bitten(food, bites), GIFT_X, y);
}

/** A gift that lies there untouched (the pet sleeps). */
export function drawGiftLying(lcd: Lcd, item: string): void {
  const food = FOOD[item] ?? FOOD.apfel;
  lcd.sprite(food, GIFT_X, GROUND - food.length + 1);
}

/** The way from one room to another: the pet walks along a path towards a little house, the destination on top. */
export function drawTrip(lcd: Lcd, label: string, k: number, toRight: boolean, look: Look, now: number): void {
  lcd.clear();
  lcd.textCenter(clipText(label, W - 4), 4);
  for (let x = 0; x < W; x += 2) lcd.px(x, GROUND + 1, 2);
  // a few hills far away
  for (let x = 0; x < W; x++) lcd.px(x, Math.round(24 + Math.sin(x / 7 + 1) * 1.5), 2);
  const hx = toRight ? 51 : 2;
  lcd.sprite(HOUSE, hx, GROUND - HOUSE.length + 1);
  // the pet walks from the edge towards the house; its footsteps stay behind
  const x0 = toRight ? OFF_L + 4 : OFF_R - 4;
  const x1 = toRight ? 30 : W - 30;
  const x = x0 + (x1 - x0) * k;
  for (let i = 0; i < 8; i++) {
    const sx = toRight ? 1 + i * 5 : W - 3 - i * 5;
    if (toRight ? sx > x - 12 : sx < x + 12) break;
    const up = i % 2 === 0;
    lcd.sprite(up ? STEP_A : STEP_B, sx, up ? GROUND - 3 : GROUND - 1, { value: 2 });
  }
  const w = walk(now);
  drawPose(lcd, { look, x, frame: w.frame, lift: w.lift, flip: !toRight }, now);
}

/** The two pets small at the sides of the screen, facing each other (challenge screens). */
export function drawBusts(lcd: Lcd, left: Look, right: Look, now: number, happyLeft: boolean, happyRight: boolean): void {
  const bob = (on: boolean, ph: number) => (on ? Math.round(Math.abs(Math.sin((now + ph) / 160)) * 2) : 0);
  const fr = (on: boolean): FrameName => (on ? 'happy' : Math.floor(now / 700) % 2 ? 'idle1' : 'idle0');
  drawPetAt(lcd, left, 13, H - 2 - bob(happyLeft, 0), fr(happyLeft), false);
  drawPetAt(lcd, right, W - 13, H - 2 - bob(happyRight, 120), fr(happyRight), true);
}

/** "WARTE AUF / MIA …" */
export function drawAsk(lcd: Lcd, name: string, left: Look, right: Look, now: number): void {
  lcd.clear();
  lcd.textCenter('WARTE AUF', 3);
  lcd.textCenter(clipText(lcdText(name, 12), W - 4), 13);
  drawBusts(lcd, left, right, now, false, false);
  const n = Math.floor(now / 300) % 4;
  for (let i = 0; i < 3; i++) lcd.rect(25 + i * 6, 36, 3, 3, i < n ? 1 : 2, true);
}

/** "MIA / SAGT JA!" */
export function drawYes(lcd: Lcd, name: string, left: Look, right: Look, now: number): void {
  lcd.clear();
  lcd.textCenter(clipText(lcdText(name, 12), W - 4), 3);
  lcd.textCenter('SAGT JA!', 13);
  drawBusts(lcd, left, right, now, true, true);
}

/** 3 – 2 – 1 – LOS! (`at` in ms; COUNT_MS per number). */
export const COUNT_MS = 700;
export function drawCount(lcd: Lcd, at: number, left: Look, right: Look, now: number): void {
  lcd.clear();
  const i = Math.floor(at / COUNT_MS);
  const s = i < 3 ? String(3 - i) : 'LOS!';
  bigText(lcd, s, Math.floor((W - bigWidth(s)) / 2), 6);
  drawBusts(lcd, left, right, now, i >= 3, i >= 3);
}

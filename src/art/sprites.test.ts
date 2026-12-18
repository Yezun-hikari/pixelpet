import { describe, expect, it } from 'vitest';
import { FORM_IDS, FORMS, ITEMS, STAGE_NAME } from '../game/rules.ts';
import { newGame } from '../game/sim.ts';
import { GAMES } from '../minigames/games.ts';
import { BIG_FONT, FONT_H, SMALL_FONT } from './font.ts';
import { H, Lcd, W } from './lcd.ts';
import { ANIM_MS, drawRoom, drawVisit, newSceneState, petBounds, petSize, type AnimKind } from './scene.ts';
import { drawClock, drawMenu, drawStatus, lcdText, MENU_ROWS, menuRowAt, STATUS_PAGES } from './screens.ts';
import { ART, EYES, FOOD, FRAMES, HATS, ITEM_SIZE, MISC, MOUTHS, PETS, petFrame, petSprite, TOY, type Sprite } from './sprites.ts';

const rect = (s: Sprite) => s.length > 0 && s.every((r) => r.length === s[0].length);
const valid = (s: Sprite) => s.every((r) => /^[.#+o]*$/.test(r));

/** A canvas stand-in for drawing tests (the LCD only needs fillRect). */
function fakeCanvas(): HTMLCanvasElement {
  const ctx = { fillStyle: '', globalAlpha: 1, fillRect: () => {} };
  return { width: 0, height: 0, getContext: () => ctx } as unknown as HTMLCanvasElement;
}

describe('creatures', () => {
  it('has art for every form', () => {
    for (const f of FORM_IDS) expect(ART[f], f).toBeTruthy();
    expect(Object.keys(PETS).sort()).toEqual([...FORM_IDS].sort());
  });

  it('builds every frame as a clean rectangle', () => {
    for (const f of FORM_IDS)
      for (const fr of FRAMES)
        for (const senior of [false, true]) {
          const s = petSprite(f, fr, senior);
          expect(rect(s), `${f}/${fr}`).toBe(true);
          expect(valid(s), `${f}/${fr}`).toBe(true);
          expect(s.length, `${f}/${fr}`).toBe(ART[f].body.length);
        }
  });

  it('bodies are rectangular and squash on a straight row', () => {
    for (const f of FORM_IDS) {
      const b = ART[f].body;
      expect(rect(b), f).toBe(true);
      expect(valid(b), f).toBe(true);
      if (f !== 'egg') expect(b[ART[f].squash], `${f} squash row`).toBe(b[ART[f].squash + 1]);
    }
  });

  it('sizes fit the stage and the screen', () => {
    const range: Record<string, [number, number]> = { egg: [12, 16], baby: [9, 14], child: [13, 17], teen: [16, 21], adult: [16, 25] };
    for (const f of FORM_IDS) {
      const { w, h } = petSize(f);
      const [lo, hi] = range[FORMS[f].stage];
      expect(h, `${f} height`).toBeGreaterThanOrEqual(lo);
      expect(h, `${f} height`).toBeLessThanOrEqual(hi);
      expect(w, `${f} width`).toBeLessThanOrEqual(26);
    }
  });

  it('expressions really differ from the idle pose', () => {
    for (const f of FORM_IDS) {
      if (f === 'egg') {
        expect(petSprite(f, 'crack2')).not.toEqual(petSprite(f, 'idle0'));
        continue;
      }
      const idle = petSprite(f, 'idle0').join('\n');
      for (const fr of ['idle1', 'blink', 'eat0', 'eat1', 'happy', 'sad', 'sleep0', 'sick0'] as const)
        expect(petSprite(f, fr).join('\n'), `${f}/${fr}`).not.toBe(idle);
      expect(petSprite(f, 'idle0', true).join('\n'), `${f} senior`).not.toBe(idle);
    }
  });

  it('face parts keep one box per style', () => {
    for (const [k, style] of Object.entries(EYES)) {
      const { brow, ...states } = style;
      const sizes = new Set(Object.values(states).map((s) => `${s[0].length}x${s.length}`));
      expect(sizes.size, k).toBe(1);
      expect(rect(brow)).toBe(true);
    }
    for (const [k, style] of Object.entries(MOUTHS)) {
      const sizes = new Set(Object.values(style).map((s) => `${s[0].length}x${s.length}`));
      expect(sizes.size, k).toBe(1);
    }
    for (const f of FORM_IDS) {
      const face = ART[f].face;
      if (!face) continue;
      expect(EYES[face.eye], f).toBeTruthy();
      expect(MOUTHS[face.mouth], f).toBeTruthy();
    }
  });
});

describe('items and symbols', () => {
  it('every shop item has a sprite', () => {
    for (const it of ITEMS) {
      if (it.kind === 'food') expect(FOOD[it.id], it.id).toBeTruthy();
      if (it.kind === 'toy') expect(TOY[it.id], it.id).toBeTruthy();
      if (it.kind === 'hat') expect(HATS[it.id], it.id).toBeTruthy();
    }
    expect(FOOD.meal && FOOD.snack).toBeTruthy();
  });

  it('food and toys share one item grid', () => {
    for (const [k, sp] of Object.entries({ ...FOOD, ...TOY })) {
      expect(sp.length, k).toBe(ITEM_SIZE);
      expect(sp[0].length, k).toBe(ITEM_SIZE);
    }
    for (const id of ['diadem']) expect(HATS[id], id).toBeTruthy();
    expect(TOY.trampolin).toBeTruthy();
  });

  it('hats are big enough and sit on a clean head', () => {
    for (const [k, hat] of Object.entries(HATS)) expect(hat[0].length, k).toBeGreaterThanOrEqual(9);
    expect(Math.max(...HATS.zylinder.map((r) => r.replace(/\./g, '').length))).toBeGreaterThanOrEqual(11);
    for (const f of FORM_IDS) {
      if (f === 'egg') continue;
      const art = ART[f];
      if (art.bald) expect(art.bald.length, f).toBeLessThanOrEqual(art.hat[1] + 1);
      // nothing of the body sticks out above the hat line while a hat is worn
      const s = petFrame(f, 'idle0', false, true).sprite;
      // (inside the span of the widest hat; ears beside the hat may stay)
      const x0 = art.hat[0] - 5;
      for (let y = 0; y < art.hat[1]; y++) expect(/^[.]*$/.test(s[y].slice(x0, x0 + 11)), `${f} row ${y}`).toBe(true);
    }
  });

  it('portrait bounds hold the whole pet with its hat and cane', () => {
    for (const f of FORM_IDS)
      for (const hat of [null, ...Object.keys(HATS)])
        for (const senior of [false, true]) {
          const { w, h } = petSize(f);
          const b = petBounds({ form: f, hat, bg: null, senior }, 'idle0');
          expect(b.w, `${f}/${hat}`).toBeGreaterThanOrEqual(w - 1);
          expect(b.y + b.h, `${f}/${hat}`).toBe(h);
          if (hat && f !== 'egg') expect(b.y, `${f}/${hat}`).toBeLessThanOrEqual(ART[f].hat[1] - HATS[hat].length + 1);
        }
  });

  it('all sprites are rectangles of valid pixels', () => {
    for (const group of [FOOD, TOY, HATS, MISC])
      for (const [k, s] of Object.entries(group)) {
        expect(rect(s), k).toBe(true);
        expect(valid(s), k).toBe(true);
      }
  });
});

describe('fonts', () => {
  const needed = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ0123456789 !?.:-+/%<>';
  it('big font: every glyph is 7 rows of equal width', () => {
    for (const ch of needed) expect(BIG_FONT[ch], ch).toBeTruthy();
    for (const [k, g] of Object.entries(BIG_FONT)) {
      expect(g.length, k).toBe(FONT_H);
      expect(rect(g), k).toBe(true);
    }
  });

  it('small font: every glyph is 5 rows of equal width', () => {
    for (const ch of needed) expect(SMALL_FONT[ch], ch).toBeTruthy();
    for (const [k, g] of Object.entries(SMALL_FONT)) {
      expect(g.length, k).toBe(5);
      expect(rect(g), k).toBe(true);
    }
  });

  it('can write every game text', () => {
    const texts = [...Object.values(STAGE_NAME), ...Object.values(FORMS).map((f) => f.name), ...ITEMS.map((i) => i.name), ...GAMES.map((g) => g.lcd)];
    for (const t of texts) for (const ch of lcdText(t, 99)) expect(BIG_FONT[ch], `${t}: ${ch}`).toBeTruthy();
  });
});

describe('screens', () => {
  const lcd = new Lcd(fakeCanvas(), 2);
  const g = newGame(Date.UTC(2026, 11, 10, 13));
  g.pet.stage = 'adult';
  g.pet.form = 'stella';

  it('draws every room situation and animation without errors', () => {
    const kinds = Object.keys(ANIM_MS) as AnimKind[];
    for (const f of FORM_IDS) {
      g.pet.form = f;
      g.pet.stage = FORMS[f].stage;
      const st = newSceneState();
      for (const k of [null, ...kinds]) {
        lcd.clear();
        const t = 1_000_000;
        drawRoom(lcd, g, st, k ? { kind: k, start: t - ANIM_MS[k] / 2, item: 'apfel' } : null, t);
        expect(lcd.buf.some((v) => v), `${f}/${k}`).toBe(true);
      }
      drawVisit(lcd, { form: f, hat: 'krone', bg: 'sterne', senior: false }, st, 5000);
    }
  });

  it('menu taps hit the drawn rows', () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ label: `EINTRAG ${i}` }));
    for (let index = 0; index < items.length; index++) {
      drawMenu(lcd, items, index, 0);
      const hits = new Set<number>();
      for (let y = 0; y < H; y++) {
        const r = menuRowAt(y, index, items.length);
        if (r >= 0) hits.add(r);
      }
      expect(hits.size).toBe(MENU_ROWS);
      expect(hits.has(index)).toBe(true);
    }
    expect(menuRowAt(-5, 0, 3)).toBe(-1);
  });

  it('status page 0 keeps its columns apart and a margin on the right', () => {
    const gs = newGame(0);
    for (const f of FORM_IDS) {
      for (const stage of [FORMS[f].stage, 'senior'] as const) {
        if (f === 'egg' && stage === 'senior') continue;
        gs.pet.form = f;
        gs.pet.stage = stage;
        gs.pet.name = 'Wuschelpuschel';
        gs.pet.ageMin = 99 * 1440;
        gs.pet.weight = 999;
        drawStatus(lcd, gs, 0, 0);
        for (let y = 0; y < H; y++) for (const x of [W - 2, W - 1]) expect(lcd.buf[y * W + x], `${f}/${stage} x=${x} y=${y}`).toBe(0);
        // the gap between portrait and text column
        for (let y = 13; y < 44; y++) for (const x of [27, 28]) expect(lcd.buf[y * W + x], `${f}/${stage} gap x=${x} y=${y}`).toBe(0);
        // the portrait never touches the left edge or the page dots
        for (let y = 13; y < 44; y++) expect(lcd.buf[y * W], `${f}/${stage} left`).toBe(0);
        for (let x = 0; x < W; x++) expect(lcd.buf[43 * W + x] === 1 && lcd.buf[44 * W + x] === 1, `${f} dots`).toBe(false);
      }
    }
  });

  it('status pages and clock draw', () => {
    for (let p = 0; p < STATUS_PAGES; p++) {
      drawStatus(lcd, g, p, 0);
      expect(lcd.buf.some((v) => v)).toBe(true);
    }
    drawClock(lcd, Date.UTC(2026, 11, 10, 13, 5));
    expect(lcd.buf.some((v) => v)).toBe(true);
    expect(W).toBe(64);
    expect(H).toBe(48);
  });

  it('games keep their rules and reach a result', () => {
    for (const info of GAMES) {
      const game = info.create(0);
      const look = { form: 'pip' as const, hat: null, bg: null, senior: false };
      let t = 0;
      game.press('a', true, t);
      game.press('a', false, t);
      for (; t < 600_000 && !game.result; t += 50) {
        game.frame(lcd, t, look);
        if (t % 1000 === 0) {
          game.press('b', true, t);
          game.press('b', false, t + 10);
        }
      }
      expect(game.result, info.id).not.toBeNull();
      expect(game.result!.coins).toBeGreaterThanOrEqual(0);
    }
  });
});

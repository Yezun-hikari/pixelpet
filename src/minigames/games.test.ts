import { describe, expect, it } from 'vitest';
import { textWidth } from '../art/lcd.ts';
import type { Lcd } from '../art/lcd.ts';
import { FORM_IDS } from '../game/rules.ts';
import type { FormId } from '../game/types.ts';
import type { Sprite } from '../art/sprites.ts';
import { AIRTIME, BIG_ROCKS, GAMES, JUMP, JumpSim, jumpSpeed, ROCKS, stonesFor, TEXT_MAX } from './games.ts';

/** A drawing stand-in: the games only need the LCD calls to exist. */
const lcd = new Proxy({}, { get: () => () => 0 }) as unknown as Lcd;
const FORMS = FORM_IDS.filter((f) => f !== 'egg');

/** Deterministic random numbers (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How long before it reaches the pet a single stone is placed (ms). */
const LEAD = AIRTIME + 400;

function single(form: FormId, senior: boolean, stone: Sprite, score: number): { sim: JumpSim; x0: number } {
  const sim = new JumpSim(form, senior, false, 0);
  sim.manual = true;
  sim.score = score;
  const x0 = sim.petX + sim.w + (jumpSpeed(score) * LEAD) / 1000;
  sim.place(x0, stone);
  return { sim, x0 };
}

/** Plays frames at `fps`; the button is pressed at `presses` (ms, between frames like real touch events). */
function play(sim: JumpSim, fps: number, presses: number[], until: (s: JumpSim) => boolean, maxMs = 8000): boolean {
  const queue = [...presses].sort((a, b) => a - b);
  for (let f = 1; f * (1000 / fps) < maxMs; f++) {
    const T = f * (1000 / fps);
    while (queue.length && queue[0] <= T) sim.press(queue.shift()!);
    sim.advance(T);
    if (sim.hit !== null) return false;
    if (until(sim)) return true;
  }
  return false;
}

const clears = (form: FormId, senior: boolean, stone: Sprite, score: number, at: number, fps: number) => {
  const { sim } = single(form, senior, stone, score);
  return play(sim, fps, [at], (s) => s.score > score);
};

/** The range of press times (ms after the stone appears) that clear it: found by a coarse scan, then bisection. */
function window(form: FormId, senior: boolean, stone: Sprite, score: number, fps = 60): { lo: number; hi: number } | null {
  const ok = (t: number) => clears(form, senior, stone, score, t, fps);
  let any = -1;
  for (let t = 0; t <= LEAD; t += 40) if (ok(t)) {
    any = t;
    break;
  }
  if (any < 0) return null;
  const edge = (good: number, bad: number) => {
    while (Math.abs(good - bad) > 1) {
      const m = (good + bad) / 2;
      if (ok(m)) good = m;
      else bad = m;
    }
    return good;
  };
  // the far edge: scan forward in 40 ms steps until it fails, then bisect
  let far = any;
  while (far + 40 <= LEAD + 1500 && ok(far + 40)) far += 40;
  return { lo: edge(any, any - 40), hi: edge(far, far + 40) };
}

const centres = new Map<string, number>();
function centre(form: FormId, stone: Sprite, score: number): number {
  const key = `${form}/${stonesFor(form).indexOf(stone)}/${score}`;
  let c = centres.get(key);
  if (c === undefined) {
    const w = window(form, false, stone, score)!;
    c = (w.lo + w.hi) / 2;
    centres.set(key, c);
  }
  return c;
}

describe('Hüpfen', () => {
  it('gives every form a generous window for every stone (60 and 30 fps)', () => {
    const worst: Record<string, number> = {};
    for (const f of FORMS)
      for (const senior of [false, true])
        for (const stone of [...ROCKS, ...BIG_ROCKS])
          for (const score of [0, 8, 16, 24])
            for (const fps of [60, 30]) {
              if (senior && fps === 30) continue;
              const w = window(f, senior, stone, score, fps);
              const ms = w ? w.hi - w.lo : 0;
              const need = score <= 8 ? 400 : 300;
              expect(ms, `${f}${senior ? ' senior' : ''} stone ${stone.join('/')} score ${score} @${fps}`).toBeGreaterThanOrEqual(need);
              worst[f] = Math.min(worst[f] ?? 1e9, ms);
            }
    console.log('smallest windows (ms):', JSON.stringify(worst));
  }, 120_000);

  it('a press shortly before landing jumps right on landing', () => {
    const sim = new JumpSim('kiko', false, false, 0);
    sim.manual = true;
    sim.press(100);
    sim.advance(100 + AIRTIME - 100);
    expect(sim.grounded).toBe(false);
    sim.press(sim.t); // ~100 ms before landing
    sim.advance(100 + AIRTIME + 60);
    expect(sim.landedAt).not.toBeNull();
    expect(sim.grounded).toBe(false); // already up again
    // a press long before landing is forgotten
    const s2 = new JumpSim('kiko', false, false, 0);
    s2.manual = true;
    s2.press(100);
    s2.advance(400);
    s2.press(400);
    s2.advance(100 + AIRTIME + 60);
    expect(s2.grounded).toBe(true);
  });

  it('leaves room between stones: air time + rest, and a perfect player clears every pair', () => {
    for (const f of FORMS) {
      const set = stonesFor(f);
      for (let score = 0; score <= 24; score++) {
        const probe = new JumpSim(f, false, false, 0);
        expect(probe.gapMs(score, 0)).toBeGreaterThanOrEqual(AIRTIME + JUMP.rest);
        for (const a of set)
          for (const b of set) {
            const { sim, x0 } = single(f, false, a, score);
            const gapPx = (jumpSpeed(score + 1) * sim.gapMs(score, 0)) / 1000;
            sim.place(x0 + gapPx, b);
            // jump for each stone at its own window centre (the second one arrives gapPx later)
            const t1 = centre(f, a, score);
            const xb = x0 + gapPx;
            // time until stone b reaches the start position of a: first at speed(score), then speed(score+1) after a passed
            const passA = sim.petX - x0 - a[0].length; // (negative) distance stone a travels until it is passed
            const dA = -passA;
            const tPass = (dA / jumpSpeed(score)) * 1000;
            const tB = tPass + ((xb - x0 - dA) / jumpSpeed(score + 1)) * 1000;
            const t2 = tB + centre(f, b, score + 1);
            expect(play(sim, 60, [t1, t2], (s) => s.score >= score + 2, 20000), `${f} score ${score} ${a.join('/')} + ${b.join('/')}`).toBe(true);
          }
      }
    }
  }, 60_000);

  it('a human-like player (±90 ms noise, 60 ms latency) reaches 8 jumps almost always', () => {
    const rates: Record<string, string> = {};
    for (const f of FORMS) {
      const set = stonesFor(f);
      for (const fps of [60, 30]) {
        let wins = 0;
        for (let run = 0; run < 200; run++) {
          const rand = rng(1000 * run + fps);
          const noise = rng(7 + 31 * run + fps);
          const sim = new JumpSim(f, false, false, 0, rand);
          const aimed = new Set<object>();
          const queue: number[] = [];
          let ok = false;
          for (let fr = 1; fr < fps * 60; fr++) {
            const T = fr * (1000 / fps);
            while (queue.length && queue[0] <= T) sim.press(queue.shift()!);
            sim.advance(T);
            if (sim.hit !== null) break;
            if (sim.score >= 8) {
              ok = true;
              break;
            }
            // the bot looks at the next stone and presses when it reaches the window centre (as seen on a frame)
            const st = sim.stones.find((s) => !s.passed && !aimed.has(s));
            if (st) {
              const c = centre(f, st.s, sim.score);
              const x0 = sim.petX + sim.w + (jumpSpeed(sim.score) * LEAD) / 1000;
              const xAim = x0 - (jumpSpeed(sim.score) * c) / 1000;
              if (st.x <= xAim) {
                aimed.add(st);
                queue.push(T + 60 + (noise() * 2 - 1) * 90);
                queue.sort((a, b) => a - b);
              }
            }
          }
          if (ok) wins++;
        }
        rates[`${f}@${fps}`] = `${wins / 2}%`;
        expect(wins, `${f} @${fps} fps`).toBeGreaterThanOrEqual(190);
      }
      void set;
    }
    console.log('bot success:', JSON.stringify(rates));
  }, 60_000);
});

describe('minigames', () => {
  it('titles and help lines keep a margin on the LCD', () => {
    for (const info of GAMES) {
      const g = info.create(0) as unknown as { title: string; tips: [string, string] };
      expect(textWidth(g.title), info.id).toBeLessThanOrEqual(TEXT_MAX);
      for (const t of g.tips) expect(textWidth(t, 'small'), `${info.id}: ${t}`).toBeLessThanOrEqual(TEXT_MAX);
    }
    // the result lines (widest values) and the start / continue hints
    for (const t of ['5 VON 5', '99 STERNE', 'SUPER! 25', '99 SPRÜNGE', 'WEITER', 'A/B', 'LOS']) expect(textWidth(t, 'small'), t).toBeLessThanOrEqual(TEXT_MAX);
  });

  it('rules for the message line stay short (two lines plus "· C: Ende" fit at 360 px and in landscape at 640×360)', () => {
    // 53 characters were measured in the browser to fit the narrowest message line (640×360: 205 px)
    for (const info of GAMES) expect(info.help.length, info.help).toBeLessThanOrEqual(53);
  });

  it('Hüpfen runs through the game API at 30 fps and ends', () => {
    const g = GAMES[3].create(0);
    const look = { form: 'stella' as const, hat: 'krone', bg: null, senior: true };
    g.press('a', true, 0);
    let t = 0;
    for (; t < 120_000 && !g.over; t += 1000 / 30) g.frame(lcd, t, look);
    expect(g.over).toBe(true);
  });

  it('reports the result screen through `over`', () => {
    const g = GAMES[0].create(0);
    expect(g.over).toBe(false);
    (g as unknown as { finish: (w: boolean, c: number, l: string, n: number) => void }).finish(true, 4, '4 VON 5', 0);
    expect(g.over).toBe(true);
    expect(g.result).toBeNull();
    g.press('a', true, 1000);
    expect(g.result).toEqual({ won: true, coins: 4 });
  });
});

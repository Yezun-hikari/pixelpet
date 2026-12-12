import { describe, expect, it } from 'vitest';
import type { Look } from '../art/scene.ts';
import { AIRTIME } from './games.ts';
import {
  Course,
  COURSE_STONES,
  CourseSim,
  createDuel,
  HochTiefDuel,
  HuepfenDuel,
  mirror,
  rng,
  SterneDuel,
  WohinDuel,
  type Duel,
  type DuelSetup,
  type GameId,
  type Move,
  type Outcome,
} from './duel.ts';

const tofu: Look = { form: 'pino', hat: 'muetze', bg: null, senior: false };
const flocke: Look = { form: 'stella', hat: null, bg: 'wiese', senior: false };
const START = 1000;

/** Both devices of one duel: the same seed, each sees itself as "me". */
function pair(game: GameId, seed: number, a = tofu, b = flocke): [Duel, Duel] {
  const sa: DuelSetup = { seed, start: START, me: a, opp: b, oppName: 'mia' };
  const sb: DuelSetup = { seed, start: START, me: b, opp: a, oppName: 'yezun' };
  return [createDuel(game, sa), createDuel(game, sb)];
}

type Bot = (d: Duel, now: number) => void;

/**
 * Plays a duel on two devices at 60 fps; moves travel with a delay (`lag`: ms for each message, may reorder them).
 * Returns the moves each side sent.
 */
function play(a: Duel, b: Duel, botA: Bot, botB: Bot, lag: (r: () => number) => number = () => 0, seed = 1, max = 180_000): [Move[], Move[]] {
  const r = rng(seed * 7 + 3);
  const queue: { at: number; to: Duel; m: Move }[] = [];
  const sent: [Move[], Move[]] = [[], []];
  for (let now = START; now < START + max && !(a.outcome && b.outcome); now += 1000 / 60) {
    botA(a, now);
    botB(b, now);
    a.update(now);
    b.update(now);
    for (const m of a.take()) {
      sent[0].push(m);
      queue.push({ at: now + lag(r), to: b, m });
    }
    for (const m of b.take()) {
      sent[1].push(m);
      queue.push({ at: now + lag(r), to: a, m });
    }
    // deliver what is due, in the order it arrives
    queue.sort((x, y) => x.at - y.at);
    while (queue.length && queue[0].at <= now) {
      const q = queue.shift()!;
      q.to.remote(q.m);
    }
  }
  return sent;
}

/** Both devices agree: mirrored outcome and score. */
function agree(a: Duel, b: Duel): Outcome {
  expect(a.outcome).not.toBeNull();
  expect(b.outcome).toBe(mirror(a.outcome!));
  expect(a.me).toBe(b.opp);
  expect(a.opp).toBe(b.me);
  return a.outcome!;
}

const press = (k: 'a' | 'b'): Bot => (d, now) => {
  d.press(k, true, now);
  d.press(k, false, now);
};
/** The right answer of the current round (a player who knows it). */
const answerOf = (d: Duel): -1 | 1 => {
  const x = d as unknown as { answer(i: number): -1 | 1; i: number };
  return x.answer(x.i);
};
const right: Bot = (d, now) => d.press(answerOf(d) < 0 ? 'a' : 'b', true, now);
const wrong: Bot = (d, now) => d.press(answerOf(d) < 0 ? 'b' : 'a', true, now);

describe('duel: rounds (Wohin?, Hoch oder tief)', () => {
  it('rng is deterministic', () => {
    const x = rng(42);
    const y = rng(42);
    for (let i = 0; i < 20; i++) expect(x()).toBe(y());
  });

  it('both devices agree on the result, also with lag; both outcomes happen', () => {
    for (const game of ['richtung', 'hochtief'] as const) {
      const seen = new Set<Outcome>();
      for (let seed = 1; seed < 60; seed++) {
        const [a, b] = pair(game, seed);
        play(a, b, press('a'), press('b'), (r) => r() * 600, seed);
        seen.add(agree(a, b));
        expect(a.me + a.opp).toBeLessThanOrEqual(12);
      }
      expect(seen.has('win') && seen.has('lose')).toBe(true);
    }
  });

  it('the same guesses on both sides: tied after five rounds, a sixth decides nothing, a draw', () => {
    for (const game of ['richtung', 'hochtief'] as const) {
      const [a, b] = pair(game, 5);
      play(a, b, press('a'), press('a'));
      expect(agree(a, b)).toBe('draw');
      expect((a as WohinDuel).round[1]).toBe(6);
      expect(a.me).toBe(a.opp);
    }
  });

  it('a tie after five rounds: the sixth round decides', () => {
    for (const game of ['richtung', 'hochtief'] as const) {
      // A is right in rounds 0..4 except one, B wrong in exactly one other: 4:4, then A right and B wrong in round 6
      const [a, b] = pair(game, 11);
      const botA: Bot = (d, now) => ((d as WohinDuel).round[0] === 1 ? wrong(d, now) : right(d, now));
      const botB: Bot = (d, now) => ((d as WohinDuel).round[0] === 2 || (d as WohinDuel).round[0] === 5 ? wrong(d, now) : right(d, now));
      play(a, b, botA, botB);
      expect(agree(a, b)).toBe('win');
      expect([a.me, a.opp]).toEqual([5, 4]);
      expect((a as WohinDuel).round[1]).toBe(6);
    }
  });

  it('no sixth round when five decide; the right player wins', () => {
    const [a, b] = pair('hochtief', 3);
    play(a, b, right, wrong);
    expect(agree(a, b)).toBe('win');
    expect([a.me, a.opp]).toEqual([5, 0]);
    expect((a as HochTiefDuel).round[1]).toBe(5);
  });

  it('a round waits for the other guess; one guess per round; odd moves are ignored', () => {
    const a = pair('richtung', 9)[0] as WohinDuel;
    a.press('a', true);
    a.press('b', true);
    expect(a.take()).toEqual([{ k: 'guess', r: 0, g: -1 }]);
    a.update(START + 5000);
    expect(a.round[0]).toBe(0);
    a.remote({ k: 'guess', r: 7, g: 1 });
    a.remote({ k: 'score', n: 3 });
    a.update(START + 5001);
    expect(a.round[0]).toBe(0);
    // the other player's guess for the next round may come early: it waits for its round
    a.remote({ k: 'guess', r: 1, g: 1 });
    a.remote({ k: 'guess', r: 0, g: 1 });
    a.remote({ k: 'guess', r: 0, g: -1 });
    a.update(START + 5002);
    a.update(START + 7000);
    expect(a.round[0]).toBe(1);
    expect(a.me + a.opp).toBe(1);
  });
});

describe('duel: Sternenfang', () => {
  /** Walks back and forth (each player with its own rhythm). */
  const walker =
    (ms: number): Bot =>
    (d, now) => {
      const left = Math.floor(now / ms) % 2 === 0;
      d.press('a', left, now);
      d.press('b', !left, now);
    };

  it('25 s each, live score of the other one, the finals decide; both devices agree', () => {
    const seen = new Set<Outcome>();
    for (let seed = 1; seed < 30; seed++) {
      const [a, b] = pair('sterne', seed);
      play(a, b, walker(1800), walker(1300), (r) => 50 + r() * 300, seed, 60_000);
      seen.add(agree(a, b));
      expect(a.me).toBeLessThanOrEqual((a as SterneDuel).count);
      expect(a.endAt).toBeGreaterThanOrEqual(START + 25_000);
    }
    expect(seen.has('win') && seen.has('lose')).toBe(true);
  });

  it('the other player scores live', () => {
    const [a, b] = pair('sterne', 4);
    let mid = -1;
    play(a, b, walker(1800), (d, now) => {
      walker(1300)(d, now);
      if (mid < 0 && now > START + 13_000) mid = a.opp;
    });
    expect(mid).toBeGreaterThan(0);
    expect(a.opp).toBeGreaterThan(mid);
  });

  it('waits for the other final; a score above the number of stars is capped', () => {
    const d = new SterneDuel({ seed: 2, start: START, me: tofu, opp: flocke, oppName: 'mia' });
    for (let t = START; t <= START + 26_000; t += 16) d.update(t);
    expect(d.outcome).toBeNull();
    d.remote({ k: 'final', n: 9999 });
    d.update(START + 26_100);
    expect(d.opp).toBe(d.count);
    expect(d.outcome).toBe(d.me === d.count ? 'draw' : 'lose');
    // nothing changes after the final
    d.remote({ k: 'final', n: 0 });
    expect(d.opp).toBe(d.count);
  });

  it('a draw on the same number of stars', () => {
    const [a, b] = pair('sterne', 8);
    play(a, b, () => {}, () => {});
    expect(agree(a, b)).toBe(a.me === a.opp ? 'draw' : a.me > a.opp ? 'win' : 'lose');
    // nobody moved: both stand in the middle, the same stars
    expect(a.me).toBe(a.opp);
  });
});

describe('duel: Hüpfen', () => {
  /** Jumps when the next stone's centre is half an air time away; stones for which `late(n)` (n-th stone) are jumped too late. */
  const jumper = (late: (n: number) => boolean = () => false): Bot => {
    const lead = new WeakMap<object, number>();
    const done = new WeakSet<object>();
    let n = 0;
    return (d, now) => {
      const [m] = (d as HuepfenDuel).sims;
      const st = m.stones.find((x) => !x.passed && !done.has(x));
      if (!st || !m.grounded) return;
      if (!lead.has(st)) lead.set(st, late(n++) ? 0.15 : 1);
      if (st.x + st.s[0].length / 2 - m.px <= ((m.speed * AIRTIME) / 2000) * lead.get(st)!) {
        done.add(st);
        d.press('a', true, now);
      }
    };
  };

  it('the same course for the same seed (fair for both pets)', () => {
    expect(new Course(7, ['pino', 'stella']).at).toEqual(new Course(7, ['stella', 'pino']).at);
    const [a, b] = pair('huepfen', 7);
    expect((a as HuepfenDuel).course.at).toEqual((b as HuepfenDuel).course.at);
  });

  it('two perfect players: both through the whole course, a draw, nobody stumbled', () => {
    for (let seed = 1; seed < 6; seed++) {
      const [a, b] = pair('huepfen', seed);
      play(a, b, jumper(), jumper(), (r) => r() * 300, seed);
      expect(agree(a, b)).toBe('draw');
      expect(a.me).toBe(COURSE_STONES);
      expect((a as HuepfenDuel).stumbled).toBeNull();
    }
  });

  it('who never jumps stumbles first and loses', () => {
    const [a, b] = pair('huepfen', 3);
    play(a, b, () => {}, jumper());
    expect(agree(a, b)).toBe('lose');
    expect((a as HuepfenDuel).stumbled).toBe('me');
    expect((b as HuepfenDuel).stumbled).toBe('opp');
    expect(b.me).toBeGreaterThan(b.opp);
  });

  it('both stumble at the same stone: a draw', () => {
    const [a, b] = pair('huepfen', 3);
    play(a, b, () => {}, () => {});
    expect(agree(a, b)).toBe('draw');
    expect(a.me).toBe(0);
    expect((a as HuepfenDuel).stumbled).toBe('both');
  });

  it('players who jump too late now and then: both devices agree, with lag and reordering; the winner cleared more stones', () => {
    const forms = ['pino', 'stella', 'schlumpi', 'mampf'] as const;
    const seen = new Set<Outcome>();
    let seed = 1;
    for (const fa of forms)
      for (const fb of forms) {
        for (let k = 0; k < 2; k++, seed++) {
          const la: Look = { form: fa, hat: 'muetze', bg: null, senior: false };
          const lb: Look = { form: fb, hat: null, bg: null, senior: false };
          const [a, b] = pair('huepfen', seed, la, lb);
          const ra = rng(seed * 31);
          const rb = rng(seed * 37);
          // up to 700 ms per message: jumps and positions come out of order
          play(a, b, jumper(() => ra() < 0.07), jumper(() => rb() < 0.07), (r) => r() * 700, seed);
          const o = agree(a, b);
          seen.add(o);
          if (o === 'win') expect(a.me).toBeGreaterThan(a.opp);
          if (o === 'lose') expect(a.opp).toBeGreaterThan(a.me);
          if (o === 'draw') expect(a.me).toBe(a.opp);
        }
      }
    expect(seen.has('win') && seen.has('lose')).toBe(true);
  });

  it("the other device replays a run exactly from its jump times", () => {
    for (let seed = 1; seed < 8; seed++) {
      const [a, b] = pair('huepfen', seed);
      const [, sentB] = play(a, b, jumper((i) => i === 6 + seed), jumper(), (r) => r() * 500, seed);
      const own = (b as HuepfenDuel).sims[0];
      const replay = new CourseSim(flocke, (a as HuepfenDuel).course);
      for (const m of sentB) if (m.k === 'jump') replay.press(m.t);
      while (replay.t < own.t && replay.step1());
      expect([replay.t, replay.dist, replay.score, replay.hit]).toEqual([own.t, own.dist, own.score, own.hit]);
    }
  });

  it('the ghost runs beside the own pet, both on the screen', () => {
    const forms = ['pino', 'stella', 'schlumpi', 'mampf'] as const;
    for (const fa of forms)
      for (const fb of forms) {
        const d = new HuepfenDuel({ seed: 1, start: START, me: { form: fa, hat: null, bg: null, senior: false }, opp: { form: fb, hat: null, bg: null, senior: false }, oppName: 'mia' });
        const [m] = d.sims;
        const gx = d.ghostX();
        expect(gx).toBeGreaterThanOrEqual(m.petX + m.w + 3);
        expect(gx).toBeLessThanOrEqual(64 - 6);
      }
  });

  it('a jump before the start or a time beyond the play time is ignored by the protocol, out-of-order jumps replay', () => {
    const [a] = pair('huepfen', 2) as [HuepfenDuel, Duel];
    a.remote({ k: 'jump', t: 900 });
    a.remote({ k: 'jump', t: 300 });
    a.remote({ k: 'at', t: 1500 });
    const [, g] = a.sims;
    const ref = new CourseSim(flocke, a.course);
    ref.press(300);
    ref.press(900);
    while (ref.t + 1e-9 < g.t && ref.step1());
    expect([g.t, g.dist, g.score]).toEqual([ref.t, ref.dist, ref.score]);
  });
});

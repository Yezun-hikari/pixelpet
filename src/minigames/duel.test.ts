import { describe, expect, it } from 'vitest';
import type { Look } from '../art/scene.ts';
import { parseMove } from '../online/protocol.ts';
import {
  COURSE_MAX,
  courseRun,
  createDuel,
  HochTiefDuel,
  HuepfenDuel,
  MAX_PLAY_MS,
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
import { AIRTIME, Course } from './jump.ts';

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
  /**
   * A player: jumps when the next stone's centre is half an air time away, holds B while a bird comes and lets go
   * once it has passed. `jumps` / `ducks`: whether it does that at all; `late(n)`: the n-th obstacle is met too late.
   */
  const runner = (o: { jumps?: boolean; ducks?: boolean; late?: (n: number) => boolean } = {}): Bot => {
    const { jumps = true, ducks = true, late = () => false } = o;
    const lateFor = new Map<number, boolean>();
    let held = false;
    return (d, now) => {
      const [m] = (d as HuepfenDuel).sims;
      if (m.hit !== null) return;
      const st = m.obs.find((x) => !x.passed);
      if (st && !lateFor.has(st.i)) lateFor.set(st.i, late(st.i));
      const isLate = st ? lateFor.get(st.i)! : false;
      if (st?.o.kind === 'bird') {
        if (ducks && !held && m.xOf(st.o) - (m.petX + m.w) <= m.speed * (isLate ? -0.05 : 0.3)) {
          held = true;
          d.press('b', true, now);
        }
        return;
      }
      if (held) {
        held = false;
        d.press('b', false, now);
      }
      if (!jumps || !st || !m.grounded) return;
      if (m.xOf(st.o) + st.o.s[0].length / 2 - m.px <= ((m.speed * AIRTIME) / 2000) * (isLate ? 0.15 : 1)) {
        d.press('a', true, now);
        d.press('a', false, now);
      }
    };
  };

  it('the same course for the same seed (fair for both pets)', () => {
    const [a, b] = pair('huepfen', 7) as [HuepfenDuel, HuepfenDuel];
    for (let i = 0; i < 100; i++) expect(a.course.get(i)).toEqual(b.course.get(i));
    expect(new Course(7, ['pino', 'stella']).get(40)).toEqual(new Course(7, ['stella', 'pino']).get(40));
  });

  it('two perfect players: both to the end of the course, a draw, nobody out; the course always ends', () => {
    for (let seed = 1; seed < 3; seed++) {
      const [a, b] = pair('huepfen', seed);
      play(a, b, runner(), runner(), (r) => 40 + r() * 150, seed, MAX_PLAY_MS);
      expect(agree(a, b)).toBe('draw');
      expect(a.me).toBe(COURSE_MAX);
      expect((a as HuepfenDuel).stumbled).toBeNull();
      expect(a.endAt - START).toBeLessThan(MAX_PLAY_MS);
    }
  }, 120_000);

  it('who never presses is out at the first stone and loses', () => {
    const [a, b] = pair('huepfen', 3);
    play(a, b, () => {}, runner());
    expect(agree(a, b)).toBe('lose');
    expect(a.me).toBe(0);
    expect((a as HuepfenDuel).stumbled).toBe('me');
    expect((b as HuepfenDuel).stumbled).toBe('opp');
    expect(b.me).toBeGreaterThan(b.opp);
  });

  it('out on a stone or on a bird: the one further along wins (it stops once ahead), the other device saw the same', () => {
    // course 5: stone, stone, bird, …  A only ducks: out at the first stone; B only jumps: out at the first bird
    const [a, b] = pair('huepfen', 5) as [HuepfenDuel, HuepfenDuel];
    expect(a.course.get(2).kind).toBe('bird');
    play(a, b, runner({ jumps: false }), runner({ ducks: false }), (r) => r() * 400, 5);
    expect(agree(a, b)).toBe('lose');
    // B needs to get past only one more obstacle than A's final 0
    expect([a.me, a.opp]).toEqual([0, 1]);
    expect(a.sims[0].hitKind).toBe('stone');
    expect(b.sims[0].hit).toBeNull();
    expect(b.sims[1].hitKind).toBe('stone');
    // A only jumps (out at the bird after 2), B plays well: B wins 3:2
    const [c, d] = pair('huepfen', 5) as [HuepfenDuel, HuepfenDuel];
    play(c, d, runner({ ducks: false }), runner(), (r) => r() * 400, 5);
    expect(agree(c, d)).toBe('lose');
    expect([c.me, c.opp]).toEqual([2, 3]);
    expect(c.sims[0].hitKind).toBe('bird');
    expect(d.sims[1].hitKind).toBe('bird');
    expect(c.stumbled).toBe('me');
  });

  it('both out at the same obstacle: a draw', () => {
    for (const seed of [3, 4]) {
      const [a, b] = pair('huepfen', seed);
      play(a, b, () => {}, () => {});
      expect(agree(a, b)).toBe('draw');
      expect(a.me).toBe(0);
      expect((a as HuepfenDuel).stumbled).toBe('both');
    }
    // both jump only: both out at the first bird
    const [a, b] = pair('huepfen', 9) as [HuepfenDuel, HuepfenDuel];
    play(a, b, runner({ ducks: false }), runner({ ducks: false }), (r) => r() * 500, 9);
    expect(agree(a, b)).toBe('draw');
    expect(a.me).toBe(2);
    expect(a.sims[0].hitKind).toBe('bird');
  });

  it('players who miss now and then (16 pairs of forms, long runs): both devices agree, also with lag and reordering', () => {
    const forms = ['pino', 'stella', 'schlumpi', 'mampf'] as const;
    const seen = new Set<Outcome>();
    let longest = 0;
    let seed = 1;
    for (const fa of forms)
      for (const fb of forms) {
        for (let k = 0; k < 2; k++, seed++) {
          const la: Look = { form: fa, hat: 'muetze', bg: null, senior: k === 1 };
          const lb: Look = { form: fb, hat: null, bg: null, senior: false };
          const [a, b] = pair('huepfen', seed, la, lb);
          const ra = rng(seed * 31);
          const rb = rng(seed * 37);
          // up to 700 ms per message: inputs and positions come out of order
          play(a, b, runner({ late: () => ra() < 0.04 }), runner({ late: () => rb() < 0.04 }), (r) => r() * 700, seed, MAX_PLAY_MS);
          const o = agree(a, b);
          seen.add(o);
          longest = Math.max(longest, a.me, a.opp);
          if (o === 'win') expect(a.me).toBeGreaterThan(a.opp);
          if (o === 'lose') expect(a.opp).toBeGreaterThan(a.me);
          if (o === 'draw') expect(a.me).toBe(a.opp);
        }
      }
    expect(seen.has('win') && seen.has('lose')).toBe(true);
    expect(longest).toBeGreaterThan(30);
  }, 120_000);

  it('the other device replays a run exactly from its inputs (jumps and ducks)', () => {
    for (let seed = 1; seed < 8; seed++) {
      const [a, b] = pair('huepfen', seed);
      const [, sentB] = play(a, b, runner({ late: (i) => i === 8 + seed }), runner({ late: (i) => i === 12 + seed }), (r) => r() * 500, seed);
      const own = (b as HuepfenDuel).sims[0];
      const replay = courseRun(flocke, (a as HuepfenDuel).course);
      const inputs = sentB.filter((m) => m.k === 'jump' || m.k === 'duck' || m.k === 'rise');
      expect(inputs.some((m) => m.k === 'duck')).toBe(true);
      expect(inputs.map((m) => (m as { n: number }).n)).toEqual(inputs.map((_, i) => i));
      for (const m of inputs) if (m.k === 'jump' || m.k === 'duck' || m.k === 'rise') replay.input(m.k, m.t);
      while (replay.t < own.t && replay.step1());
      expect([replay.t, replay.dist, replay.score, replay.hit, replay.hitKind]).toEqual([own.t, own.dist, own.score, own.hit, own.hitKind]);
    }
  });

  it('inputs that come late, twice or out of order give the same replay as in order', () => {
    // a real run's inputs, then delivered shuffled with the positions in between
    const [a, b] = pair('huepfen', 21);
    const [, sentB] = play(a, b, runner(), runner({ late: (i) => i === 30 }), () => 0, 21);
    const inputs = sentB.filter((m) => m.k !== 'final');
    const end = (b as HuepfenDuel).sims[0];
    for (let trial = 0; trial < 5; trial++) {
      const r = rng(trial + 1);
      const order = inputs.map((m, i) => ({ m, key: i + (r() - 0.5) * 30 })).sort((x, y) => x.key - y.key);
      const d = pair('huepfen', 21)[0] as HuepfenDuel;
      for (const { m } of order) {
        d.remote(m);
        if (r() < 0.2) d.remote(m);
      }
      const g = d.sims[1];
      expect([g.score, g.hit, g.hitKind]).toEqual([end.score, end.hit, end.hitKind]);
    }
  });

  it('the ghost runs beside the own pet, both on the screen, and shows jumping and ducking', () => {
    const forms = ['pino', 'stella', 'schlumpi', 'mampf'] as const;
    for (const fa of forms)
      for (const fb of forms) {
        const d = new HuepfenDuel({ seed: 1, start: START, me: { form: fa, hat: null, bg: null, senior: false }, opp: { form: fb, hat: null, bg: null, senior: false }, oppName: 'mia' });
        const [m] = d.sims;
        const gx = d.ghostX();
        expect(gx).toBeGreaterThanOrEqual(m.petX + m.w + 3);
        expect(gx).toBeLessThanOrEqual(64 - 6);
      }
    // the ghost's frames while the other one plays (guessed and replayed)
    const [a, b] = pair('huepfen', 5) as [HuepfenDuel, HuepfenDuel];
    const frames = new Set<string>();
    play(a, b, (d, now) => {
      runner()(d, now);
      if (now > START + 500) frames.add((d as HuepfenDuel).ghostView().frame);
    }, runner({ late: (i) => i === 9 }));
    expect(frames.has('happy') && frames.has('duck')).toBe(true);
  });

  it('times beyond the play time and inputs without a number are dropped by the protocol; a final is capped', () => {
    expect(parseMove({ k: 'jump', t: 5 })).toBeNull();
    expect(parseMove({ k: 'duck', t: MAX_PLAY_MS + 1, n: 0 })).toBeNull();
    const d = pair('huepfen', 2)[0] as HuepfenDuel;
    d.remote({ k: 'final', n: 9999 });
    expect(d.opp).toBe(0);
    d.update(START + 1);
    expect(d.opp).toBe(COURSE_MAX);
  });
});

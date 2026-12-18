import { describe, expect, it } from 'vitest';
import { W } from '../art/lcd.ts';
import { petSize, type Look } from '../art/scene.ts';
import { HATS } from '../art/sprites.ts';
import { FORM_IDS, GAME_MAX_COINS, jumpCoins } from '../game/rules.ts';
import type { FormId } from '../game/types.ts';
import { GAME_GROUND, GAMES, JUMP_WIN, type MiniGame } from './games.ts';
import { AIRTIME, autoPlay, BIG_ROCKS, BIRD, Course, JUMP, JUMP_GROUND, JUMP_STEP, jumpSpeed, JumpSim, pair, rng, ROCKS, SPEED_CAP, STONE_HIT_W, stonesFor, type JumpInput, type Obstacle } from './jump.ts';

const FORMS = FORM_IDS.filter((f) => f !== 'egg');
const HAT_IDS = Object.keys(HATS);
const look = (form: FormId, senior = false, hat: string | null = null): Look => ({ form, hat, bg: null, senior });

/** A course with the obstacles placed by hand; `level` obstacles have already passed (they set the speed). */
class TestCourse extends Course {
  constructor(forms: FormId[], items: Obstacle[], level = 0) {
    super(0, forms);
    const self = this as unknown as { list: Obstacle[]; d: number };
    for (let i = 0; i < level; i++) self.list.push({ kind: 'stone', at: -1e6, s: ROCKS[0] });
    self.list.push(...items);
    self.d = 1e9;
  }
}

/** Where an obstacle starts so that it appears at the right edge of the screen at time 0. */
const stone = (s: string[], at = 0): Obstacle => ({ kind: 'stone', at, s });
const bird = (at = 0): Obstacle => ({ kind: 'bird', at, s: BIRD[0] });

/** Plays frames at `fps`; inputs are given at their times (between frames, like real touch events). */
function play(sim: JumpSim, fps: number, inputs: [number, 'jump' | 'duck' | 'rise'][], until: (s: JumpSim) => boolean, maxMs = 8000): boolean {
  const q = [...inputs].sort((a, b) => a[0] - b[0]);
  for (let f = 1; f * (1000 / fps) < maxMs; f++) {
    const T = f * (1000 / fps);
    while (q.length && q[0][0] <= T) {
      const [t, k] = q.shift()!;
      sim.input(k, t);
    }
    sim.advance(T);
    if (sim.hit !== null) return false;
    if (until(sim)) return true;
  }
  return false;
}

/** The latest time (ms after it appears) the right key still clears a single obstacle, and the jump window. */
function single(lk: Look, o: Obstacle, level: number, fps: number): { lo: number; hi: number } | null {
  const ok = (t: number) => {
    const sim = new JumpSim(lk, new TestCourse([lk.form], [o], level));
    const inputs: [number, 'jump' | 'duck' | 'rise'][] = o.kind === 'stone' ? [[t, 'jump']] : [[t, 'duck'], [t + 3000, 'rise']];
    return play(sim, fps, inputs, (s) => s.score > 0, 6000);
  };
  let any = -1;
  for (let t = 0; t <= 3000; t += 20)
    if (ok(t)) {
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
  let far = any;
  while (far + 20 <= 6000 && ok(far + 20)) far += 20;
  return { lo: any === 0 ? 0 : edge(any, any - 20), hi: edge(far, far + 20) };
}

describe('Hüpfen: course', () => {
  it('a seed fully defines the course, however far it is read', () => {
    const a = new Course(42, ['pino']);
    const b = new Course(42, ['pino']);
    b.get(150);
    for (let i = 0; i < 150; i++) expect(a.get(i)).toEqual(b.get(i));
    expect(new Course(43, ['pino']).get(5)).not.toEqual(a.get(5));
    // the same for both players of a duel, whoever is first
    const c = new Course(7, ['pip', 'stella']);
    const d = new Course(7, ['stella', 'pip']);
    for (let i = 0; i < 80; i++) expect(c.get(i)).toEqual(d.get(i));
    // a fixed number of draws per obstacle: other pets change sizes, never kinds, doubles or gap kinds
    const e = new Course(9, ['pip']);
    const f = new Course(9, ['mampf']);
    for (let i = 0; i < 100; i++) {
      expect(e.get(i).kind).toBe(f.get(i).kind);
      expect(e.get(i).s.length > 0 && e.get(i).s[0].length > 6).toBe(f.get(i).s[0].length > 6);
    }
  });

  it('varies the gaps (short, medium, long) and puts double stones in early; each counts as one obstacle', () => {
    const singles = new Set([...ROCKS, ...BIG_ROCKS]);
    let withDoubles = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const c = new Course(seed, ['pino']);
      const tiers = new Set<number>();
      let doubles = 0;
      for (let i = 0; i < 30; i++) {
        const o = c.get(i);
        const extra = ((c.get(i + 1).at - o.at) * 1000) / jumpSpeed(i + 1) - c.gapMs(i, o.s[0].length, 0, 0);
        const fade = Math.max(JUMP.gapMin, 1 - i / JUMP.gapFade);
        tiers.add(JUMP.gaps.findIndex(([, lo, hi]) => extra >= lo * fade - 1e-6 && extra <= hi * fade + 1e-6));
        if (o.kind === 'stone' && !singles.has(o.s)) {
          doubles++;
          expect(i).toBeGreaterThanOrEqual(JUMP.doubleAt);
          expect(o.s[0].length).toBeGreaterThan(6);
        }
      }
      expect([...tiers].sort(), `seed ${seed}`).toEqual([0, 1, 2]);
      if (doubles) withDoubles++;
    }
    expect(withDoubles).toBeGreaterThanOrEqual(27);
    // two stones side by side, bottoms in line
    expect(pair(ROCKS[0], ROCKS[1])).toEqual(['......#..', '.##..#+#.', '#++##+++#', '#########']);
  });

  it('mixes stones and birds: stones first, the first bird early, about a third birds', () => {
    let birds = 0;
    let n = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const c = new Course(seed, ['kiko']);
      expect(c.get(0).kind).toBe('stone');
      expect(c.get(1).kind).toBe('stone');
      expect(c.get(2).kind).toBe('bird');
      for (let i = 3; i < 100; i++, n++) if (c.get(i).kind === 'bird') birds++;
    }
    expect(birds / n).toBeGreaterThan(0.28);
    expect(birds / n).toBeLessThan(0.42);
    // big pets get the big stones
    expect(stonesFor(['pip'])).toBe(ROCKS);
    expect(stonesFor(['pip', 'stella'])).toBe(BIG_ROCKS);
  });

  it('gets faster with every obstacle up to a cap (less than one pixel per physics step)', () => {
    expect(jumpSpeed(0)).toBe(JUMP.speed0);
    expect(jumpSpeed(10)).toBeGreaterThan(jumpSpeed(9));
    expect(jumpSpeed(SPEED_CAP + 50)).toBe(jumpSpeed(SPEED_CAP));
    expect((jumpSpeed(SPEED_CAP) * JUMP_STEP) / 1000).toBeLessThan(1);
    const c = new Course(3, ['pino']);
    expect(c.speedAt(0)).toBe(jumpSpeed(0));
    expect(c.speedAt(c.get(20).at + 64)).toBe(jumpSpeed(21));
    expect(JUMP_GROUND).toBe(GAME_GROUND);
  });

  it('leaves room between obstacles: air time + rest + passing', () => {
    for (const f of FORMS) {
      const c = new Course(1, [f]);
      for (let i = 0; i < 250; i++) {
        const gap = c.get(i + 1).at - c.get(i).at;
        expect(gap, `${f} #${i}`).toBeGreaterThanOrEqual((jumpSpeed(i + 1) * (AIRTIME + JUMP.rest)) / 1000);
      }
    }
  });
});

describe('Hüpfen: pets, ducking and birds', () => {
  const variants = (f: FormId): Look[] => [false, true].flatMap((senior) => [null, ...HAT_IDS].map((hat) => look(f, senior, hat)));

  it('birds fly at head height: they hit the standing pet, the ducked pet passes below with a row of air', () => {
    for (const f of FORMS)
      for (const lk of variants(f)) {
        const sim = new JumpSim(lk, new TestCourse([f], []));
        const at = (frame: 'idle0' | 'idle1' | 'duck') => {
          const s = new JumpSim(lk, new TestCourse([f], []));
          if (frame === 'idle1') s.advance(150);
          if (frame === 'duck') {
            s.input('duck', 0);
            s.advance(10);
          }
          expect(s.frame).toBe(frame);
          return s.top;
        };
        const bottom = sim.birdY + sim.birds[0].length - 1;
        const name = `${f}/${lk.senior}/${lk.hat}`;
        // the lowest bird row lies on the standing pet (both breathing frames) …
        expect(bottom, name).toBeGreaterThanOrEqual(Math.max(at('idle0'), at('idle1')));
        // … and one free row above the ducked one
        expect(at('duck') - bottom, name).toBe(2);
        // below the score line of a duel and the "SCHNELLER" note (rows 8 to 14), above the ground
        expect(sim.birdY, name).toBeGreaterThanOrEqual(15);
        // both wing frames end in the same row (the belly always sweeps over the standing head)
        for (const fr of sim.birds) expect(fr.at(-1)!.replace(/\./g, ''), name).not.toBe('');
      }
  });

  it('ducking lowers the pet by at least 3 rows (most by 4 or more), it keeps its size', () => {
    let lowest = 99;
    for (const f of FORMS)
      for (const lk of variants(f)) {
        const a = new JumpSim(lk, new TestCourse([f], []));
        const b = new JumpSim(lk, new TestCourse([f], []));
        b.input('duck', 0);
        b.advance(10);
        lowest = Math.min(lowest, b.top - a.top);
        expect(b.top - a.top, `${f}/${lk.senior}/${lk.hat}`).toBeGreaterThanOrEqual(3);
      }
    expect(lowest).toBe(3);
  });

  it('keys: B ducks while held (a tap a short moment), A jumps (also out of the duck), landing with B held ducks again', () => {
    const c = () => new TestCourse(['kiko'], []);
    const s = new JumpSim(look('kiko'), c());
    s.input('duck', 100);
    s.advance(600);
    expect(s.ducked).toBe(true);
    s.input('rise', 600);
    s.advance(620);
    expect(s.ducked).toBe(false);
    // a tap
    const t = new JumpSim(look('kiko'), c());
    t.input('duck', 100);
    t.input('rise', 110);
    t.advance(100 + JUMP.duck - 20);
    expect(t.ducked).toBe(true);
    t.advance(100 + JUMP.duck + 20);
    expect(t.ducked).toBe(false);
    // jump out of the duck; B still held: ducked again after landing
    const u = new JumpSim(look('kiko'), c());
    u.input('duck', 100);
    u.input('jump', 300);
    u.advance(320);
    expect(u.grounded).toBe(false);
    expect(u.frame).toBe('happy');
    u.advance(300 + AIRTIME + 50);
    expect(u.ducked).toBe(true);
  });

  it('a jump pressed shortly before landing jumps right on landing', () => {
    const sim = new JumpSim(look('kiko'), new TestCourse(['kiko'], []));
    sim.input('jump', 100);
    sim.advance(100 + AIRTIME - 100);
    expect(sim.grounded).toBe(false);
    sim.input('jump', sim.t);
    sim.advance(100 + AIRTIME + 60);
    expect(sim.landedAt).not.toBeNull();
    expect(sim.grounded).toBe(false);
    const s2 = new JumpSim(look('kiko'), new TestCourse(['kiko'], []));
    s2.input('jump', 100);
    s2.advance(400);
    s2.input('jump', 400);
    s2.advance(100 + AIRTIME + 60);
    expect(s2.grounded).toBe(true);
  });

  /**
   * The times (ms around the moment the obstacle reaches the pet's front) at which pressing `keys` gets the pet past
   * it: a press every 10 ms from 1.5 s before to 1.5 s after. Without a key it must never pass either ('none').
   */
  function passes(lk: Look, o: Obstacle, level: number, keys: (t: number) => [JumpInput, number][]): number[] {
    const probe = new JumpSim(lk, new TestCourse([lk.form], [], level));
    const T0 = 1600;
    const at = (jumpSpeed(level) * T0) / 1000 - (W - (probe.petX + probe.w));
    const base = new JumpSim(lk, new TestCourse([lk.form], [{ ...o, at }], level));
    const out: number[] = [];
    // runs that end up in the same state go on the same way (it saves time, the result is exact):
    // back on the ground and not ducked = the run without a key; ducked with B held = any other run held down then
    const heldEnds = new Map<number, boolean>();
    for (let d = -1500; d <= 1500; d += 10) {
      base.advance(T0 + d);
      if (base.score > 0) out.push(NaN);
      // stumbled before this press: no later press can help either
      if (base.hit !== null) break;
      const c = base.clone();
      const ks = keys(T0 + d);
      for (const [k, t] of ks) c.input(k, t);
      const last = Math.max(...ks.map((k) => k[1]));
      const held: number[] = [];
      let passed: boolean | null = null;
      while (c.hit === null && c.score === 0 && c.t < T0 + d + 3000) {
        c.step1();
        if (c.t <= last || c.hit !== null || c.score > 0) continue;
        if (c.grounded && !c.ducked) {
          passed = base.score > 0;
          break;
        }
        if (c.grounded && c.held) {
          const step = Math.round(c.t / JUMP_STEP);
          const known = heldEnds.get(step);
          if (known !== undefined) {
            passed = known;
            break;
          }
          held.push(step);
        }
      }
      passed ??= c.score > 0;
      for (const s of held) heldEnds.set(s, passed);
      if (passed) out.push(d);
    }
    return out;
  }

  it('the wrong key never helps: no jump gets over a bird, no duck under a stone (all forms, seniors, hats, speeds)', () => {
    let flocks = 0;
    for (const f of FORMS)
      for (const lk of variants(f))
        for (const level of [0, 30, SPEED_CAP]) {
          const name = `${f}/${lk.senior}/${lk.hat} level ${level}`;
          expect(passes(lk, bird(), level, (t) => [['jump', t]]), `jump over a bird: ${name}`).toEqual([]);
          for (const s of stonesFor([f])) {
            expect(passes(lk, stone(s), level, (t) => [['duck', t], ['rise', t + 10]]), `tap B at a stone: ${name}`).toEqual([]);
            expect(passes(lk, stone(s), level, (t) => [['duck', t]]), `hold B at a stone: ${name}`).toEqual([]);
          }
          if (level === 0 && new JumpSim(lk, new TestCourse([f], [])).birds[0].length > BIRD[0].length) flocks++;
        }
    // small pets (and low hats) meet a flock
    expect(flocks).toBeGreaterThan(0);
    // the right key still works: kiko and pip, slow and fast
    for (const f of ['pip', 'kiko'] as FormId[])
      for (const level of [0, SPEED_CAP]) {
        expect(passes(look(f), bird(), level, (t) => [['duck', t], ['rise', t + 2500]]).length, `duck ${f} ${level}`).toBeGreaterThan(0);
        expect(passes(look(f), stone(stonesFor([f])[0]), level, (t) => [['jump', t]]).length, `jump ${f} ${level}`).toBeGreaterThan(0);
      }
  }, 600_000);

  it('every form gets a generous window for every stone and time to duck under every bird (60 and 30 fps, slow and fast)', () => {
    const worst: Record<string, string> = {};
    for (const f of FORMS) {
      let jumpMin = 1e9;
      let duckMin = 1e9;
      for (const senior of [false, true])
        for (const level of [0, 10, 30, 80, SPEED_CAP])
          for (const fps of [60, 30]) {
            if (senior && fps === 30) continue;
            const lk = look(f, senior, senior ? 'krone' : null);
            for (const s of [...ROCKS, ...BIG_ROCKS]) {
              const w = single(lk, stone(s), level, fps);
              const ms = w ? w.hi - w.lo : 0;
              // slow: a wide window; fast: still room (the obstacle crosses the screen in a moment then)
              const need = level <= 10 ? 400 : level <= 30 ? 300 : level <= 80 ? 200 : 120;
              expect(ms, `${f}${senior ? ' senior' : ''} stone ${s.join('/')} level ${level} @${fps}`).toBeGreaterThanOrEqual(need);
              // the jump can still be pressed after the stone is on the screen
              expect(w!.hi, `${f} level ${level}`).toBeGreaterThan(level <= 30 ? 400 : 100);
              jumpMin = Math.min(jumpMin, ms);
            }
            const w = single(lk, bird(), level, fps);
            // ducking works from any time before the bird arrives: the latest moment counts (reaction time)
            expect(w, `${f} bird level ${level}`).not.toBeNull();
            expect(w!.lo).toBe(0);
            const need = level <= 10 ? 500 : level <= 30 ? 350 : 120;
            expect(w!.hi, `${f}${senior ? ' senior' : ''} bird level ${level} @${fps}`).toBeGreaterThanOrEqual(need);
            duckMin = Math.min(duckMin, w!.hi);
          }
      worst[f] = `jump ${Math.round(jumpMin)} ms, duck by ${Math.round(duckMin)} ms`;
    }
    console.log('smallest windows:', JSON.stringify(worst));
  }, 300_000);

  it('every form (seniors, hats) gets the same window to jump over a stone: stones hit a fixed body box', () => {
    /** A course at a fixed speed (the speed does not grow when the stone reaches the pet). */
    class Fixed extends TestCourse {
      constructor(
        forms: FormId[],
        items: Obstacle[],
        readonly v: number,
      ) {
        super(forms, items);
      }
      override speedAt(): number {
        return this.v;
      }
    }
    // brute force: a jump pressed every 2 ms; the window runs from the first to the last physics step such a jump
    // starts at and clears the stone
    const window = (lk: Look, s: string[], v: number): number => {
      const base = new JumpSim(lk, new Fixed([lk.form], [stone(s, (v * 2000) / 1000)], v));
      let lo = NaN;
      let hi = NaN;
      // the stone comes in at 2 s; a jump that lands before it reaches the box cannot clear it
      const reach = 2000 + ((W - base.boxX - STONE_HIT_W) / v) * 1000;
      for (let t = Math.floor(reach - AIRTIME - 50); base.hit === null; t += 2) {
        base.advance(t);
        const c = base.clone();
        c.input('jump', t);
        c.step1();
        const at = c.t;
        // back on the ground before the stone is past: it runs into it
        while (c.hit === null && c.score === 0 && (c.landedAt ?? 0) < at) c.step1();
        if (c.score > 0) {
          if (Number.isNaN(lo)) lo = at;
          else expect(at - hi, `${lk.form}: one window`).toBeLessThan(JUMP_STEP + 1);
          hi = at;
        }
      }
      return hi - lo;
    };
    const out: Record<string, string> = {};
    for (const v of [jumpSpeed(0), jumpSpeed(SPEED_CAP)])
      for (const s of [ROCKS[1], BIG_ROCKS[1]]) {
        const ms: number[] = [];
        for (const f of FORM_IDS)
          for (const senior of [false, true])
            for (const hat of [null, 'krone']) ms.push(window(look(f, senior, hat), s, v));
        const name = `${v} px/s ${s.join('/')}`;
        out[name] = `${Math.round(Math.min(...ms))}…${Math.round(Math.max(...ms))} ms`;
        // within one physics step (where the stone stands at a step is rounded to whole pixels)
        expect(Math.max(...ms) - Math.min(...ms), name).toBeLessThanOrEqual(JUMP_STEP + 1e-6);
      }
    console.log('stone windows:', JSON.stringify(out));
  }, 300_000);

  it('a perfect player clears every pair of obstacles at the smallest gap (all forms, all kinds, slow to fast)', () => {
    for (const f of FORMS)
      for (const level of [0, 5, 20, 60, SPEED_CAP]) {
        const set = stonesFor([f]);
        const kinds: Obstacle[] = [...set.map((s) => stone(s)), ...set.map((s) => stone(pair(s, set.at(-1)!))), bird()];
        for (const a of kinds)
          for (const b of kinds) {
            const course = new TestCourse([f], [], level);
            // the gap the course leaves after `a` at its smallest (random part 0)
            const gap = (jumpSpeed(level + 1) * course.gapMs(level, a.s[0].length, 0, 0)) / 1000;
            const tc = new TestCourse([f], [{ ...a, at: 0 }, { ...b, at: gap }], level);
            const sim = new JumpSim(look(f), tc);
            let ok = false;
            for (let i = 0; i < 20_000 && sim.hit === null; i++) {
              autoPlay(sim);
              sim.step1();
              if (sim.score >= 2) {
                ok = true;
                break;
              }
            }
            expect(ok, `${f} level ${level}: ${a.kind} ${a.s.join('/')} then ${b.kind} ${b.s.join('/')}`).toBe(true);
          }
      }
  }, 120_000);

  it('a perfect player runs 150 obstacles of every course (all forms, seniors, hats; solo and the widest with the narrowest)', () => {
    const wide = FORMS.reduce((a, b) => (petSize(b).w > petSize(a).w ? b : a));
    const narrow = FORMS.reduce((a, b) => (petSize(b).w < petSize(a).w ? b : a));
    const courses: [FormId, FormId[]][] = [...FORMS.map((f): [FormId, FormId[]] => [f, [f]]), [wide, [wide, narrow]], [narrow, [wide, narrow]]];
    for (const [f, forms] of courses)
      for (const senior of [false, true])
        for (const hat of [null, ...HAT_IDS])
          for (const seed of [11, 12, 13]) {
            const sim = new JumpSim(look(f, senior, hat), new Course(seed, forms));
            while (sim.hit === null && sim.score < 150) {
              autoPlay(sim);
              sim.step1();
            }
            expect(sim.hit, `${f} on ${forms}/${senior}/${hat} seed ${seed} at ${sim.score} (${sim.hitKind})`).toBeNull();
          }
  }, 300_000);

  it('a human-like player (±90 ms noise, 60 ms latency) gets past 10 obstacles almost always', () => {
    const rates: Record<string, string> = {};
    for (const f of FORMS)
      for (const fps of [60, 30]) {
        let wins = 0;
        for (let run = 0; run < 100; run++) {
          const noise = rng(7 + 31 * run + fps);
          const sim = new JumpSim(look(f), new Course(1000 * run + fps, [f]));
          const aimed = new Set<number>();
          const queue: [number, 'jump' | 'duck' | 'rise'][] = [];
          let held = false;
          for (let fr = 1; fr < fps * 60; fr++) {
            const T = fr * (1000 / fps);
            queue.sort((a, b) => a[0] - b[0]);
            while (queue.length && queue[0][0] <= T) {
              const [t, k] = queue.shift()!;
              sim.input(k, t);
            }
            sim.advance(T);
            if (sim.hit !== null) break;
            if (sim.score >= JUMP_WIN) {
              wins++;
              break;
            }
            // looks at the next obstacle on the screen, reacts with latency and noise
            const st = sim.obs.find((s) => !s.passed && sim.xOf(s.o) < 64);
            const lag = () => T + 60 + (noise() * 2 - 1) * 90;
            if (!st) continue;
            const x = sim.xOf(st.o);
            if (st.o.kind === 'bird') {
              if (!held && x - (sim.petX + sim.w) <= sim.speed * 0.6) {
                held = true;
                queue.push([lag(), 'duck']);
              }
            } else {
              if (held) {
                held = false;
                queue.push([lag(), 'rise']);
              }
              const centre = x + st.o.s[0].length / 2 - sim.px;
              if (!aimed.has(st.i) && centre <= (sim.speed * AIRTIME) / 2000 + sim.speed * 0.06) {
                aimed.add(st.i);
                queue.push([lag(), 'jump']);
              }
            }
          }
        }
        rates[`${f}@${fps}`] = `${wins}%`;
        expect(wins, `${f} @${fps} fps`).toBeGreaterThanOrEqual(90);
      }
    console.log('bot reaches 10:', JSON.stringify(rates));
  }, 120_000);
});

describe('Hüpfen: the game', () => {
  const lcd = new Proxy({}, { get: () => () => 0 }) as never;

  /** Plays the game through its API at 30 fps; `steer` may give the run keys. Returns the game when it is over. */
  function run(lk: Look, steer: (sim: JumpSim) => void): MiniGame & { state: JumpSim | null } {
    const g = GAMES.find((x) => x.id === 'huepfen')!.create(0) as MiniGame & { state: JumpSim | null };
    g.press('a', true, 0);
    g.press('a', false, 0);
    for (let t = 0; t < 600_000 && !g.over; t += 1000 / 30) {
      g.frame(lcd, t, lk);
      if (g.state) steer(g.state);
    }
    return g;
  }

  it('is endless: it ends only by stumbling; the result screen pays jumpCoins(score), won from JUMP_WIN', () => {
    const lk = look('stella', true, 'krone');
    // runs well until 23 obstacles, then stops pressing
    const g = run(lk, (sim) => {
      if (sim.score < 23) autoPlay(sim);
      else if (sim.held) sim.input('rise', sim.t);
    });
    expect(g.over).toBe(true);
    const sim = g.state!;
    expect(sim.score).toBe(23);
    expect(sim.speed).toBeGreaterThan(jumpSpeed(0));
    const outcome = (g as unknown as { outcome: { won: boolean; coins: number; line: string } }).outcome;
    expect(outcome).toMatchObject({ won: true, coins: jumpCoins(23), line: '23 GESCHAFFT' });
    g.press('b', true, 1e9);
    expect(g.result).toEqual({ won: true, coins: 23 });
    // nothing pressed: out at the first stone, no coins, not won
    const h = run(look('pip'), () => {});
    h.press('a', true, 1e9);
    expect(h.result).toEqual({ won: false, coins: 0 });
    expect(jumpCoins(500)).toBe(GAME_MAX_COINS);
  }, 60_000);

  it('B through the game keys ducks, its key-up stands up; a pause lets go of B', () => {
    const g = GAMES.find((x) => x.id === 'huepfen')!.create(0) as MiniGame & { state: JumpSim | null };
    const lk = look('kiko');
    g.press('a', true, 0);
    for (let t = 0; t <= 2100; t += 33) g.frame(lcd, t, lk);
    g.press('b', true, 2150);
    g.frame(lcd, 2300, lk);
    expect(g.state!.ducked).toBe(true);
    g.press('b', false, 2320);
    g.frame(lcd, 2600, lk);
    expect(g.state!.ducked).toBe(false);
    g.press('b', true, 2620);
    g.frame(lcd, 2700, lk);
    expect(g.state!.ducked).toBe(true);
    g.pause(2700);
    g.resume(2800);
    g.frame(lcd, 2800 + 1600, lk);
    g.frame(lcd, 2800 + 1700, lk);
    expect(g.state!.held).toBe(false);
  });
});

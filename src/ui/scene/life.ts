/**
 * The slow life of the room, and its answers to the pet. Small single events at irregular intervals; between them
 * nothing runs but the clouds (compositor only). Everything rests while the room cannot be seen.
 */
import { calm, onMoment, type Moment } from '../motion.ts';
import { guest } from '../scene.ts';
import { getTime, onTime } from '../time.ts';
import { fade, find, hop, listen, move, nodCactus, party, rattlePencils, react, swingLamp } from './things.ts';

const root = document.documentElement;
const night = (): boolean => getTime() === 'night';
const rnd = (from: number, to: number): number => from + Math.random() * (to - from);
const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)];
/** On phones a section covers the room. */
const seen = (): boolean => !document.hidden && !(root.dataset.layout === 'phone' && root.dataset.view !== 'geraet');

/** A guest flies through the window (or, `inRoom`, through the room) and is gone. Places are those of the drawings. */
function fly(kind: Parameters<typeof guest>[0], path: string[], ms: number, inRoom = false, opts: KeyframeAnimationOptions = {}): void {
  const place = document.querySelector(inRoom ? '.scene-lamp' : night() ? '.night-view .air' : '.scene .air');
  if (!place || calm()) return;
  const el = guest(kind);
  place.append(el);
  const a = el.animate({ transform: path }, { duration: ms, fill: 'both', ...opts });
  const gone = () => el.remove();
  void a.finished.then(gone, gone);
}
const to = (x: number, y: number): string => `translate(${x}px, ${y}px)`;

const bird = (delay = 0, dy = 0): void => {
  const y = rnd(80, 130) + dy;
  fly('bird', [to(-150, y), to(-280, y - 22), to(-410, y + 6), to(-540, y - 16), to(-670, y - 34)], 8000, false, { delay });
};
const comet = (): void => {
  fly('comet', [to(-165, 60), to(-350, 162)], 1500, false, { easing: 'cubic-bezier(0.3, 0, 0.7, 1)' });
};
/** Slow changes of the light. They are over as soon as somebody uses a switch. */
let slowLight: (Animation | undefined)[] = [];
const switched = (): void => {
  for (const a of slowLight) a?.cancel();
  slowLight = [];
  for (const c of document.querySelectorAll('.comet')) c.remove();
};
/** A cloud in front of the sun. */
const cloudShadow = (): void => {
  if (root.dataset.lights !== 'off') slowLight = [fade(find('.sun')[0], [1, 0.3, 0.3, 1], 8000)];
};
const curtain = () => move(find('.curtain')[0], ['none', 'skewX(-1.6deg) scaleX(1.03)', 'skewX(0.8deg)', 'none'], 4200);
/** Someone in the house over there turns a light on or off. */
const neighbour = (): void => {
  pick(find('.night-view .pane')).classList.toggle('out');
};
const moth = (): void => {
  if (root.dataset.lights === 'off') return;
  fly('moth', [to(130, -13), to(30, 62), to(-44, 66), to(-66, 108), to(-94, 118), to(-54, 88), to(-40, 52), to(-60, 98), to(-34, 60), to(40, 30), to(130, -13)], 7000, true, { easing: 'ease-in-out' });
};
const twinkle = () => fade(pick(find('.star')), [1, 0.2, 1, 0.5, 1], 1000, { ease: 'steps(1)' });

const DAY = [bird, bird, cloudShadow, curtain];
const NIGHT = [neighbour, neighbour, moth, curtain];

/** Calls `fn` again and again at irregular intervals, but only while there is someone to see it. */
function nowAndThen(from: number, until: number, fn: () => void): void {
  const next = (): void => {
    setTimeout(() => {
      if (seen() && !calm()) fn();
      next();
    }, rnd(from, until));
  };
  next();
}

/** For the farewell it gets dim for a moment, and a star falls. */
function farewell(): void {
  if (!night()) {
    switched();
    const slowly = (el: Element, frames: PropertyIndexedKeyframes, pseudoElement?: string) =>
      calm() ? undefined : el.animate({ easing: 'ease-in-out', ...frames }, { duration: 6000, pseudoElement });
    const dim = [0, 0.3, 0.3, 0.3, 0];
    slowLight = [
      slowly(find('.dusk')[0], { opacity: [0, 0.85, 0.85, 0.85, 0] }),
      slowly(document.querySelector('.scene > .dim')!, { opacity: dim, visibility: ['visible', 'visible'] }),
      slowly(document.querySelector('.topbar')!, { boxShadow: dim.map((o) => `inset 0 0 0 14px rgb(23 16 46 / ${o})`) }, '::before'),
      slowly(find('.shelf-things')[0], { filter: dim.map((o) => `brightness(${1 - o * 0.87})`) }),
    ];
  }
  // (unless the sky is bright again by then)
  setTimeout(() => (night() || slowLight.length) && comet(), 1700);
}

const ANSWERS: Partial<Record<Moment, () => void>> = {
  happy: nodCactus,
  call: rattlePencils,
  hatch: () => {
    hop(9);
    nodCactus();
    if (!night()) bird();
  },
  evolve: () => {
    // the lamp flares up twice, softly
    fade(find('.glow')[0], [0, 1, 0.2, 1, 0], 2400);
    swingLamp();
    hop(16);
    react('cube');
  },
  marry: () => {
    party();
    if (night()) comet();
    else {
      bird();
      bird(420, 14);
    }
  },
  achievement: () => {
    react('poster');
    react('car');
  },
  gone: farewell,
};

/** `playing`: a minigame runs – then the cassette plays along. */
export function wakeRoom(playing: () => boolean): void {
  listen();
  onMoment((m) => {
    if (seen()) ANSWERS[m]?.();
  });
  // another time of day: its guests, too
  let time = getTime();
  onTime((t) => {
    if (t === time) return;
    time = t;
    switched();
    for (const g of document.querySelectorAll('.bird, .moth')) g.remove();
  });
  nowAndThen(9_000, 24_000, () => pick(night() ? NIGHT : DAY)());
  nowAndThen(2_500, 7_000, () => night() && twinkle());
  let reels: Animation[] = [];
  setInterval(() => {
    const on = playing() && seen() && !calm();
    if (on === reels.length > 0) return;
    // (each reel turns to the end of its round)
    for (const r of reels) r.effect!.updateTiming({ iterations: (r.effect!.getComputedTiming().currentIteration ?? 0) + 1 });
    reels = on ? find('.reel').map((r) => r.animate({ transform: ['none', 'rotate(360deg)'] }, { duration: 1600, iterations: Infinity, easing: 'steps(8)' })) : [];
  }, 1000);
}

/** The light of the pet's room is the light of this room, too. */
export function roomLights(on: boolean): void {
  const v = on ? 'on' : 'off';
  if (root.dataset.lights === v) return;
  root.dataset.lights = v;
  switched();
}

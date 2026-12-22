/**
 * Things in the room that answer a tap. Pure extras: hidden from assistive technology, never focusable, nothing
 * depends on them. They lie behind the page, so taps on empty places of the page are looked up here by position –
 * the device, buttons and the panel never notice.
 */
import { calm } from '../motion.ts';

const SOFT = 'cubic-bezier(0.2, 0.7, 0.2, 1)';
/** Up fast and slowing, down falling. */
const HOP = ['cubic-bezier(0.2, 0.7, 0.4, 1)', 'cubic-bezier(0.6, 0, 0.8, 0.4)'];

/** `ease`: from each value to the next (one for all, or one each). */
type Opts = KeyframeAnimationOptions & { ease?: string | string[] };

export const find = (sel: string): SVGElement[] => [...document.querySelectorAll<SVGElement>(`:is(.scene, .shelf-row) ${sel}`)];
const thing = (name: string): SVGElement | undefined => find(`[data-thing='${name}']`)[0];

/**
 * Runs through `transform` values (evenly spaced), unless the player wants it calm. They are added to where the thing
 * is just now (lifted by the pointer, in the middle of another movement): nothing jumps at the start or at the end.
 */
export function move(el: Element | undefined, transform: string[], ms: number, { ease = 'ease-in-out', ...opts }: Opts = {}): Animation | undefined {
  if (el && !calm()) return el.animate({ transform, easing: ease }, { duration: ms, composite: 'add', ...opts });
}
export function fade(el: Element | undefined, opacity: number[], ms: number, { ease = 'ease-in-out', ...opts }: Opts = {}): Animation | undefined {
  if (el && !calm()) return el.animate({ opacity, easing: ease }, { duration: ms, ...opts });
}

/** The lamp with its shadow by day and its light by night; tapped again while it swings, it just goes on. */
let swinging: Animation | undefined;
export function swingLamp(): void {
  if (swinging?.playState === 'running') return;
  for (const part of find('.on-joint')) swinging = move(part, ['none', 'rotate(6deg)', 'rotate(-4deg)', 'rotate(2deg)', 'none'], 700);
}
export const nodCactus = (): void => {
  move(thing('cactus'), ['none', 'scale(1.05, 0.95)', 'scale(0.98, 1.03)', 'none'], 280);
  move(find('.bloom')[0], ['none', 'scale(1.35)', 'none'], 280);
};
export const rattlePencils = (): void => find('.pencil').forEach((p, i) => move(p, ['none', 'rotate(5deg)', 'rotate(-4deg)', 'rotate(3deg)', 'none'], 420, { delay: i * 40 }));
const tunes = (): void =>
  find('.tune').forEach((n, i) => {
    move(n, ['translateY(74px)', 'translate(4px, 0)', 'translate(8px, -40px)'], 1000, { delay: i * 200, ease: 'linear' });
    fade(n, [1, 1, 0], 1000, { delay: i * 200, ease: 'linear' });
  });

const CUBE = ['c1', 'c2', 'c3'];

/** What each thing does, and for how long (a second tap has to wait until then). */
const REACTIONS: Record<string, [ms: number, run: () => void]> = {
  // rolls up to the cube, bumps into it and comes back
  car: [
    2300,
    () => {
      const roll = [
        { transform: 'none', easing: SOFT },
        { transform: 'translateX(-7px)', offset: 0.1, easing: 'cubic-bezier(0.5, 0, 0.8, 0.8)' },
        { transform: 'translateX(66px)', offset: 0.38, easing: SOFT },
        { transform: 'translateX(58px)', offset: 0.5, easing: 'ease-in-out' },
        { transform: 'none' },
      ];
      // a wheel of 8 px radius turns by 1 rad on 8 px
      const spin = roll.map((k) => ({ ...k, transform: k.transform.replace(/translateX\((-?\d+)px\)/, (_, x) => `rotate(${Math.round((Number(x) / 8) * 57.3)}deg)`).replace('none', 'rotate(0deg)') }));
      if (calm()) return;
      thing('car')!.animate(roll, { duration: 2200, composite: 'add' });
      for (const w of find('.spin')) w.animate(spin, 2200);
      move(thing('cube'), ['none', 'translateX(7px) rotate(3deg)', 'none'], 420, { delay: 830 });
    },
  ],
  // one turn to the side, then other colours are in front
  cube: [
    420,
    () => {
      const turned = () => {
        for (const el of find("[data-thing='cube'] path")) {
          const i = CUBE.indexOf(el.classList[0]);
          if (i >= 0) el.classList.replace(CUBE[i], CUBE[(i + 1) % 3]);
        }
      };
      const edgeOn = 'translateY(-6px) scaleX(0.08)';
      const half = move(thing('cube'), ['none', edgeOn], 190, { ease: 'ease-in' });
      if (!half) return turned();
      half.onfinish = () => {
        turned();
        move(thing('cube'), [edgeOn, 'none'], 190, { ease: 'ease-out' });
      };
    },
  ],
  books: [900, () => find('.book').forEach((b, i, all) => move(b, ['none', 'rotate(7deg)', 'rotate(-1deg)', 'none'], 480, { delay: (all.length - 1 - i) * 70 }))],
  tapes: [800, () => move(find('.tape-top')[0], ['none', 'translateX(-22px)', 'translateX(-22px)', 'translateX(3px)', 'none'], 760)],
  cactus: [
    800,
    () => {
      move(thing('cactus'), ['none', 'scale(1.12, 0.86)', 'translateY(-9px) scale(0.94, 1.07)', 'scale(1.05, 0.95)', 'none'], 560);
      move(find('.bloom')[0], ['none', 'scale(1.9)', 'scale(1.7)', 'none'], 760);
    },
  ],
  // a rocket crosses the poster, the stars blink
  poster: [
    2000,
    () => {
      move(thing('poster'), ['none', 'rotate(1.6deg)', 'rotate(-1deg)', 'none'], 700);
      move(find('.rocket')[0], ['rotate(-52deg)', 'translate(168px, -200px) rotate(-46deg)'], 1700, { ease: 'cubic-bezier(0.5, 0, 0.9, 0.7)' });
      find('.poster-star').forEach((s, i) => fade(s, [1, 0.15, 1], 600, { delay: 200 + ((i * 3) % 7) * 130, ease: 'steps(1)' }));
    },
  ],
  map: [700, () => move(thing('map'), ['none', 'skewX(1.6deg)', 'skewX(-1deg)', 'none'], 650)],
  // the pencils jump, one after the other, each in the direction in which it leans
  pencils: [
    900,
    () =>
      find('.pencil').forEach((p, i) => {
        const up = (y: number) => `translate(${[-0.3, 0, 0.29][i] * y}px, ${-y}px)`;
        move(p, ['none', up(34), 'none', up(5), 'none'], 520, { delay: i * 110, ease: [...HOP, ...HOP] });
      }),
  ],
  cassette: [
    1700,
    () => {
      move(thing('cassette'), ['none', 'translateY(-5px)', 'none'], 260, { ease: HOP });
      for (const r of find('.reel')) move(r, ['none', 'rotate(720deg)'], 1600);
    },
  ],
  // the little monster on the label hops, pixel by pixel
  cartridge: [
    1000,
    () => {
      move(thing('cartridge'), ['none', 'translateY(-7px) rotate(-2deg)', 'none'], 320, { ease: HOP });
      move(find('.invader')[0], ['none', 'translate(-8px, -4px)', 'translate(-8px, 0)', 'none', 'translate(8px, -4px)', 'translate(8px, 0)', 'none'], 800, { delay: 150, ease: 'steps(1)' });
    },
  ],
  radio: [
    1600,
    () => {
      for (const s of find('.speaker')) move(s, ['none', 'scale(1.09)', 'none'], 340, { iterations: 4 });
      tunes();
    },
  ],
  globe: [1700, () => move(find('.globe-turn')[0], ['none', 'translateX(130px)'], 1600, { ease: SOFT })],
};

const busy = new Set<string>();
export function react(name: string): void {
  const r = REACTIONS[name];
  if (!r || busy.has(name) || !thing(name)) return;
  busy.add(name);
  setTimeout(() => busy.delete(name), r[0]);
  r[1]();
}

/** Everything on the desk hops once, from the middle outwards. */
export function hop(height: number): void {
  const order = ['cassette', 'cartridge', 'pencils', 'radio', 'globe'];
  order.forEach((n, i) => move(thing(n), ['none', `translateY(${-height}px)`, 'none'], 360, { delay: i * 70, ease: HOP }));
}
export function party(): void {
  react('radio');
  move(find('.bloom')[0], ['none', 'scale(2)', 'scale(1.8)', 'none'], 1600);
}

// ---------- taps and pointer ----------

/** Empty places of the page: only there the room can be reached. */
const EMPTY = ':is(html, body, main, .play, .device, .shell-svg, .wall-shadow, .wall-shadow *, .topbar, .topbar-inner, .shelf-row, .shelf-row *, .scene, .scene *)';

function at(e: PointerEvent): string | null {
  if (!(e.target instanceof Element) || !e.target.matches(EMPTY)) return null;
  const pad = e.pointerType === 'mouse' ? 2 : 8;
  // (the last one is painted on top)
  for (const el of [...find('[data-thing]'), document.querySelector('.lamp-switch')!].reverse()) {
    const r = el.getBoundingClientRect();
    if (r.width && e.clientX > r.left - pad && e.clientX < r.right + pad && e.clientY > r.top - pad && e.clientY < r.bottom + pad) return el.getAttribute('data-thing') ?? 'lamp';
  }
  return null;
}

export function listen(): void {
  let down: { x: number; y: number; name: string } | null = null;
  // a tap = down and up in one place; a scroll or swipe is none
  addEventListener('pointerdown', (e) => {
    const name = e.isPrimary && e.button === 0 ? at(e) : null;
    down = name ? { x: e.clientX, y: e.clientY, name } : null;
  });
  addEventListener('pointercancel', () => (down = null));
  addEventListener('pointerup', (e) => {
    const d = down;
    down = null;
    if (!d || !e.isPrimary || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;
    // the part of the lamp that peeks out behind the device's empty corners
    if (d.name === 'lamp') document.querySelector<HTMLElement>('.lamp-switch')!.click();
    else react(d.name);
  });
  if (!matchMedia('(hover: hover)').matches) return;
  let over: string | null = null;
  addEventListener('pointermove', (e) => {
    const now = e.pointerType === 'mouse' ? at(e) : null;
    if (now === over) return;
    if (over) thing(over)?.classList.remove('hover');
    if (now) thing(now)?.classList.add('hover');
    over = now;
    document.documentElement.classList.toggle('over-thing', !!now);
  });
}

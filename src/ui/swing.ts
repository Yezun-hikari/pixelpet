/**
 * The device hangs from a ball chain: a damped pendulum around the hook. Whatever is drawn on it (chain, body, keys and
 * its shadow on the wall) turns as one. Runs only while something moves; with reduced motion it hangs still.
 */
import { calm } from './motion.ts';

/** One swing back and forth, and how fast it dies away (1/s). */
const PERIOD = 1.35;
const DAMP = 1.5;
/** The largest swing (degrees): on phones the egg nearly fills the screen. */
const MAX = 5;
const W2 = (2 * Math.PI / PERIOD) ** 2;
const SHAKE_MS = 900;

export class Swing {
  private a = 0;
  private v = 0;
  private held: number | null = null;
  private raf = 0;
  private last = 0;
  private shakeAt = -SHAKE_MS;

  constructor(private readonly el: HTMLElement) {
    document.addEventListener('visibilitychange', () => document.hidden && this.rest());
  }

  /** A push: degrees per second, positive = the body goes to the left (the chain turns clockwise). */
  push(v: number): void {
    if (calm() || !this.seen) return;
    this.v += v;
    this.run();
  }

  /** The hand holds the body at this angle (null: lets go, with the speed it had). */
  hold(a: number | null): void {
    if (calm()) return;
    // the further it is pulled, the heavier it gets
    this.held = a === null ? null : MAX * Math.tanh(a / MAX);
    this.run();
  }

  /** A short restless rattle: the pet calls. */
  shake(): void {
    if (calm() || !this.seen) return;
    this.shakeAt = performance.now();
    this.run();
  }

  private get seen(): boolean {
    return !document.hidden && this.el.offsetWidth > 0;
  }

  /** The device got another place or size: it turns around the hook there. */
  settle(): void {
    // the hook is at the top of the view (sideways the chain just leaves the screen)
    this.el.style.transformOrigin = `50% ${-Math.max(24, this.el.offsetTop - 6)}px`;
  }

  private rest(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.a = this.v = 0;
    this.held = null;
    this.shakeAt = -SHAKE_MS;
    this.el.style.transform = '';
  }

  private run(): void {
    if (this.raf || !this.seen) return;
    this.last = performance.now();
    this.settle();
    this.raf = requestAnimationFrame(this.step);
  }

  private readonly step = (now: number): void => {
    // while day and night meet at the edge of the lamp's circle the device waits: half of it is a picture there
    if (document.documentElement.dataset.change === 'lamp') {
      this.shakeAt += now - this.last;
      this.last = now;
      this.raf = requestAnimationFrame(this.step);
      return;
    }
    let dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.held !== null) {
      const next = this.a + (this.held - this.a) * Math.min(1, dt * 18);
      if (dt > 0) this.v = this.v * 0.6 + ((next - this.a) / dt) * 0.4;
      this.a = next;
    } else
      while (dt > 0) {
        const h = Math.min(dt, 0.008);
        // (stiffer near the edge, so that wild pushing cannot throw it off the screen)
        this.v += (-W2 * this.a * (1 + (this.a / MAX) ** 4) - 2 * DAMP * this.v) * h;
        this.a += this.v * h;
        dt -= h;
      }
    const s = (now - this.shakeAt) / SHAKE_MS;
    // two bursts with a breath between them
    const shake = s < 1 && s >= 0 ? Math.sin(s * SHAKE_MS * 0.058) * 0.5 * Math.max(0, Math.sin(s * Math.PI * 2) ** 2) : 0;
    if (this.held === null && s >= 1 && Math.abs(this.a) < 0.004 && Math.abs(this.v) < 0.03) {
      this.rest();
      return;
    }
    this.el.style.transform = `rotate(${(this.a + shake).toFixed(3)}deg)`;
    this.raf = requestAnimationFrame(this.step);
  };
}

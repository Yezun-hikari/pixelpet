/** Beeps like a handheld (WebAudio square waves). Silent until the first user gesture. */
let ctx: AudioContext | null = null;
let enabled = true;
// Browsers only allow audio after a user gesture: stay silent until then (no warnings, no queued beeps).
let unlocked = false;
if (typeof window !== 'undefined') {
  const unlock = () => {
    unlocked = true;
    window.removeEventListener('pointerdown', unlock, true);
    window.removeEventListener('keydown', unlock, true);
  };
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
}

export function setSound(on: boolean): void {
  enabled = on;
}

/** A short tick (or a pattern of on / off times) of the vibration motor (phones only; off together with the sound). */
export function haptic(ms: number | number[] = 8): void {
  if (!enabled || !unlocked) return;
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* not supported */
  }
}

function audio(): AudioContext | null {
  if (!enabled || !unlocked) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** Collects the tones of a sound that may have to stop early. */
let played: OscillatorNode[] | null = null;

function tone(freq: number, start: number, dur: number, vol = 0.05): void {
  const a = audio();
  if (!a) return;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = 'square';
  o.frequency.value = freq;
  g.gain.value = vol;
  o.connect(g).connect(a.destination);
  const t = a.currentTime + start;
  o.start(t);
  g.gain.setValueAtTime(vol, t + dur * 0.8);
  g.gain.linearRampToValueAtTime(0, t + dur);
  o.stop(t + dur);
  played?.push(o);
}

const seq = (notes: [number, number][], step = 0.09, vol?: number) => notes.forEach(([f, d], i) => f && tone(f, i * step, d, vol));

/**
 * A purchase has its own sound: the pet's jingle (or grumble) about the same thing is left out, whether it comes
 * just before or just after it.
 */
const SAME_MS = 300;
let petVoice: OscillatorNode[] = [];
let petAt = -SAME_MS;
let shopAt = -SAME_MS;
const pet = (play: () => void) => () => {
  if (performance.now() - shopAt < SAME_MS) return;
  petAt = performance.now();
  played = petVoice = [];
  play();
  played = null;
};
function hushPet(): void {
  shopAt = performance.now();
  if (shopAt - petAt < SAME_MS) for (const o of petVoice) o.stop();
  petVoice = [];
}

export const sfx = {
  click: () => tone(1800, 0, 0.03, 0.03),
  call: () => seq([[1400, 0.08], [0, 0], [1400, 0.08], [0, 0], [1400, 0.08]], 0.1),
  happy: pet(() => seq([[880, 0.08], [1109, 0.08], [1319, 0.08], [1760, 0.14]])),
  sad: () => seq([[660, 0.12], [520, 0.12], [400, 0.2]], 0.14),
  eat: () => seq([[700, 0.05], [0, 0], [700, 0.05], [0, 0], [700, 0.05]], 0.12),
  coin: () => seq([[1319, 0.06], [1976, 0.12]], 0.07),
  hatch: () => seq([[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.1], [784, 0.1], [1047, 0.25]], 0.11),
  bad: pet(() => tone(200, 0, 0.18, 0.06)),
  /** A rubber key goes down, and (quieter) up again. */
  key: (down = true) => {
    if (!down) return tone(1250, 0, 0.012, 0.012);
    tone(1800, 0, 0.03, 0.03);
    haptic(8);
  },
  /** Bought: the till. */
  buy: () => {
    hushPet();
    seq([[988, 0.05], [1319, 0.05], [1976, 0.16]], 0.06, 0.035);
    haptic([10, 40, 14]);
  },
  /** Not enough coins. */
  poor: () => {
    hushPet();
    seq([[330, 0.09], [262, 0.16]], 0.12, 0.045);
    haptic([18, 50, 18]);
  },
  /** An achievement: a small fanfare. */
  badge: () => {
    seq([[784, 0.07], [784, 0.07], [1047, 0.1], [0, 0], [1319, 0.1], [1568, 0.24]], 0.085, 0.035);
    haptic([12, 60, 12, 60, 24]);
  },
  /** A page or index tab is turned: two soft flicks. */
  page: () => {
    seq([[420, 0.012], [620, 0.014], [880, 0.016]], 0.022, 0.018);
    haptic(5);
  },
  /** A switch in the options. */
  toggle: () => {
    seq([[1100, 0.014], [1650, 0.02]], 0.035, 0.022);
    haptic(6);
  },
  /** The lamp's switch: a deep click with a short echo. */
  lamp: () => {
    seq([[240, 0.018], [160, 0.03]], 0.045, 0.045);
    haptic(12);
  },
  /** A sticker is pressed on. */
  stick: () => {
    seq([[392, 0.03], [587, 0.03], [880, 0.05]], 0.035, 0.028);
    haptic([6, 30, 14]);
  },
};

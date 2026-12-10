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

/** A short tick of the vibration motor on key presses (phones only; off together with the sound). */
export function haptic(ms = 8): void {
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
}

const seq = (notes: [number, number][], step = 0.09) => notes.forEach(([f, d], i) => f && tone(f, i * step, d));

export const sfx = {
  click: () => tone(1800, 0, 0.03, 0.03),
  call: () => seq([[1400, 0.08], [0, 0], [1400, 0.08], [0, 0], [1400, 0.08]], 0.1),
  happy: () => seq([[880, 0.08], [1109, 0.08], [1319, 0.08], [1760, 0.14]]),
  sad: () => seq([[660, 0.12], [520, 0.12], [400, 0.2]], 0.14),
  eat: () => seq([[700, 0.05], [0, 0], [700, 0.05], [0, 0], [700, 0.05]], 0.12),
  coin: () => seq([[1319, 0.06], [1976, 0.12]], 0.07),
  hatch: () => seq([[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.1], [784, 0.1], [1047, 0.25]], 0.11),
  bad: () => tone(200, 0, 0.18, 0.06),
};

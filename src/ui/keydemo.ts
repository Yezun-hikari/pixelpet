/**
 * "So geht’s", to try out: the three keys with a small LCD that answers like the device (same drawings, same order:
 * A next, B confirm, C back or the clock). It never touches the real pet.
 */
import { H, Lcd, W } from '../art/lcd.ts';
import { drawBackground, drawPetAt, GROUND, type Look } from '../art/scene.ts';
import { drawClock, drawMenu, type MenuEntry } from '../art/screens.ts';
import { POOP, type FrameName } from '../art/sprites.ts';
import { h } from './dom.ts';
import { icon } from './icons.ts';
import { calm } from './motion.ts';
import { sfx } from './sound.ts';

const SYMBOLS = [
  { id: 'feed', name: 'Füttern' },
  { id: 'light', name: 'Licht' },
  { id: 'clean', name: 'Putzen' },
] as const;
const MEALS: MenuEntry[] = [
  { label: 'MAHLZEIT', icon: 'meal' },
  { label: 'SNACK', icon: 'snack' },
];
const FRAME_MS = 260;

export function keyDemo(look: Look): HTMLElement {
  const canvas = h('canvas', { class: 'lcd mini', 'aria-hidden': 'true' });
  const lcd = new Lcd(canvas, 3);
  const icons = SYMBOLS.map((s) => h('span', { class: 'demo-ico' }, icon(s.id)));
  const said = h('p', { class: 'demo-said', role: 'status', text: 'Probier es aus: Drück A.' });
  let screen: 'room' | 'menu' | 'clock' = 'room';
  let selected = -1;
  let entry = 0;
  let lit = true;
  let dirty = true;
  let timer = 0;

  const draw = (frame: FrameName = 'idle0') => {
    if (screen === 'menu') drawMenu(lcd, MEALS, entry, 0);
    else if (screen === 'clock') drawClock(lcd, Date.now());
    else {
      lcd.clear();
      drawBackground(lcd, null, 0);
      drawPetAt(lcd, look, W / 2 - 8, GROUND, frame, false);
      if (dirty) lcd.sprite(POOP, W - 13, H - 15);
    }
    lcd.flush(screen === 'room' && !lit);
    icons.forEach((el, i) => el.classList.toggle('on', i === selected));
  };
  /** The pet answers with a few frames, then stands still again. */
  const act = (frames: FrameName[]) => {
    clearTimeout(timer);
    const next = (i: number) => {
      draw(frames[i] ?? 'idle0');
      if (i < frames.length && canvas.isConnected) timer = window.setTimeout(() => next(i + 1), FRAME_MS);
    };
    next(calm() ? frames.length : 0);
  };

  const confirm = (): string => {
    if (screen === 'menu') {
      screen = 'room';
      act(entry ? ['eat0', 'eat1', 'eat0', 'happy', 'happy'] : ['eat0', 'eat1', 'eat0', 'eat1']);
      return entry ? 'B: Der Snack ist verputzt. Das macht froh.' : 'B: Mampf! Die Mahlzeit macht satt.';
    }
    if (selected < 0) {
      selected = 0;
      return 'B ohne Auswahl fängt beim ersten Symbol an: „Füttern“.';
    }
    const { id } = SYMBOLS[selected];
    if (id === 'feed') {
      screen = 'menu';
      entry = 0;
      return 'B öffnet das Menü. A wählt, B bestätigt, C geht zurück.';
    }
    if (id === 'light') {
      lit = !lit;
      return lit ? 'B: Licht an.' : 'B: Licht aus. Gut zum Schlafen.';
    }
    if (!dirty) return 'Hier ist schon alles sauber.';
    dirty = false;
    act(['happy', 'idle0', 'happy']);
    return 'B: Blitzblank! Das Häufchen ist weg.';
  };
  const press = (k: 'a' | 'b' | 'c'): string => {
    if (screen === 'clock') {
      screen = 'room';
      return 'Und wieder zurück im Zimmer.';
    }
    if (k === 'b') return confirm();
    if (k === 'a') {
      if (screen === 'menu') {
        entry = (entry + 1) % MEALS.length;
        return `A: weiter zu „${entry ? 'Snack' : 'Mahlzeit'}“. B bestätigt.`;
      }
      selected = (selected + 1) % SYMBOLS.length;
      return `A: „${SYMBOLS[selected].name}“ ist gewählt. B bestätigt.`;
    }
    if (screen === 'menu') {
      screen = 'room';
      return 'C: zurück, ohne etwas zu tun.';
    }
    if (selected >= 0) {
      selected = -1;
      return 'C hebt die Auswahl auf. Noch einmal C zeigt die Uhr.';
    }
    screen = 'clock';
    return 'C ohne Auswahl zeigt die Uhr.';
  };

  const key = (k: 'a' | 'b' | 'c', does: string) => {
    const b = h('button', { type: 'button', class: 'demo-key', 'aria-label': `Taste ${k.toUpperCase()} ausprobieren: ${does}`, title: 'Ausprobieren', 'data-focus': `demo-${k}` }, h('span', { class: 'howto-key', text: k.toUpperCase() }), h('span', { text: does }));
    b.addEventListener('click', () => {
      sfx.key();
      clearTimeout(timer);
      timer = 0;
      const text = press(k);
      if (!timer) draw();
      said.textContent = text;
    });
    return b;
  };
  draw();
  return h(
    'div',
    { class: 'keydemo', role: 'group', 'aria-label': 'Tasten zum Ausprobieren' },
    h('div', { class: 'demo-dev', 'aria-hidden': 'true' }, h('div', { class: 'demo-icons' }, ...icons), h('div', { class: 'mini-screen' }, canvas)),
    h('div', { class: 'demo-side' }, h('div', { class: 'demo-keys' }, key('a', 'wählt das nächste Symbol, im Menü den nächsten Eintrag'), key('b', 'bestätigt (OK)'), key('c', 'geht zurück – ohne Auswahl zeigt es die Uhr')), said),
  );
}

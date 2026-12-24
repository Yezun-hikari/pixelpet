import './style.css';
import { App } from './app.ts';
import * as A from './game/actions.ts';
import { goneText } from './game/info.ts';
import { hatched } from './game/sim.ts';
import { accountUrl, chipLabel, getClient, loginUrl, safeConfigured } from './online/account.ts';
import { supabaseTransport } from './online/live.ts';
import { h, setFocusFallback, setMessageSink } from './ui/dom.ts';
import { coinMark, icon } from './ui/icons.ts';
import { initInstall } from './ui/install.ts';
import { calm, onMoment, play as playOnce, toss } from './ui/motion.ts';
import type { LineState } from './ui/msgline.ts';
import { Nav } from './ui/nav.ts';
import { Panel } from './ui/panel.ts';
import { lampSwitch, room, shelfThings } from './ui/scene.ts';
import { roomLights, wakeRoom } from './ui/scene/life.ts';
import { initShell } from './ui/shell.ts';
import { initStatusBar } from './ui/statusbar.ts';
import { initTime } from './ui/time.ts';
import { Visits } from './ui/visit.ts';

// (the browser's offer comes once, early)
initInstall();
initShell();
// (asked later, when the lamp is tapped)
initTime();
initStatusBar();
// everything is measured and painted for the first time in its own letters; a slow network does not hold it up for long
const FONTS = ['400 1em Signika', '600 1em Signika', '700 1em Signika', "1em 'Dela Gothic One'"];
await Promise.race([Promise.all(FONTS.map((f) => document.fonts.load(f))).catch(() => undefined), new Promise((r) => setTimeout(r, 1200))]);
document.body.prepend(room());

const app = new App();
const panel = new Panel(app);
const line = app.device.line;
// every short message (coins, purchases, errors …) goes to the message line under the device
setMessageSink((msg, ico, error) => line.post(msg, error ? 'error' : 'event', ico));

// header = the shelf: the name in wooden letters, a few things, coins, account chip
const brand = document.querySelector<HTMLAnchorElement>('.topbar .brand')!;
brand.replaceChildren(h('span', { class: 'brand-name', text: 'Pixelpet' }));
brand.after(shelfThings());
document.querySelector('.topbar')!.after(lampSwitch());
wakeRoom(() => app.device.playing);
// (the running digits are for the eye; assistive tech gets the final number)
const coinCount = h('span', { class: 'n', 'aria-hidden': 'true' });
const coins = h('span', { class: 'coins', role: 'status', 'aria-label': 'Münzen' }, coinMark(), coinCount);
const chipText = h('span', { class: 'chip-text' });
const chipDot = h('span', { class: 'chip-dot', 'aria-hidden': 'true' });
const chip = h('a', { class: 'auth-chip', id: 'auth-status' }, h('span', { class: 'chip-avatar' }, icon('user'), chipDot), chipText);
document.querySelector('.topbar .right')!.append(coins, chip);
// phone subpages hide the top bar: a compact copy of the account chip sits in the view header
const chip2 = h('a', { class: 'auth-chip compact' }, h('span', { class: 'chip-avatar' }, icon('user'), h('span', { class: 'chip-dot', 'aria-hidden': 'true' })));
panel.headTools.append(chip2);

// the device view: device + message line (never on top of the LCD)
const homeTitle = h('h2', { class: 'sr-only', id: 'geraet-title', tabindex: -1, text: 'Gerät' });
const play = h('section', { class: 'play', 'aria-labelledby': 'geraet-title' }, homeTitle, h('span', { class: 'hook', 'aria-hidden': 'true' }), app.device.el, line.el);
const root = document.querySelector<HTMLElement>('#app')!;
root.append(play, panel.el);
root.before(app.fete.el);
// live visits: friends' online status, going over to them, guests in the own room, duels
const visits = new Visits(app, {
  // (nav exists by the time anything is visited)
  showDevice: () => nav.go(''),
  transport: () => (safeConfigured() ? supabaseTransport(getClient()) : null),
});
panel.visits = visits;
const nav = new Nav(panel, app.device, homeTitle);
root.append(nav.bar);
// a dialog whose opener is hidden now (other view) hands the focus to the current view's heading
setFocusFallback(() => nav.focus());
// after "Neues Ei" / "Abholen" the device is what matters (on phones' subpages: the view heading)
line.onActionDone = () => {
  if (app.device.el.offsetWidth > 0) homeTitle.focus({ preventScroll: true });
  else nav.focus();
};
let bannerKey: string | null = null;

// earned coins fly from the LCD to the counter, which counts along as they land
let coinsShown = -1;
let coinsGoal = -1;
let coinsRaf = 0;
let coinsFlying = 0;
const COIN_FLIGHT = 620;
function showCoins(n: number): void {
  coinsShown = n;
  coinCount.textContent = n.toLocaleString('de-DE');
}
function countTo(goal: number, delay: number): void {
  cancelAnimationFrame(coinsRaf);
  if (coinsShown < 0 || calm() || document.hidden || coins.offsetWidth === 0) return showCoins(goal);
  const from = coinsShown;
  const ms = Math.min(700, 180 + Math.abs(goal - from) * 14);
  const t0 = performance.now() + delay;
  const step = (now: number) => {
    const k = Math.min(1, Math.max(0, (now - t0) / ms));
    const n = Math.round(from + (goal - from) * (1 - (1 - k) ** 2));
    if (n !== coinsShown) showCoins(n);
    if (k < 1) coinsRaf = requestAnimationFrame(step);
  };
  coinsRaf = requestAnimationFrame(step);
  if (goal < from) playOnce(coins, 'spend', 400);
}
onMoment((m, i) => {
  if (m !== 'coins' || calm()) return;
  const lcd = app.device.el.querySelector('.screen-lcd')!;
  const n = Math.min(6, Math.ceil((i.amount ?? 1) / 4));
  coinsFlying = Date.now();
  for (let c = 0; c < n; c++) void toss(coinMark(), lcd, coins.querySelector('.coin')!, { size: 24, ms: COIN_FLIGHT, delay: c * 75, steep: true }).then(() => coins.classList.contains('bump') || playOnce(coins, 'bump', 260));
});

function renderHeader(): void {
  const g = app.g;
  if (g.coins !== coinsGoal && app.device.told(renderHeader)) {
    countTo(g.coins, g.coins > coinsGoal && Date.now() - coinsFlying < 200 ? COIN_FLIGHT : 0);
    coinsGoal = g.coins;
    coins.title = `${g.coins} Münzen`;
    coins.setAttribute('aria-label', `${g.coins} Münzen`);
  }
  const s = app.online;
  // signed in, but the account cannot be reached (saving / loading failed): no green dot
  const offline = s.status === 'active' && app.sync.cloudError;
  chipText.textContent = chipLabel(s, offline);
  chip.dataset.status = offline ? 'offline' : s.status;
  if (s.status === 'unconfigured') {
    chip.removeAttribute('href');
    chip.title = 'Konten sind in dieser Version nicht eingerichtet – Speicherung nur in diesem Browser.';
  } else if (s.status === 'active' || s.status === 'pending') {
    chip.href = accountUrl();
    chip.title = offline ? 'Keine Verbindung zum Konto – dein Spielstand wird hochgeladen, sobald sie wieder steht. (Konto verwalten)' : 'Konto verwalten';
  } else {
    chip.href = loginUrl();
    chip.title = 'Mit deinem yezun.de-Konto anmelden: Haustier auf allen Geräten, Freunde besuchen';
  }

  chip2.dataset.status = chip.dataset.status;
  chip2.title = chip.title;
  chip2.setAttribute('aria-label', `Konto: ${chipText.textContent}`);
  if (chip.hasAttribute('href')) chip2.setAttribute('href', chip.getAttribute('href')!);
  else chip2.removeAttribute('href');
  if (!chip2.hasAttribute('href')) chip2.setAttribute('role', 'img');
  else chip2.removeAttribute('role');

  // banners (pet gone, daycare, account trouble): compact, in the message line, with their button
  const p = g.pet;
  let b: LineState | null = null;
  if (p.stage === 'gone') b = { text: goneText(p), icon: 'star', action: { label: 'Neues Ei', run: () => app.newEgg() }, key: `gone:${p.id}` };
  else if (g.daycare) b = { text: `${p.name} ist in der Tagesstätte.`, icon: 'pause', action: { label: 'Abholen', run: () => app.act(A.setDaycare(app.g, false)) }, key: 'daycare' };
  else if (app.sync.cloudError && s.status === 'active') b = { text: 'Speichern im Konto klappt gerade nicht – wird wiederholt.', icon: 'alert', key: 'cloud' };
  const key = b ? `${b.key}|${b.text}` : '';
  if (key !== bannerKey) {
    bannerKey = key;
    line.setBanner(b);
  }
  nav.update(app.proposals.length, app.friendRequests.length);
}

app.onChange(() => renderHeader());
// the pet's light switch is the room's, too (an egg, a farewell and the daycare are never dark)
const petLight = () => roomLights(app.g.pet.lightsOn || app.g.daycare || !hatched(app.g.pet));
app.onChange(petLight);
app.start();
renderHeader();
petLight();
document.documentElement.classList.remove('boot');

if (import.meta.env.DEV) (window as unknown as { __pixelpet: unknown }).__pixelpet = { app, panel, nav, visits };

// Service workers are refused in sandboxed frames (e.g. a preview); the game works without one.
try {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    const sw = navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: 'none' });
    sw.catch(() => undefined);
    // an app left open for days (installed on a phone) never navigates: look for a new version when it comes back
    let checked = Date.now();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || Date.now() - checked < 10 * 60_000) return;
      checked = Date.now();
      void sw.then((reg) => reg.update()).catch(() => undefined);
    });
  }
} catch {
  /* not available here */
}

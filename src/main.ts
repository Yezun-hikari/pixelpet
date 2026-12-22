import './style.css';
import { App } from './app.ts';
import * as A from './game/actions.ts';
import { goneText } from './game/info.ts';
import { hatched } from './game/sim.ts';
import { accountUrl, chipLabel, getClient, loginUrl, safeConfigured } from './online/account.ts';
import { supabaseTransport } from './online/live.ts';
import { h, setFocusFallback, setMessageSink } from './ui/dom.ts';
import { coinMark, icon } from './ui/icons.ts';
import type { LineState } from './ui/msgline.ts';
import { Nav } from './ui/nav.ts';
import { Panel } from './ui/panel.ts';
import { lampSwitch, room, shelfThings } from './ui/scene.ts';
import { roomLights, wakeRoom } from './ui/scene/life.ts';
import { initShell } from './ui/shell.ts';
import { initTime } from './ui/time.ts';
import { Visits } from './ui/visit.ts';

initShell();
initTime();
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
const coinCount = h('span', { class: 'n' });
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

let lastCoins = -1;
function renderHeader(): void {
  const g = app.g;
  if (g.coins !== lastCoins) {
    if (lastCoins >= 0 && g.coins > lastCoins) {
      coins.classList.remove('bump');
      void coins.offsetWidth;
      coins.classList.add('bump');
    }
    lastCoins = g.coins;
    coinCount.textContent = g.coins.toLocaleString('de-DE');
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

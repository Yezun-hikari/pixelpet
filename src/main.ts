import './style.css';
import { App } from './app.ts';
import * as A from './game/actions.ts';
import { goneText } from './game/info.ts';
import { accountUrl, chipLabel, loginUrl } from './online/account.ts';
import { button, h } from './ui/dom.ts';
import { icon, logoMark } from './ui/icons.ts';
import { Panel } from './ui/panel.ts';
import { initShell } from './ui/shell.ts';

initShell();

const app = new App();
const panel = new Panel(app);

// header: logo, coins, account chip
const brand = document.querySelector<HTMLAnchorElement>('.topbar .brand')!;
brand.replaceChildren(logoMark(30), h('span', { class: 'brand-name', text: 'Pixelpet' }));
const coinCount = h('span', { class: 'n' });
const coins = h('span', { class: 'coins', role: 'status', 'aria-label': 'Münzen' }, h('span', { class: 'coin-ico' }, icon('coin')), coinCount);
const chipText = h('span', { class: 'chip-text' });
const chipDot = h('span', { class: 'chip-dot', 'aria-hidden': 'true' });
const chip = h('a', { class: 'auth-chip', id: 'auth-status' }, h('span', { class: 'chip-avatar' }, icon('user'), chipDot), chipText);
document.querySelector('.topbar .right')!.append(coins, chip);

// banner below the device (pet gone, daycare)
const banner = h('div', { class: 'banner', role: 'status' });

// the speech bubble, the banner and short messages (toasts) live below the device, never on top of the LCD
const toastEl = document.getElementById('toast')!;
const talk = h('div', { class: 'talk' }, app.device.talk, banner, toastEl);
const play = h('div', { class: 'play' }, app.device.el, talk);
const root = document.querySelector<HTMLElement>('#app')!;
root.append(play, panel.el);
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
  chipText.textContent = chipLabel(s);
  chip.dataset.status = s.status;
  if (s.status === 'unconfigured') {
    chip.removeAttribute('href');
    chip.title = 'Konten sind in dieser Version nicht eingerichtet – Speicherung nur in diesem Browser.';
  } else if (s.status === 'active' || s.status === 'pending') {
    chip.href = accountUrl();
    chip.title = 'Konto verwalten';
  } else {
    chip.href = loginUrl();
    chip.title = 'Mit deinem yezun.de-Konto anmelden: Haustier auf allen Geräten, Freunde besuchen';
  }

  const p = g.pet;
  // rebuild the banner only when its content changes (keeps keyboard focus on its button)
  const key = p.stage === 'gone' ? `gone:${goneText(p)}` : g.daycare ? `daycare:${p.name}` : '';
  if (key === bannerKey) return;
  bannerKey = key;
  let content: Node[] = [];
  if (p.stage === 'gone') {
    content = [
      h('span', { class: 'banner-ico' }, icon('star')),
      h('p', { text: goneText(p) }),
      button('Neues Ei', () => app.newEgg(), { class: 'btn primary' }),
    ];
  } else if (g.daycare) {
    content = [h('span', { class: 'banner-ico' }, icon('pause')), h('p', { text: `${p.name} ist in der Tagesstätte.` }), button('Abholen', () => app.act(A.setDaycare(app.g, false)), { class: 'btn primary' })];
  }
  banner.replaceChildren(...content);
  banner.hidden = content.length === 0;
  play.classList.toggle('has-banner', content.length > 0);
}

app.onChange(() => renderHeader());
app.start();
renderHeader();

if (import.meta.env.DEV) (window as unknown as { __pixelpet: unknown }).__pixelpet = { app, panel };

// Service workers are refused in sandboxed frames (e.g. a preview); the game works without one.
try {
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => undefined);
  }
} catch {
  /* not available here */
}

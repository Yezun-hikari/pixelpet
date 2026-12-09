import './style.css';
import { App } from './app.ts';
import { spriteCanvas } from './art/lcd.ts';
import { COIN } from './art/sprites.ts';
import { accountUrl, chipLabel, loginUrl } from './online/account.ts';
import { button, h } from './ui/dom.ts';
import { Panel } from './ui/panel.ts';

const app = new App();
const panel = new Panel(app);

// header: coins + account chip
const coins = h('span', { class: 'coins', title: 'Münzen' }, spriteCanvas(COIN, 3, { color: '#b8860b' }), h('span', { class: 'n' }));
const chip = h('a', { class: 'auth-chip', id: 'auth-status' });
document.querySelector('.topbar .right')!.append(coins, chip);

// banner below the device (pet gone, daycare)
const banner = h('div', { class: 'banner', role: 'status' });

const root = document.querySelector<HTMLElement>('#app')!;
root.append(h('div', { class: 'play' }, app.device.el, banner), panel.el);

function renderHeader(): void {
  const g = app.g;
  coins.querySelector('.n')!.textContent = String(g.coins);
  const s = app.online;
  chip.textContent = chipLabel(s);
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
  let content: Node[] = [];
  if (p.stage === 'gone') {
    const cause = { hunger: 'Es hatte zu lange Hunger.', krankheit: 'Es war zu lange krank.', alter: 'Es hatte ein langes, schönes Leben.' }[p.cause ?? 'alter'];
    content = [h('p', { text: `${p.name} ist zu den Sternen gereist. ${cause}` }), button('Neues Ei', () => app.newEgg(), { class: 'btn primary' })];
  } else if (g.daycare) {
    content = [h('p', { text: `${p.name} ist in der Tagesstätte.` }), button('Abholen', () => panel.show('optionen'))];
  }
  banner.replaceChildren(...content);
  banner.hidden = content.length === 0;
}

app.onChange(() => renderHeader());
app.start();
renderHeader();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL });
}

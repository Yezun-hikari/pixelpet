/** Modal dialogs: naming, choosing between two pets, confirmations. */
import { FORMS, NAME_IDEAS, PET_NAME_RE, STAGE_NAME } from '../game/rules.ts';
import type { Game } from '../game/types.ts';
import { miniLcd } from './device.ts';
import { button, formatAge, h, modal } from './dom.ts';

export function askName(current: string): Promise<string | null> {
  return modal<string | null>(
    (close) => {
      const input = h('input', { type: 'text', value: current, maxlength: 16, minlength: 3, autocomplete: 'off', 'aria-describedby': 'name-help', id: 'pet-name' });
      const err = h('p', { class: 'error', role: 'alert' });
      const ok = () => {
        const v = input.value.trim().replace(/\s+/g, ' ');
        if (!PET_NAME_RE.test(v)) {
          err.textContent = '3 bis 16 Zeichen: Buchstaben, Ziffern, Leerzeichen, _ oder -.';
          return;
        }
        close(v);
      };
      input.addEventListener('keydown', (e) => e.key === 'Enter' && ok());
      setTimeout(() => input.select(), 50);
      return [
        h('h2', { text: 'Wie soll dein Haustier heißen?' }),
        h('label', { for: 'pet-name', text: 'Name' }),
        input,
        h('p', { id: 'name-help', class: 'muted small', text: 'Freunde sehen den Namen, wenn du online spielst.' }),
        err,
        h(
          'div',
          { class: 'toolbar' },
          button('Zufällig', () => {
            input.value = NAME_IDEAS[Math.floor(Math.random() * NAME_IDEAS.length)];
          }),
          button('Los geht’s', ok, { class: 'btn primary' }),
        ),
      ];
    },
    { label: 'Name', onCancel: null },
  );
}

function petCard(g: Game, title: string): { el: HTMLElement; stop: () => void } {
  const p = g.pet;
  const lcd = miniLcd({ form: p.form, hat: g.hat, bg: g.bg, senior: p.stage === 'senior' }, 3);
  const el = h(
    'div',
    { class: 'pet-card' },
    h('h3', { text: title }),
    lcd.el,
    h('p', { text: `${p.name} – ${FORMS[p.form].name} (${STAGE_NAME[p.stage]})` }),
    h('p', { class: 'muted small', text: `Alter ${formatAge(p.ageMin)} · Generation ${p.generation} · ${g.coins} Münzen · ${g.lexicon.length} Lexikon-Einträge` }),
  );
  return { el, stop: lcd.stop };
}

export function choosePet(browser: Game, account: Game): Promise<'browser' | 'account'> {
  const a = petCard(browser, 'In diesem Browser');
  const b = petCard(account, 'In deinem Konto');
  return modal<'browser' | 'account'>(
    (close) => {
      const done = (v: 'browser' | 'account') => {
        a.stop();
        b.stop();
        close(v);
      };
      return [
        h('h2', { text: 'Welches Haustier möchtest du behalten?' }),
        h('p', { text: 'In deinem Konto lebt schon ein anderes Haustier. Das gewählte lebt danach im Konto (auf allen Geräten); das andere wird ersetzt.' }),
        h('div', { class: 'pet-compare' }, a.el, b.el),
        h('div', { class: 'toolbar' }, button('Browser-Haustier übernehmen', () => done('browser')), button('Konto-Haustier behalten', () => done('account'), { class: 'btn primary' })),
      ];
    },
    { label: 'Haustier wählen', onCancel: 'account', wide: true },
  );
}

export function confirmDialog(title: string, text: string, okLabel: string, danger = false): Promise<boolean> {
  return modal<boolean>(
    (close) => [
      h('h2', { text: title }),
      h('p', { text }),
      h('div', { class: 'toolbar' }, button('Abbrechen', () => close(false)), button(okLabel, () => close(true), { class: danger ? 'btn danger' : 'btn primary' })),
    ],
    { label: title, onCancel: false },
  );
}

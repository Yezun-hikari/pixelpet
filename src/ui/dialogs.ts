/** Modal dialogs: naming, choosing between two pets, confirmations. */
import { FORMS, NAME_IDEAS, PET_NAME_RE, STAGE_NAME } from '../game/rules.ts';
import type { Game } from '../game/types.ts';
import { miniLcd } from './device.ts';
import { ageText } from '../game/info.ts';
import { button, h, modal } from './dom.ts';

export function askName(current: string): Promise<string | null> {
  return modal<string | null>(
    (close) => {
      const input = h('input', { type: 'text', value: current, maxlength: 16, minlength: 3, autocomplete: 'off', 'aria-describedby': 'name-help', id: 'pet-name' });
      const err = h('p', { class: 'error', role: 'alert' });
      const ok = () => {
        const v = input.value.trim().replace(/\s+/g, ' ');
        if (!PET_NAME_RE.test(v)) {
          input.setAttribute('aria-invalid', 'true');
          err.textContent = '3 bis 16 Zeichen: Buchstaben, Ziffern, Leerzeichen, _ oder -.';
          input.focus();
          return;
        }
        close(v);
      };
      input.addEventListener('keydown', (e) => e.key === 'Enter' && ok());
      input.addEventListener('input', () => {
        input.removeAttribute('aria-invalid');
        err.textContent = '';
      });
      // once the dialog is open
      queueMicrotask(() => input.select());
      const ideas = h('div', { class: 'chips', role: 'group', 'aria-label': 'Namensideen' });
      const pick = () => {
        const shuffled = [...NAME_IDEAS].sort(() => Math.random() - 0.5).slice(0, 3);
        ideas.replaceChildren(
          ...shuffled.map((n) =>
            button(n, () => {
              input.value = n;
              input.focus();
            }, { class: 'chip' }),
          ),
        );
      };
      pick();
      return [
        h('h2', { text: 'Wie nennst du dein Haustier?' }),
        h('label', { for: 'pet-name', class: 'sr-only', text: 'Name' }),
        input,
        h('p', { id: 'name-help', class: 'muted small', text: '3 bis 16 Zeichen, später in den Optionen änderbar. Freunde sehen ihn, wenn du online spielst.' }),
        err,
        h('div', { class: 'idea-row' }, h('span', { class: 'small muted', text: 'Ideen:' }), ideas, button('Andere', pick, { class: 'btn ghost small', 'aria-label': 'Andere Namensideen' })),
        h('div', { class: 'toolbar' }, button('Los geht’s', ok, { class: 'btn primary' })),
      ];
    },
    // a real choice only: no close button / Escape, and navigating (back gesture) does not cancel it either
    { label: 'Name', onCancel: null, explicit: true },
  );
}

function petCard(g: Game, title: string): { el: HTMLElement; stop: () => void } {
  const p = g.pet;
  const lcd = miniLcd({ form: p.form, hat: g.hat, bg: g.bg, senior: p.stage === 'senior' }, 3);
  const fact = (k: string, v: string) => h('div', {}, h('dt', { text: k }), h('dd', { text: v }));
  const el = h(
    'div',
    { class: 'pet-card' },
    h('h3', { text: title }),
    lcd.el,
    h('p', { class: 'pet-card-name', text: p.name }),
    h('p', { class: 'muted small', text: `${FORMS[p.form].name} · ${STAGE_NAME[p.stage]}` }),
    h(
      'dl',
      { class: 'facts' },
      fact('Alter', ageText(p)),
      fact('Generation', String(p.generation)),
      fact('Münzen', String(g.coins)),
      fact('Lexikon', String(g.lexicon.length)),
    ),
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
        h('p', { class: 'muted', text: 'In deinem Konto lebt schon ein anderes Haustier. Das gewählte lebt danach im Konto (auf allen Geräten); das andere wird ersetzt.' }),
        h('div', { class: 'pet-compare' }, a.el, b.el),
        h('div', { class: 'toolbar' }, button('Browser-Haustier übernehmen', () => done('browser')), button('Konto-Haustier behalten', () => done('account'), { class: 'btn primary' })),
      ];
    },
    { label: 'Haustier wählen', onCancel: 'account', wide: true, explicit: true },
  );
}

export function confirmDialog(title: string, text: string, okLabel: string, danger = false): Promise<boolean> {
  return modal<boolean>(
    (close) => [
      h('h2', { text: title }),
      h('p', { class: 'muted', text }),
      h('div', { class: 'toolbar' }, button('Abbrechen', () => close(false)), button(okLabel, () => close(true), { class: danger ? 'btn danger solid' : 'btn primary' })),
    ],
    { label: title, onCancel: false },
  );
}

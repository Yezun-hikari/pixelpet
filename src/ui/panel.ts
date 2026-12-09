/** Everything below the device: shop, wardrobe, lexicon, achievements, diary, friends, leaderboard, options. */
import type { App } from '../app.ts';
import { Lcd, spriteCanvas } from '../art/lcd.ts';
import { drawBackground } from '../art/scene.ts';
import { HATS, PETS } from '../art/sprites.ts';
import * as A from '../game/actions.ts';
import { ACHIEVEMENTS, FORM_IDS, FORMS, GIFT_ITEMS, ITEM, ITEMS, STAGE_NAME, type ItemKind } from '../game/rules.ts';
import { hatched, newGame, normalize } from '../game/sim.ts';
import type { GameEvent } from '../game/types.ts';
import { accountUrl, errorMessage, loginUrl, readSession, statusHint } from '../online/account.ts';
import { STICKERS, type Board, type Profile } from '../online/social.ts';
import { miniLcd, itemIcon } from './device.ts';
import { confirmDialog } from './dialogs.ts';
import { button, formatAge, formatTime, h, modal, toast } from './dom.ts';
import { setSound } from './sound.ts';

type Tab = 'laden' | 'schrank' | 'lexikon' | 'erfolge' | 'tagebuch' | 'freunde' | 'rangliste' | 'optionen';
const TABS: [Tab, string][] = [
  ['laden', 'Laden'],
  ['schrank', 'Schrank'],
  ['lexikon', 'Lexikon'],
  ['erfolge', 'Erfolge'],
  ['tagebuch', 'Tagebuch'],
  ['freunde', 'Freunde'],
  ['rangliste', 'Bestenliste'],
  ['optionen', 'Optionen'],
];
/** Tabs with form fields or network data: not re-rendered by game ticks. */
const STICKY: Tab[] = ['freunde', 'rangliste', 'optionen'];

const CAUSE: Record<string, string> = { hunger: 'Hunger', krankheit: 'Krankheit', alter: 'hohes Alter' };
const KIND_NAME: Record<ItemKind, string> = { food: 'Essen', toy: 'Spielzeug', hat: 'Accessoires', bg: 'Hintergründe' };

export class Panel {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private tab: Tab = 'laden';
  private board: Board = 'age_min';
  private stops: (() => void)[] = [];

  constructor(private readonly app: App) {
    const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Bereiche' });
    for (const [id, label] of TABS) {
      const b = h('button', { type: 'button', role: 'tab', class: 'tab', id: `tab-${id}`, 'aria-controls': 'panel-body', text: label });
      b.addEventListener('click', () => this.show(id));
      this.tabs.set(id, b);
      list.append(b);
    }
    this.body = h('div', { class: 'panel-body', id: 'panel-body', role: 'tabpanel' });
    this.el = h('section', { class: 'panel', 'aria-label': 'Mehr' }, list, this.body);
    app.onChange((full) => {
      if (full && !STICKY.includes(this.tab)) this.render();
    });
    this.show('laden');
  }

  show(tab: Tab): void {
    this.tab = tab;
    for (const [id, b] of this.tabs) {
      b.setAttribute('aria-selected', String(id === tab));
      b.tabIndex = id === tab ? 0 : -1;
    }
    this.body.setAttribute('aria-labelledby', `tab-${tab}`);
    this.render();
  }

  render(): void {
    this.stops.forEach((s) => s());
    this.stops = [];
    const nodes = this[this.tab]();
    this.body.replaceChildren(...nodes);
  }

  // ---------- local ----------

  private laden(): Node[] {
    const g = this.app.g;
    const out: Node[] = [h('p', { class: 'muted', text: `Du hast ${g.coins} Münzen. Münzen gibt es für Minispiele, den Tagesbonus, Erfolge und Besuche.` })];
    for (const kind of ['food', 'toy', 'hat', 'bg'] as ItemKind[]) {
      const grid = h('div', { class: 'grid' });
      for (const item of ITEMS.filter((i) => i.kind === kind)) {
        const owned = kind !== 'food' && g.owned.includes(item.id);
        const count = kind === 'food' ? g.inventory[item.id] ?? 0 : 0;
        grid.append(
          h(
            'div',
            { class: 'card' },
            h('div', { class: 'card-head' }, itemIcon(item.id) ?? previewIcon(item.id), h('strong', { text: item.name })),
            h('p', { class: 'small', text: item.desc }),
            count ? h('p', { class: 'small muted', text: `Im Vorrat: ${count}` }) : null,
            owned
              ? h('p', { class: 'small ok', text: 'Gekauft – im Schrank' })
              : button(`Kaufen · ${item.price}`, () => this.app.act(A.buy(g, item.id)), { disabled: g.coins < item.price }),
          ),
        );
      }
      out.push(h('h3', { text: KIND_NAME[kind] }), grid);
    }
    return out;
  }

  private schrank(): Node[] {
    const g = this.app.g;
    const out: Node[] = [];
    const food = Object.entries(g.inventory).filter(([, n]) => n > 0);
    out.push(h('h3', { text: 'Vorrat' }));
    out.push(
      food.length
        ? h('ul', { class: 'plain' }, ...food.map(([id, n]) => h('li', {}, itemIcon(id, 3), ` ${ITEM[id]?.name ?? id} × ${n}`)))
        : h('p', { class: 'muted', text: 'Leer. Essen gibt es im Laden – oder als Geschenk von Freunden. Füttern über das Gabel-Symbol.' }),
    );
    for (const kind of ['hat', 'bg'] as const) {
      const owned = g.owned.filter((o) => ITEM[o]?.kind === kind);
      out.push(h('h3', { text: KIND_NAME[kind] }));
      if (!owned.length) {
        out.push(h('p', { class: 'muted', text: 'Noch nichts gekauft.' }));
        continue;
      }
      const row = h('div', { class: 'toolbar wrap' });
      row.append(button('Keins', () => this.equip(kind, null), { 'aria-pressed': String(g[kind] === null) }));
      for (const id of owned) row.append(button(ITEM[id].name, () => this.equip(kind, id), { 'aria-pressed': String(g[kind] === id) }));
      out.push(row);
    }
    const toys = g.owned.filter((o) => ITEM[o]?.kind === 'toy');
    out.push(h('h3', { text: 'Spielzeug' }));
    out.push(
      toys.length
        ? h('p', { text: `${toys.map((t) => ITEM[t].name).join(', ')} – zu finden im Spiel-Menü (Ball-Symbol).` })
        : h('p', { class: 'muted', text: 'Noch kein Spielzeug.' }),
    );
    return out;
  }

  private equip(kind: 'hat' | 'bg', id: string | null): void {
    A.equip(this.app.g, kind, id);
    this.app.act([]);
  }

  private lexikon(): Node[] {
    const g = this.app.g;
    const grid = h('div', { class: 'grid lexicon' });
    for (const f of FORM_IDS) {
      const known = g.lexicon.includes(f);
      grid.append(
        h(
          'div',
          { class: known ? 'card' : 'card unknown' },
          spriteCanvas(known ? PETS[f] : PETS[f].map((r) => r.replace(/#/g, '.')), 4, { bg: '#b9c79c' }),
          h('strong', { text: known ? FORMS[f].name : '???' }),
          h('p', { class: 'small muted', text: `${STAGE_NAME[FORMS[f].stage]}${known ? ` · ${FORMS[f].hint}` : ''}` }),
        ),
      );
    }
    return [h('p', { class: 'muted', text: `${g.lexicon.length} von ${FORM_IDS.length} Formen entdeckt. Welche Form dein Haustier annimmt, hängt von deiner Pflege ab.` }), grid];
  }

  private erfolge(): Node[] {
    const g = this.app.g;
    const list = h('ul', { class: 'achievements' });
    for (const a of ACHIEVEMENTS) {
      const done = g.achievements.includes(a.id);
      list.append(
        h('li', { class: done ? 'done' : '' }, h('strong', { text: `${done ? '★' : '☆'} ${a.name}` }), h('span', { class: 'small muted', text: ` – ${a.desc} (+${a.reward})` })),
      );
    }
    const s = g.stats;
    return [
      h('p', { class: 'muted', text: `${g.achievements.length} von ${ACHIEVEMENTS.length} Erfolgen.` }),
      list,
      h('h3', { text: 'Statistik' }),
      h(
        'ul',
        { class: 'plain small' },
        h('li', { text: `Mahlzeiten ${s.meals} · Snacks ${s.snacks} · Saubergemacht ${s.cleaned} · Geheilt ${s.healed}` }),
        h('li', { text: `Spiele ${s.gamesPlayed} (gewonnen ${s.gamesWon}) · Münzen verdient ${s.coinsEarned}` }),
        h('li', { text: `Besuche ${s.visits} · Geschenke verschickt ${s.giftsSent}, bekommen ${s.giftsReceived}` }),
        h('li', { text: `Tagesbonus-Serie: ${g.bonusStreak} ${g.bonusStreak === 1 ? 'Tag' : 'Tage'}` }),
      ),
    ];
  }

  private tagebuch(): Node[] {
    const g = this.app.g;
    const out: Node[] = [h('h3', { text: 'Neuigkeiten' })];
    out.push(
      g.log.length
        ? h('ul', { class: 'log' }, ...g.log.map((l) => h('li', {}, h('time', { text: formatTime(l.t) }), ` ${l.text}`)))
        : h('p', { class: 'muted', text: 'Noch nichts passiert.' }),
    );
    out.push(h('h3', { text: 'Ahnengalerie' }));
    out.push(
      g.history.length
        ? h(
            'ul',
            { class: 'plain' },
            ...g.history.map((e) =>
              h('li', {}, spriteCanvas(PETS[e.form], 2), ` Gen. ${e.generation}: ${e.name} (${FORMS[e.form].name}) – ${formatAge(e.ageMin)}, ${CAUSE[e.cause]}`),
            ),
          )
        : h('p', { class: 'muted', text: 'Hier erscheinen deine früheren Haustiere.' }),
    );
    return out;
  }

  // ---------- online ----------

  private accountBox(): Node {
    const s = this.app.online;
    const box = h('div', { class: `account-box ${s.status}` }, h('p', { text: statusHint(s) }));
    if (s.status === 'guest' || s.status === 'signedOut') box.append(h('a', { class: 'btn primary', href: loginUrl(), text: 'Anmelden oder registrieren' }));
    if (s.status === 'pending' || s.status === 'active') box.append(h('a', { class: 'btn', href: accountUrl(), text: 'Konto verwalten' }));
    if (this.app.profileError) box.append(h('p', { class: 'error', text: `Profil: ${this.app.profileError}` }));
    if (this.app.sync.cloudError && s.status === 'active') box.append(h('p', { class: 'error', text: 'Speichern im Konto gerade nicht möglich – wird automatisch erneut versucht.' }));
    return box;
  }

  private freunde(): Node[] {
    const app = this.app;
    const out: Node[] = [this.accountBox()];
    if (app.online.status !== 'active' || !app.social) return out;
    const me = app.online.userId!;
    if (!app.g.settings.listed) {
      out.push(h('p', { class: 'muted', text: 'Dein Haustier ist verborgen (Optionen). Freunde können es nicht finden und nicht besuchen.' }));
    }

    const input = h('input', { type: 'text', placeholder: 'Benutzername', 'aria-label': 'Benutzername des Freundes', autocomplete: 'off', maxlength: 20 });
    const err = h('p', { class: 'error', role: 'alert' });
    const add = async () => {
      const name = input.value.trim().toLowerCase();
      if (!name) return;
      try {
        await app.social!.addFriend(name);
        input.value = '';
        const ev: GameEvent[] = [];
        A.unlockFriend(app.g, ev);
        app.act(ev);
        toast(`${name} ist jetzt in deiner Freundesliste.`);
        this.render();
      } catch (e) {
        err.textContent = await errorMessage(e, 'Hinzufügen fehlgeschlagen.');
      }
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && void add());
    out.push(
      h('h3', { text: 'Freund hinzufügen' }),
      h('div', { class: 'toolbar' }, input, button('Hinzufügen', () => void add(), { class: 'btn primary' })),
      err,
      h('p', { class: 'small muted', text: `Dein Benutzername zum Weitergeben: ${app.online.username}` }),
    );

    const list = h('div', { class: 'grid friends' }, h('p', { class: 'muted', text: 'Lade Freunde …' }));
    out.push(h('h3', { text: 'Deine Freunde' }), list);
    void app.social.friends(me).then(
      (friends) => {
        if (!friends.length) {
          list.replaceChildren(h('p', { class: 'muted', text: 'Noch keine Freunde. Füge jemanden über den Benutzernamen hinzu.' }));
          return;
        }
        list.replaceChildren(...friends.map((f) => this.friendCard(f, true)));
      },
      async (e) => list.replaceChildren(h('p', { class: 'error', text: await errorMessage(e, 'Freunde konnten nicht geladen werden.') })),
    );
    return out;
  }

  private friendCard(f: Profile, isFriend: boolean): HTMLElement {
    const mini = miniLcd({ form: f.form, hat: f.hat, bg: f.bg, senior: f.stage === 'senior' }, 2);
    this.stops.push(mini.stop);
    const state = f.stage === 'gone' ? 'bei den Sternen' : f.daycare ? 'in der Tagesstätte' : f.asleep ? 'schläft' : f.sick ? 'ist krank' : '';
    return h(
      'div',
      { class: 'card friend' },
      mini.el,
      h('strong', { text: `${f.pet_name}` }),
      h('p', { class: 'small', text: `von ${f.username} · ${FORMS[f.form]?.name ?? '?'} · ${formatAge(f.age_min)}${state ? ` · ${state}` : ''}` }),
      h('div', { class: 'toolbar' }, button('Besuchen', () => void this.visit(f, isFriend), { class: 'btn primary' })),
    );
  }

  private async visit(f: Profile, isFriend: boolean): Promise<void> {
    const app = this.app;
    if (!app.social || app.online.status !== 'active') return;
    let first = false;
    try {
      if (f.user_id !== app.online.userId) first = await app.social.visit(f.user_id);
    } catch (e) {
      toast(await errorMessage(e, 'Besuch fehlgeschlagen.'));
    }
    if (first) app.act(A.visitReward(app.g, Date.now()));
    const mini = miniLcd({ form: f.form, hat: f.hat, bg: f.bg, senior: f.stage === 'senior' }, 5);
    const hearts = (n: number) => '♥'.repeat(n) + '♡'.repeat(4 - n);
    await modal<void>(
      (close) => {
        const giftItems = GIFT_ITEMS.filter((i) => (app.g.inventory[i] ?? 0) > 0);
        const sel = h('select', { 'aria-label': 'Geschenk' }, ...giftItems.map((i) => h('option', { value: i, text: `${ITEM[i].name} (${app.g.inventory[i]})` })));
        const sticker = h('select', { 'aria-label': 'Nachricht' }, ...STICKERS.map((s, i) => h('option', { value: String(i), text: s })));
        const msg = h('p', { role: 'status', class: 'small' });
        const send = async () => {
          const item = sel.value;
          if (!item || !(app.g.inventory[item] > 0)) return;
          try {
            await app.social!.sendGift(f.user_id, item, Number(sticker.value));
            app.act(A.giftSent(app.g, item));
            msg.textContent = `${ITEM[item].name} ist unterwegs zu ${f.pet_name}!`;
            sel.querySelector(`option[value="${item}"]`)!.textContent = `${ITEM[item].name} (${app.g.inventory[item] ?? 0})`;
          } catch (e) {
            msg.textContent = await errorMessage(e, 'Senden fehlgeschlagen.');
          }
        };
        const remove = async () => {
          if (!(await confirmDialog('Freund entfernen?', `${f.username} aus deiner Freundesliste entfernen?`, 'Entfernen'))) return;
          try {
            await app.social!.removeFriend(app.online.userId!, f.user_id);
            close();
            this.render();
          } catch (e) {
            msg.textContent = await errorMessage(e, 'Entfernen fehlgeschlagen.');
          }
        };
        const addFriend = async () => {
          try {
            await app.social!.addFriend(f.username);
            const ev: GameEvent[] = [];
            A.unlockFriend(app.g, ev);
            app.act(ev);
            msg.textContent = `${f.username} ist jetzt dein Freund.`;
          } catch (e) {
            msg.textContent = await errorMessage(e, 'Hinzufügen fehlgeschlagen.');
          }
        };
        const own = f.user_id === app.online.userId;
        return [
          h('h2', { text: `${f.pet_name} von ${f.username}` }),
          mini.el,
          h('p', { text: `${FORMS[f.form]?.name ?? '?'} · ${STAGE_NAME[f.stage]} · ${formatAge(f.age_min)} alt · Generation ${f.generation}` }),
          f.stage !== 'gone' && f.stage !== 'egg'
            ? h('p', { text: `Laune ${hearts(f.mood)}  Hunger ${hearts(f.hunger)}${f.sick ? ' · krank' : ''}${f.asleep ? ' · schläft' : ''}` })
            : null,
          h('p', { class: 'small muted', text: `Lexikon ${f.lexicon}/${FORM_IDS.length} · Erfolge ${f.achievements} · zuletzt aktiv ${formatTime(f.updated_at)}` }),
          first ? h('p', { class: 'ok', text: `Schöner Besuch! ${app.g.pet.name} freut sich (+5 Münzen).` }) : null,
          !own && giftItems.length
            ? h('div', { class: 'gift' }, h('h3', { text: 'Geschenk schicken' }), h('div', { class: 'toolbar wrap' }, sel, sticker, button('Schicken', () => void send(), { class: 'btn primary' })))
            : !own
              ? h('p', { class: 'small muted', text: 'Kauf im Laden Essen, um es zu verschenken (höchstens 5 Geschenke am Tag).' })
              : null,
          msg,
          h(
            'div',
            { class: 'toolbar' },
            !own && isFriend ? button('Freund entfernen', () => void remove(), { class: 'btn danger' }) : null,
            !own && !isFriend ? button('Als Freund hinzufügen', () => void addFriend()) : null,
            button('Schließen', () => close(), { class: 'btn primary' }),
          ),
        ];
      },
      { label: `Besuch bei ${f.pet_name}`, onCancel: undefined },
    );
    mini.stop();
  }

  private rangliste(): Node[] {
    const app = this.app;
    const out: Node[] = [];
    if (app.online.status === 'unconfigured') return [this.accountBox()];
    const boards: [Board, string][] = [
      ['age_min', 'Ältestes Haustier'],
      ['generation', 'Generationen'],
      ['lexicon', 'Lexikon'],
      ['coins', 'Münzen'],
    ];
    out.push(
      h(
        'div',
        { class: 'toolbar wrap' },
        ...boards.map(([b, label]) =>
          button(label, () => {
            this.board = b;
            this.render();
          }, { 'aria-pressed': String(this.board === b) }),
        ),
      ),
    );
    const table = h('div', {}, h('p', { class: 'muted', text: 'Lade …' }));
    out.push(table);
    if (app.online.status !== 'active') out.push(h('p', { class: 'small muted', text: 'Mit einem bestätigten Konto erscheint auch dein Haustier hier.' }));
    void (async () => {
      if (!(await readSession()) || !app.social) {
        table.replaceChildren(h('p', { class: 'error', text: 'Bestenliste gerade nicht erreichbar.' }));
        return;
      }
      try {
        const rows = await app.social.leaderboard(this.board);
        if (!rows.length) {
          table.replaceChildren(h('p', { class: 'muted', text: 'Noch niemand hier – sei die oder der Erste!' }));
          return;
        }
        const value = (r: Profile) =>
          this.board === 'age_min' ? formatAge(r.age_min) : this.board === 'generation' ? `Gen. ${r.generation}` : this.board === 'lexicon' ? `${r.lexicon}/${FORM_IDS.length}` : `${r.coins}`;
        const ol = h('ol', { class: 'board' });
        rows.forEach((r) => {
          const li = h(
            'li',
            { class: r.user_id === app.online.userId ? 'me' : '' },
            spriteCanvas(PETS[r.form] ?? PETS.egg, 2),
            h('span', { class: 'who', text: ` ${r.pet_name} (${r.username})` }),
            h('span', { class: 'val', text: value(r) }),
          );
          if (app.online.status === 'active') {
            li.tabIndex = 0;
            li.setAttribute('role', 'button');
            li.title = 'Besuchen';
            const go = () => void this.visit(r, false);
            li.addEventListener('click', go);
            li.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go()));
          }
          ol.append(li);
        });
        table.replaceChildren(ol);
      } catch (e) {
        table.replaceChildren(h('p', { class: 'error', text: await errorMessage(e, 'Bestenliste konnte nicht geladen werden.') }));
      }
    })();
    return out;
  }

  private optionen(): Node[] {
    const app = this.app;
    const g = app.g;
    const out: Node[] = [];

    // name
    const name = h('input', { type: 'text', value: g.pet.name, maxlength: 16, 'aria-label': 'Name des Haustiers' });
    const nameMsg = h('p', { class: 'small', role: 'status' });
    out.push(
      h('h3', { text: 'Name' }),
      h(
        'div',
        { class: 'toolbar' },
        name,
        button('Umbenennen', () => {
          const err = A.rename(app.g, name.value);
          nameMsg.textContent = err ?? 'Gespeichert.';
          if (!err) {
            app.act([]);
            void app.publish(true);
          }
        }),
      ),
      nameMsg,
    );

    // toggles
    const toggle = (label: string, checked: boolean, on: (v: boolean) => void, help?: string) => {
      const id = `opt-${label.replace(/\W/g, '')}`;
      const box = h('input', { type: 'checkbox', id, checked });
      box.addEventListener('change', () => on(box.checked));
      return h('div', { class: 'check' }, box, h('label', { for: id, text: ` ${label}` }), help ? h('p', { class: 'small muted', text: help }) : null);
    };
    out.push(
      h('h3', { text: 'Einstellungen' }),
      toggle('Ton', g.settings.sound, (v) => {
        app.g.settings.sound = v;
        setSound(v);
        app.act([]);
      }),
      toggle(
        'Benachrichtigungen',
        g.settings.notify,
        async (v) => {
          if (v && typeof Notification !== 'undefined' && Notification.permission !== 'granted') {
            const p = await Notification.requestPermission();
            if (p !== 'granted') {
              toast('Benachrichtigungen wurden im Browser nicht erlaubt.');
              this.render();
              return;
            }
          }
          app.g.settings.notify = v;
          app.act([]);
        },
        'Meldet sich, wenn dein Haustier ruft – solange die Seite in einem Tab offen ist.',
      ),
      toggle(
        'Für Freunde und Bestenliste sichtbar',
        g.settings.listed,
        (v) => {
          app.g.settings.listed = v;
          app.act([]);
          void app.publish(true);
        },
        'Nur mit Konto. Sichtbar sind Name, Form, Alter und Fortschritt deines Haustiers sowie dein Benutzername.',
      ),
    );

    // daycare
    if (hatched(g.pet)) {
      out.push(
        h('h3', { text: 'Tagesstätte' }),
        h('p', { class: 'small muted', text: 'Keine Zeit, z. B. im Urlaub? In der Tagesstätte steht die Zeit für dein Haustier still: es wird nicht hungrig, aber auch nicht älter.' }),
        button(g.daycare ? 'Abholen' : 'In die Tagesstätte bringen', () => {
          app.act(A.setDaycare(app.g, !app.g.daycare));
          this.render();
        }),
      );
    }

    // backup
    const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'import-file' });
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      try {
        const game = normalize(JSON.parse(await f.text()), Date.now());
        if (!game) throw new Error('invalid');
        if (!(await confirmDialog('Spielstand laden?', `${game.pet.name} (Generation ${game.pet.generation}) ersetzt dein aktuelles Haustier.`, 'Laden', true))) return;
        app.sync.replace(game);
        toast('Spielstand geladen.');
      } catch {
        toast('Diese Datei ist kein gültiger Spielstand.');
      }
    });
    out.push(
      h('h3', { text: 'Sicherung' }),
      h(
        'div',
        { class: 'toolbar wrap' },
        button('Spielstand herunterladen', () => {
          const blob = new Blob([JSON.stringify(app.g)], { type: 'application/json' });
          const a = h('a', { href: URL.createObjectURL(blob), download: `pixelpet-${app.g.pet.name}.json` });
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 1000);
        }),
        h('label', { for: 'import-file', class: 'btn', text: 'Spielstand laden', tabindex: 0 }),
        file,
        button(
          'Ganz neu anfangen',
          async () => {
            if (!(await confirmDialog('Ganz neu anfangen?', 'Haustier, Münzen, Lexikon und Erfolge werden gelöscht. Das lässt sich nicht rückgängig machen.', 'Alles löschen', true))) return;
            app.sync.replace(newGame(Date.now()));
          },
          { class: 'btn danger' },
        ),
      ),
    );
    out.push(this.accountBox());
    return out;
  }
}

/** Shop preview for hats and backgrounds. */
function previewIcon(id: string): HTMLCanvasElement {
  if (HATS[id]) return spriteCanvas(HATS[id], 4);
  const c = h('canvas', { class: 'pix bg-preview' });
  const lcd = new Lcd(c, 2);
  lcd.clear();
  drawBackground(lcd, id, 0);
  lcd.flush(false);
  return c;
}

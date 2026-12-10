/** Everything next to / below the device: shop, wardrobe, lexicon, achievements, diary, friends, leaderboard, options. */
import type { App } from '../app.ts';
import { H, Lcd, spriteCanvas, W } from '../art/lcd.ts';
import { drawBackground, drawPet, petPortrait, type Look } from '../art/scene.ts';
import { PETS, silhouette } from '../art/sprites.ts';
import * as A from '../game/actions.ts';
import { ACHIEVEMENTS, FORM_IDS, FORMS, GIFT_ITEMS, ITEM, ITEMS, STAGE_NAME, type ItemKind } from '../game/rules.ts';
import { ageText, CAUSE_TEXT, friendship, historyText } from '../game/info.ts';
import { hatched, newGame, normalize } from '../game/sim.ts';
import type { FormId, Game, GameEvent } from '../game/types.ts';
import { accountUrl, errorMessage, loginUrl, readSession, statusHint } from '../online/account.ts';
import { STICKERS, type Board, type Profile, type Proposal } from '../online/social.ts';
import { itemIcon, miniLcd } from './device.ts';
import { confirmDialog } from './dialogs.ts';
import { button, formatTime, h, modal, toast } from './dom.ts';
import { icon, type IconName } from './icons.ts';
import { getShell, onShell, setShell, SHELLS } from './shell.ts';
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

const petAge = (min: number) => ageText({ ageMin: min });
const KIND_NAME: Record<ItemKind, string> = { food: 'Essen', toy: 'Spielzeug', hat: 'Accessoires', bg: 'Hintergründe' };
const KIND_LEAD: Record<ItemKind, string> = {
  food: 'Landet im Vorrat – füttern über das Gabel-Symbol.',
  toy: 'Einmal kaufen, immer wieder spielen (Ball-Symbol).',
  hat: 'Zum Anziehen im Schrank.',
  bg: 'Verschönert den Bildschirm.',
};

/** Countable achievements: progress for the bar. */
const PROGRESS: Record<string, (g: Game) => [number, number]> = {
  gen3: (g) => [g.pet.generation, 3],
  lexikon6: (g) => [g.lexicon.length, 6],
  lexikon13: (g) => [g.lexicon.length, FORM_IDS.length],
  putz100: (g) => [g.stats.cleaned, 100],
  spiel50: (g) => [g.stats.gamesWon, 50],
  reich: (g) => [g.coins, 500],
  treue7: (g) => [g.bonusStreak, 7],
};

export class Panel {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private tab: Tab = 'laden';
  private board: Board = 'age_min';
  private stops: (() => void)[] = [];
  /** Bumped on every render: late network answers for an older render are ignored. */
  private req = 0;

  constructor(private readonly app: App) {
    const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Bereiche' });
    for (const [id, label] of TABS) {
      const b = h(
        'button',
        { type: 'button', role: 'tab', class: 'tab', id: `tab-${id}`, 'aria-controls': 'panel-body' },
        icon(id as IconName),
        h('span', { class: 'tab-label', text: label }),
      );
      b.addEventListener('click', () => this.show(id));
      this.tabs.set(id, b);
      list.append(b);
    }
    list.addEventListener('keydown', (e) => {
      const ids = TABS.map(([id]) => id);
      const i = ids.indexOf(this.tab);
      const cols = getComputedStyle(list).gridTemplateColumns.split(' ').length || ids.length;
      const to: Record<string, number> = {
        ArrowRight: (i + 1) % ids.length,
        ArrowLeft: (i - 1 + ids.length) % ids.length,
        ArrowDown: Math.min(ids.length - 1, i + cols),
        ArrowUp: Math.max(0, i - cols),
        Home: 0,
        End: ids.length - 1,
      };
      if (!(e.key in to)) return;
      e.preventDefault();
      e.stopPropagation();
      this.show(ids[to[e.key]]);
      this.tabs.get(this.tab)!.focus();
    });
    this.body = h('div', { class: 'panel-body', id: 'panel-body', role: 'tabpanel', tabindex: 0 });
    this.el = h('section', { class: 'panel', 'aria-label': 'Mehr' }, list, this.body);
    app.onChange((full) => {
      this.badge();
      if (full && !STICKY.includes(this.tab)) this.render();
    });
    onShell(() => {
      if (this.tab === 'optionen') this.render();
    });
    this.show('laden');
  }

  /** A dot on "Freunde" while marriage proposals wait. */
  private badge(): void {
    const n = this.app.proposals.length;
    const b = this.tabs.get('freunde')!;
    let dot = b.querySelector<HTMLElement>('.tab-badge');
    if (!n) {
      dot?.remove();
      b.removeAttribute('aria-description');
      return;
    }
    if (!dot) {
      dot = h('span', { class: 'tab-badge', 'aria-hidden': 'true' });
      b.append(dot);
    }
    dot.textContent = String(n);
    b.setAttribute('aria-description', `${n} ${n === 1 ? 'Heiratsantrag' : 'Heiratsanträge'}`);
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
    // keep keyboard focus on the "same" control across re-renders
    const active = document.activeElement;
    const focusKey = active instanceof HTMLElement && this.body.contains(active) ? active.dataset.focus : undefined;
    this.stops.forEach((s) => s());
    this.stops = [];
    this.req++;
    const nodes = this[this.tab]();
    this.body.replaceChildren(...nodes);
    this.body.dataset.tab = this.tab;
    if (focusKey) this.body.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focusKey)}"]`)?.focus();
  }

  private head(title: string, lead: string, extra?: Node | null): HTMLElement {
    return h('header', { class: 'pane-head' }, h('div', {}, h('h2', { text: title }), h('p', { class: 'muted', text: lead })), extra ?? null);
  }

  // ---------- local ----------

  private laden(): Node[] {
    const g = this.app.g;
    const out: Node[] = [this.head('Laden', 'Münzen gibt es für Minispiele, den Tagesbonus, Erfolge und Besuche.', coinBadge(g.coins, 'Dein Guthaben'))];
    for (const kind of ['food', 'toy', 'hat', 'bg'] as ItemKind[]) {
      const grid = h('div', { class: 'grid shop' });
      for (const item of ITEMS.filter((i) => i.kind === kind)) {
        const owned = kind !== 'food' && g.owned.includes(item.id);
        const count = kind === 'food' ? (g.inventory[item.id] ?? 0) : 0;
        const missing = item.price - g.coins;
        const art = h('div', { class: `item-art ${kind}` }, this.itemPreview(item.id, kind));
        if (count) art.append(h('span', { class: 'badge count', text: `×${count}`, title: `Im Vorrat: ${count}` }));
        if (owned) art.append(h('span', { class: 'badge owned', title: 'Gekauft' }, icon('check')));
        grid.append(
          h(
            'article',
            { class: `card item${owned ? ' is-owned' : ''}` },
            art,
            h('div', { class: 'item-body' }, h('h4', { text: item.name }), h('p', { class: 'small muted', text: item.desc })),
            h(
              'div',
              { class: 'item-foot' },
              owned
                ? kind === 'toy'
                  ? h('span', { class: 'small ok strong', text: 'Gekauft – im Spiel-Menü' })
                  : button('Anziehen', () => this.show('schrank'), { class: 'btn small ghost wide', 'aria-label': `${item.name} im Schrank anziehen`, 'data-focus': `use-${item.id}` })
                : price(item.price),
              owned
                ? null
                : button('Kaufen', () => this.app.act(A.buy(g, item.id)), {
                    class: 'btn small primary',
                    disabled: missing > 0,
                    'aria-label': `${item.name} kaufen für ${item.price} Münzen`,
                    title: missing > 0 ? `Dir fehlen noch ${missing} Münzen` : undefined,
                    'data-focus': `buy-${item.id}`,
                  }),
            ),
          ),
        );
      }
      out.push(h('section', { class: 'group' }, h('div', { class: 'group-head' }, h('h3', { text: KIND_NAME[kind] }), h('p', { class: 'small muted', text: KIND_LEAD[kind] })), grid));
    }
    return out;
  }

  private itemPreview(id: string, kind: ItemKind): Node {
    if (kind === 'hat' || kind === 'bg') {
      const g = this.app.g;
      return kind === 'hat' ? portrait({ form: previewForm(g), hat: id, bg: null, senior: false }, SHOP_PORTRAIT_SCALE) : lookCanvas({ form: previewForm(g), hat: null, bg: id, senior: false }, 2);
    }
    return itemIcon(id, ITEM_SCALE) ?? h('span');
  }

  private schrank(): Node[] {
    const g = this.app.g;
    const out: Node[] = [];
    const p = g.pet;
    const mini = miniLcd({ form: p.form, hat: g.hat, bg: g.bg, senior: p.stage === 'senior' }, 4);
    this.stops.push(mini.stop);
    const wearing = [g.hat ? ITEM[g.hat]?.name : null, g.bg ? ITEM[g.bg]?.name : null].filter(Boolean).join(' · ') || 'Nichts Besonderes';
    out.push(
      this.head('Schrank', 'Vorrat, Accessoires und Hintergründe – such aus, was dein Haustier trägt.'),
      h('div', { class: 'fitting' }, mini.el, h('div', {}, h('p', { class: 'eyebrow', text: 'Anprobe' }), h('p', { class: 'strong', text: p.name }), h('p', { class: 'small muted', text: wearing }))),
    );

    const food = Object.entries(g.inventory).filter(([, n]) => n > 0);
    out.push(
      h(
        'section',
        { class: 'group' },
        h('div', { class: 'group-head' }, h('h3', { text: 'Vorrat' }), h('p', { class: 'small muted', text: 'Füttern über das Gabel-Symbol am Gerät.' })),
        food.length
          ? h(
              'ul',
              { class: 'stock' },
              ...food.map(([id, n]) => h('li', {}, h('span', { class: 'stock-art' }, itemIcon(id, 3)), h('span', { text: ITEM[id]?.name ?? id }), h('span', { class: 'stock-n', text: `×${n}` }))),
            )
          : empty('Leer. Essen gibt es im Laden – oder als Geschenk von Freunden.', 'laden'),
      ),
    );
    for (const kind of ['hat', 'bg'] as const) {
      const owned = g.owned.filter((o) => ITEM[o]?.kind === kind);
      const sec = h('section', { class: 'group' }, h('div', { class: 'group-head' }, h('h3', { text: KIND_NAME[kind] })));
      if (!owned.length) {
        sec.append(empty('Noch nichts gekauft.', 'laden', () => this.show('laden'), 'Zum Laden'));
        out.push(sec);
        continue;
      }
      const grid = h('div', { class: 'grid wardrobe', role: 'group', 'aria-label': KIND_NAME[kind] });
      for (const id of [null, ...owned]) {
        const on = g[kind] === id;
        const look: Look = { form: previewForm(g), hat: kind === 'hat' ? id : g.hat, bg: kind === 'bg' ? id : g.bg, senior: false };
        const b = h(
          'button',
          { type: 'button', class: 'tile', 'aria-pressed': String(on), 'data-focus': `${kind}-${id ?? 'none'}` },
          h('span', { class: `tile-art ${kind}` }, kind === 'hat' ? portrait({ ...look, bg: null }, 4) : lookCanvas(look, 2)),
          h('span', { class: 'tile-name', text: id ? ITEM[id].name : 'Keins' }),
          on ? h('span', { class: 'tile-check' }, icon('check')) : null,
        );
        b.addEventListener('click', () => this.equip(kind, id));
        grid.append(b);
      }
      sec.append(grid);
      out.push(sec);
    }
    const toys = g.owned.filter((o) => ITEM[o]?.kind === 'toy');
    out.push(
      h(
        'section',
        { class: 'group' },
        h('div', { class: 'group-head' }, h('h3', { text: 'Spielzeug' }), h('p', { class: 'small muted', text: 'Zu finden im Spiel-Menü (Ball-Symbol).' })),
        toys.length
          ? h(
              'ul',
              { class: 'stock' },
              ...toys.map((t) => h('li', {}, h('span', { class: 'stock-art' }, itemIcon(t, 3)), h('span', { text: ITEM[t].name }))),
            )
          : empty('Noch kein Spielzeug.', 'laden', () => this.show('laden'), 'Zum Laden'),
      ),
    );
    return out;
  }

  private equip(kind: 'hat' | 'bg', id: string | null): void {
    A.equip(this.app.g, kind, id);
    this.app.act([]);
  }

  private lexikon(): Node[] {
    const g = this.app.g;
    const grid = h('ol', { class: 'grid album' });
    FORM_IDS.forEach((f, i) => {
      const known = g.lexicon.includes(f);
      const pic = known ? portrait({ form: f, hat: null, bg: null, senior: false }) : spriteCanvas(silhouette(PETS[f]), PORTRAIT_SCALE, { color: '#23301f' });
      if (!known) pic.classList.add('silhouette');
      grid.append(
        h(
          'li',
          { class: known ? 'slot' : 'slot unknown', 'aria-label': known ? `${FORMS[f].name}, ${STAGE_NAME[FORMS[f].stage]}` : `Unentdeckt, ${STAGE_NAME[FORMS[f].stage]}` },
          h('span', { class: 'slot-no', text: `Nr. ${String(i + 1).padStart(2, '0')}` }),
          h('div', { class: 'slot-art' }, pic, known ? null : h('span', { class: 'slot-q', text: '?' })),
          h('strong', { text: known ? FORMS[f].name : '???' }),
          h('span', { class: `stage-chip st-${FORMS[f].stage}`, text: STAGE_NAME[FORMS[f].stage] }),
          known ? h('p', { class: 'small muted', text: FORMS[f].hint }) : h('p', { class: 'small muted', text: 'Noch nicht entdeckt.' }),
        ),
      );
    });
    return [
      this.head('Lexikon', 'Welche Form dein Haustier annimmt, hängt von deiner Pflege ab.', meter(g.lexicon.length, FORM_IDS.length, 'entdeckt')),
      grid,
    ];
  }

  private erfolge(): Node[] {
    const g = this.app.g;
    const list = h('ul', { class: 'achievements' });
    for (const a of ACHIEVEMENTS) {
      const done = g.achievements.includes(a.id);
      const prog = PROGRESS[a.id]?.(g);
      const row = h(
        'li',
        { class: done ? 'ach done' : 'ach' },
        h('span', { class: 'ach-medal' }, icon(done ? 'erfolge' : 'lock')),
        h('div', { class: 'ach-body' }, h('strong', { text: a.name }), h('p', { class: 'small muted', text: a.desc })),
        h('span', { class: 'ach-reward', title: `Belohnung: ${a.reward} Münzen` }, icon('coin'), `+${a.reward}`),
      );
      if (prog && !done) {
        const [n, max] = prog;
        const v = Math.min(n, max);
        row.querySelector('.ach-body')!.append(
          h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': v, 'aria-label': `${a.name}: ${v} von ${max}` }, h('span', { style: `width:${(v / max) * 100}%` })),
          h('span', { class: 'small muted progress-n', text: `${v} / ${max}` }),
        );
      }
      list.append(row);
    }
    const s = g.stats;
    const stat = (n: number | string, label: string, ico: IconName) => h('div', { class: 'stat' }, icon(ico), h('strong', { text: String(n) }), h('span', { class: 'small muted', text: label }));
    return [
      this.head('Erfolge', 'Für jeden Erfolg gibt es Münzen.', meter(g.achievements.length, ACHIEVEMENTS.length, 'geschafft')),
      list,
      h(
        'section',
        { class: 'group' },
        h('div', { class: 'group-head' }, h('h3', { text: 'Statistik' })),
        h(
          'div',
          { class: 'stats' },
          stat(s.meals + s.snacks, 'Mahlzeiten & Snacks', 'feed'),
          stat(s.cleaned, 'Mal geputzt', 'clean'),
          stat(s.healed, 'Mal geheilt', 'medicine'),
          stat(`${s.gamesWon}/${s.gamesPlayed}`, 'Spiele gewonnen', 'play'),
          stat(s.coinsEarned, 'Münzen verdient', 'coin'),
          stat(s.visits, 'Besuche', 'freunde'),
          stat(`${s.giftsSent}/${s.giftsReceived}`, 'Geschenke verschenkt / bekommen', 'gift'),
          stat(`${g.bonusStreak} ${g.bonusStreak === 1 ? 'Tag' : 'Tage'}`, 'Tagesbonus-Serie', 'sun'),
        ),
      ),
    ];
  }

  private tagebuch(): Node[] {
    const g = this.app.g;
    const out: Node[] = [this.head('Tagebuch', 'Was zuletzt passiert ist – und wer vor deinem Haustier da war.')];
    const parents = g.pet.parents;
    if (parents) out.push(h('p', { class: 'note' }, icon('heart'), h('span', { text: `${g.pet.name} ist das Kind von ${parents[0]} und ${parents[1]}.` })));
    if (g.log.length) {
      const line = h('ol', { class: 'timeline' });
      let day = '';
      for (const l of g.log) {
        const d = dayLabel(l.t);
        if (d !== day) {
          day = d;
          line.append(h('li', { class: 'tl-day' }, h('span', { text: d })));
        }
        line.append(
          h(
            'li',
            { class: 'tl-item' },
            h('time', { datetime: new Date(l.t).toISOString(), text: new Date(l.t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) }),
            h('span', { class: 'tl-dot', 'aria-hidden': 'true' }),
            h('p', { text: l.text }),
          ),
        );
      }
      out.push(h('section', { class: 'group' }, h('div', { class: 'group-head' }, h('h3', { text: 'Neuigkeiten' })), line));
    } else out.push(h('section', { class: 'group' }, h('div', { class: 'group-head' }, h('h3', { text: 'Neuigkeiten' })), empty('Noch nichts passiert.', 'tagebuch')));

    out.push(
      h(
        'section',
        { class: 'group' },
        h('div', { class: 'group-head' }, h('h3', { text: 'Ahnengalerie' }), h('p', { class: 'small muted', text: 'Deine früheren Haustiere.' })),
        g.history.length
          ? h(
              'ul',
              { class: 'grid ancestors' },
              ...g.history.map((e) =>
                h(
                  'li',
                  { class: 'card ancestor', title: historyText(e) },
                  h('div', { class: 'item-art' }, portrait({ form: e.form, hat: null, bg: null, senior: false })),
                  h(
                    'div',
                    {},
                    h('span', { class: 'eyebrow', text: `Generation ${e.generation}` }),
                    h('strong', { text: e.name }),
                    h('p', { class: 'small muted', text: `${FORMS[e.form]?.name ?? '?'} · ${ageText(e)}` }),
                    h('p', { class: 'small', text: e.cause === 'hochzeit' && e.partner ? `Hat ${e.partner.petName} (von ${e.partner.username}) geheiratet` : cap(CAUSE_TEXT[e.cause]) }),
                  ),
                ),
              ),
            )
          : empty('Hier erscheinen deine früheren Haustiere.', 'star'),
      ),
    );
    return out;
  }

  // ---------- online ----------

  private accountBox(): Node {
    const s = this.app.online;
    const ico: IconName = s.status === 'active' ? 'check' : s.status === 'unconfigured' ? 'info' : 'user';
    const box = h(
      'div',
      { class: `account-box ${s.status}` },
      h('span', { class: 'account-ico' }, icon(ico)),
      h('div', { class: 'account-text' }, h('p', { text: statusHint(s) })),
    );
    const actions = h('div', { class: 'account-actions' });
    if (s.status === 'guest' || s.status === 'signedOut') actions.append(h('a', { class: 'btn primary', href: loginUrl(), text: 'Anmelden oder registrieren' }));
    if (s.status === 'pending' || s.status === 'active') actions.append(h('a', { class: 'btn', href: accountUrl(), text: 'Konto verwalten' }));
    if (actions.childElementCount) box.append(actions);
    const text = box.querySelector('.account-text')!;
    if (this.app.profileError) text.append(h('p', { class: 'error small', text: `Profil: ${this.app.profileError}` }));
    if (this.app.sync.cloudError && s.status === 'active') text.append(h('p', { class: 'error small', text: 'Speichern im Konto gerade nicht möglich – wird automatisch erneut versucht.' }));
    return box;
  }

  private freunde(): Node[] {
    const app = this.app;
    const out: Node[] = [this.head('Freunde', 'Besuche andere Haustiere: einmal am Tag gibt es Münzen und gute Laune – für beide.'), this.accountBox()];
    if (app.online.status !== 'active' || !app.social) return out;
    const me = app.online.userId!;
    if (!app.g.settings.listed) {
      out.push(h('p', { class: 'note', text: 'Dein Haustier ist verborgen (Optionen). Freunde können es nicht finden und nicht besuchen.' }));
    }

    const input = h('input', { type: 'text', id: 'friend-name', placeholder: 'Benutzername', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: 20 });
    const err = h('p', { class: 'error small', role: 'alert' });
    const add = async () => {
      const name = input.value.trim().toLowerCase();
      if (!name) return;
      try {
        await app.social!.addFriend(name);
        input.value = '';
        const ev: GameEvent[] = [];
        A.unlockFriend(app.g, ev);
        app.act(ev);
        toast(`${name} ist jetzt in deiner Freundesliste.`, 'freunde');
        this.render();
      } catch (e) {
        err.textContent = await errorMessage(e, 'Hinzufügen fehlgeschlagen.');
      }
    };
    input.addEventListener('keydown', (e) => e.key === 'Enter' && void add());
    const mine = app.online.username ?? '';
    const copy = button(
      'Kopieren',
      () => {
        void navigator.clipboard?.writeText(mine).then(
          () => toast('Benutzername kopiert.'),
          () => toast('Kopieren nicht möglich.'),
        );
      },
      { class: 'btn small ghost', 'aria-label': `Deinen Benutzernamen ${mine} kopieren` },
    );
    out.push(
      h(
        'section',
        { class: 'card form-card' },
        h('label', { for: 'friend-name', class: 'strong', text: 'Freund hinzufügen' }),
        h('div', { class: 'field-row' }, input, button('Hinzufügen', () => void add(), { class: 'btn primary' })),
        err,
        h('p', { class: 'small muted my-name' }, 'Dein Benutzername zum Weitergeben: ', h('strong', { text: mine }), copy),
      ),
    );

    const props = h('section', { class: 'group proposals', hidden: true });
    out.push(props);
    const showProposals = (list: Proposal[]) => {
      props.hidden = !list.length;
      props.replaceChildren(
        h('div', { class: 'group-head' }, h('h3', { text: 'Heiratsanträge' }), h('p', { class: 'small muted', text: `Für ${app.g.pet.name}` })),
        h('div', { class: 'grid proposal-list' }, ...list.map((pr) => this.proposalCard(pr))),
      );
    };
    showProposals(app.proposals);
    void app.marriageProposals().then((l) => props.isConnected && showProposals(l), () => {});

    const list = h('div', { class: 'grid friends' }, h('p', { class: 'muted loading', text: 'Lade Freunde …' }));
    out.push(h('section', { class: 'group' }, h('div', { class: 'group-head' }, h('h3', { text: 'Deine Freunde' })), list));
    const token = ++this.req;
    void app.social.friends(me).then(
      (friends) => {
        if (token !== this.req || !list.isConnected) return;
        if (!friends.length) {
          list.replaceChildren(empty('Noch keine Freunde. Füge jemanden über den Benutzernamen hinzu.', 'freunde'));
          return;
        }
        list.replaceChildren(...friends.map((f) => this.friendCard(f, true)));
      },
      async (e) => {
        const text = await errorMessage(e, 'Freunde konnten nicht geladen werden.');
        if (token === this.req) list.replaceChildren(h('p', { class: 'error', text }));
      },
    );
    return out;
  }

  private friendCard(f: Profile, isFriend: boolean): HTMLElement {
    const mini = miniLcd({ form: f.form, hat: f.hat, bg: f.bg, senior: f.stage === 'senior' }, 3);
    this.stops.push(mini.stop);
    const chips = petChips(f);
    chips.prepend(friendChip(this.app.g, f.username));
    return h(
      'article',
      { class: 'card friend' },
      mini.el,
      h('div', { class: 'friend-body' }, h('h4', { text: f.pet_name }), h('p', { class: 'small muted', text: `von ${f.username} · ${FORMS[f.form]?.name ?? '?'} · ${petAge(f.age_min)}` }), chips),
      button('Besuchen', () => void this.visit(f, isFriend), { class: 'btn primary small', 'aria-label': `${f.pet_name} von ${f.username} besuchen` }),
    );
  }

  private proposalCard(pr: Proposal): HTMLElement {
    const app = this.app;
    const err = h('p', { class: 'error small', role: 'alert' });
    const accept = async () => {
      const ok = await confirmDialog(
        `${pr.pet_name} heiraten?`,
        `${app.g.pet.name} und ${pr.pet_name} (von ${pr.username}): Beide Haustiere ziehen zusammen aus, und ihr bekommt beide ein Ei der nächsten Generation.`,
        'Annehmen',
      );
      if (!ok) return;
      try {
        await app.acceptMarriage(pr.id);
        toast(`${app.g.pet.name} hat geheiratet!`, 'ring');
        this.render();
      } catch (e) {
        err.textContent = await errorMessage(e, 'Annehmen fehlgeschlagen.');
      }
    };
    const decline = async () => {
      try {
        await app.declineMarriage(pr.id);
        this.render();
      } catch (e) {
        err.textContent = await errorMessage(e, 'Ablehnen fehlgeschlagen.');
      }
    };
    return h(
      'article',
      { class: 'card proposal' },
      h('span', { class: 'board-art' }, petPortrait({ form: (PETS[pr.form] ? pr.form : 'egg') as FormId, hat: null, bg: null, senior: false }, 2)),
      h(
        'div',
        { class: 'proposal-body' },
        h('strong', { text: pr.pet_name }),
        h('p', { class: 'small muted', text: `von ${pr.username} · ${formatTime(pr.created_at)}` }),
        err,
      ),
      h('div', { class: 'proposal-actions' }, button('Ablehnen', () => void decline(), { class: 'btn small ghost' }), button('Annehmen', () => void accept(), { class: 'btn small primary' })),
    );
  }

  private async propose(f: Profile, msg: HTMLElement): Promise<void> {
    const app = this.app;
    const ok = await confirmDialog(
      'Heiratsantrag machen?',
      `${app.g.pet.name} fragt ${f.pet_name} (von ${f.username}). Nimmt ${f.username} an, ziehen beide Haustiere zusammen aus, und ihr bekommt beide ein Ei der nächsten Generation.`,
      'Antrag machen',
    );
    if (!ok) return;
    try {
      await app.proposeMarriage(f);
      msg.textContent = `Antrag verschickt! ${f.username} kann ihn im Bereich „Freunde“ annehmen.`;
      msg.className = 'small visit-msg ok';
    } catch (e) {
      msg.textContent = await errorMessage(e, 'Antrag fehlgeschlagen.');
      msg.className = 'small visit-msg error';
    }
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
    if (first) app.act(A.visitReward(app.g, Date.now(), f.username));
    const mini = miniLcd({ form: f.form, hat: f.hat, bg: f.bg, senior: f.stage === 'senior' }, 5);
    const hearts = (n: number, label: string) =>
      h(
        'div',
        { class: 'hearts', role: 'img', 'aria-label': `${label}: ${n} von 4` },
        h('span', { class: 'small muted', text: label }),
        h('span', { class: 'hearts-row' }, ...[0, 1, 2, 3].map((i) => h('span', { class: i < n ? 'heart on' : 'heart' }, icon('heart')))),
      );
    await modal<void>(
      (close) => {
        const giftItems = GIFT_ITEMS.filter((i) => (app.g.inventory[i] ?? 0) > 0);
        const sel = h('select', { id: 'gift-item' }, ...giftItems.map((i) => h('option', { value: i, text: `${ITEM[i].name} (${app.g.inventory[i]})` })));
        const sticker = h('select', { id: 'gift-msg' }, ...STICKERS.map((s, i) => h('option', { value: String(i), text: s })));
        const msg = h('p', { role: 'status', class: 'small visit-msg' });
        let sending = false;
        const send = async () => {
          const item = sel.value;
          if (sending || !item || !(app.g.inventory[item] > 0)) return;
          sending = true;
          sendBtn.disabled = true;
          try {
            await app.social!.sendGift(f.user_id, item, Number(sticker.value));
            app.act(A.giftSent(app.g, item, f.username));
            msg.textContent = `${ITEM[item].name} ist unterwegs zu ${f.pet_name}!`;
            msg.className = 'small visit-msg ok';
            sel.querySelector(`option[value="${item}"]`)!.textContent = `${ITEM[item].name} (${app.g.inventory[item] ?? 0})`;
          } catch (e) {
            msg.textContent = await errorMessage(e, 'Senden fehlgeschlagen.');
            msg.className = 'small visit-msg error';
          } finally {
            sending = false;
            sendBtn.disabled = false;
          }
        };
        const sendBtn = button('Schicken', () => void send(), { class: 'btn primary' });
        const remove = async () => {
          if (!(await confirmDialog('Freund entfernen?', `${f.username} aus deiner Freundesliste entfernen?`, 'Entfernen', true))) return;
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
            msg.className = 'small visit-msg ok';
          } catch (e) {
            msg.textContent = await errorMessage(e, 'Hinzufügen fehlgeschlagen.');
          }
        };
        const own = f.user_id === app.online.userId;
        const alive = f.stage !== 'gone' && f.stage !== 'egg';
        const marryWhy = own ? null : app.marriageCheck(f);
        const marry = own
          ? null
          : h(
              'div',
              { class: 'marry' },
              button(h('span', { class: 'btn-in' }, icon('ring'), 'Heiratsantrag'), () => void this.propose(f, msg), {
                class: 'btn',
                disabled: !!marryWhy,
                'aria-describedby': marryWhy ? 'marry-why' : undefined,
              }),
              marryWhy ? h('p', { class: 'small muted', id: 'marry-why', text: marryWhy }) : null,
            );
        return [
          h('h2', { text: `Zu Besuch bei ${f.pet_name}` }),
          h('p', { class: 'muted visit-sub', text: `von ${f.username} · ${FORMS[f.form]?.name ?? '?'} · ${STAGE_NAME[f.stage]} · Generation ${f.generation}` }),
          h(
            'div',
            { class: 'visit-top' },
            mini.el,
            h(
              'div',
              { class: 'visit-facts' },
              own ? null : friendLine(app.g, f.username),
              alive ? hearts(f.mood, 'Laune') : null,
              alive ? hearts(f.hunger, 'Hunger') : null,
              petChips(f),
              h(
                'dl',
                { class: 'facts' },
                h('div', {}, h('dt', { text: 'Alter' }), h('dd', { text: petAge(f.age_min) })),
                h('div', {}, h('dt', { text: 'Lexikon' }), h('dd', { text: `${f.lexicon}/${FORM_IDS.length}` })),
                h('div', {}, h('dt', { text: 'Erfolge' }), h('dd', { text: String(f.achievements) })),
                h('div', {}, h('dt', { text: 'Zuletzt' }), h('dd', { text: formatTime(f.updated_at) })),
              ),
            ),
          ),
          first ? h('p', { class: 'note ok' }, icon('coin'), h('span', { text: `Schöner Besuch! ${app.g.pet.name} freut sich (+5 Münzen).` })) : null,
          !own && giftItems.length
            ? h(
                'div',
                { class: 'gift' },
                h('h3', {}, icon('gift'), h('span', { text: 'Geschenk schicken' })),
                h(
                  'div',
                  { class: 'gift-row' },
                  h('label', { for: 'gift-item', class: 'field' }, h('span', { class: 'small muted', text: 'Essen' }), sel),
                  h('label', { for: 'gift-msg', class: 'field' }, h('span', { class: 'small muted', text: 'Nachricht' }), sticker),
                  sendBtn,
                ),
              )
            : !own
              ? h('p', { class: 'small muted', text: 'Kauf im Laden Essen, um es zu verschenken (höchstens 5 Geschenke am Tag).' })
              : null,
          marry,
          msg,
          h(
            'div',
            { class: 'toolbar' },
            !own && isFriend ? button('Freund entfernen', () => void remove(), { class: 'btn danger ghost' }) : null,
            !own && !isFriend ? button('Als Freund hinzufügen', () => void addFriend()) : null,
            button('Schließen', () => close(), { class: 'btn primary' }),
          ),
        ];
      },
      { label: `Besuch bei ${f.pet_name}`, onCancel: undefined, icon: 'freunde', wide: true },
    );
    mini.stop();
  }

  private rangliste(): Node[] {
    const app = this.app;
    const out: Node[] = [this.head('Bestenliste', 'Die eifrigsten Haustier-Halter. Tippe auf einen Eintrag, um zu Besuch zu gehen.')];
    if (app.online.status === 'unconfigured') return [...out, this.accountBox()];
    const boards: [Board, string][] = [
      ['age_min', 'Ältestes'],
      ['generation', 'Generationen'],
      ['lexicon', 'Lexikon'],
      ['coins', 'Münzen'],
    ];
    const seg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Bestenliste' });
    boards.forEach(([b, label]) => {
      const on = this.board === b;
      const r = h('button', { type: 'button', role: 'radio', class: 'seg', 'aria-checked': String(on), tabindex: on ? 0 : -1, text: label, 'data-focus': `board-${b}` });
      r.addEventListener('click', () => {
        this.board = b;
        this.render();
      });
      seg.append(r);
    });
    radioKeys(seg, (i) => {
      this.board = boards[i][0];
      this.render();
    });
    out.push(seg);
    const table = h('div', { class: 'board-wrap' }, h('p', { class: 'muted loading', text: 'Lade …' }));
    out.push(table);
    if (app.online.status !== 'active') out.push(h('p', { class: 'small muted', text: 'Mit einem bestätigten Konto erscheint auch dein Haustier hier.' }));
    void (async () => {
      if (!app.social || !(app.online.status === 'active' || (await readSession()))) {
        table.replaceChildren(h('p', { class: 'error', text: 'Bestenliste gerade nicht erreichbar.' }));
        return;
      }
      try {
        const rows = await app.social.leaderboard(this.board);
        if (!rows.length) {
          table.replaceChildren(empty('Noch niemand hier – sei die oder der Erste!', 'rangliste'));
          return;
        }
        const value = (r: Profile) =>
          this.board === 'age_min'
            ? petAge(r.age_min)
            : this.board === 'generation'
              ? `Gen. ${r.generation}`
              : this.board === 'lexicon'
                ? `${r.lexicon}/${FORM_IDS.length}`
                : r.coins.toLocaleString('de-DE');
        const ol = h('ol', { class: 'board' });
        rows.forEach((r, i) => {
          const me = r.user_id === app.online.userId;
          const li = h(
            'li',
            { class: `${i < 3 ? `top top${i + 1}` : ''}${me ? ' me' : ''}` },
            h('span', { class: 'rank', 'aria-label': `Platz ${i + 1}`, text: String(i + 1) }),
            h('span', { class: 'board-art' }, petPortrait({ form: (PETS[r.form] ? r.form : 'egg') as FormId, hat: r.hat, bg: null, senior: false }, 2)),
            h('span', { class: 'who' }, h('strong', { text: r.pet_name }), h('span', { class: 'small muted', text: r.username }), me ? h('span', { class: 'me-chip', text: 'Du' }) : null),
            h('span', { class: 'val', text: value(r) }),
          );
          if (app.online.status === 'active' && !me) {
            li.tabIndex = 0;
            li.setAttribute('role', 'button');
            li.setAttribute('aria-label', `Platz ${i + 1}: ${r.pet_name} von ${r.username}, ${value(r)} – besuchen`);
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
    const out: Node[] = [this.head('Optionen', 'Name, Aussehen des Geräts, Ton und deine Daten.')];
    const group = (title: string, ico: IconName, ...children: (Node | null)[]) =>
      h('section', { class: 'card opt-group' }, h('h3', {}, icon(ico), h('span', { text: title })), ...children.filter((c): c is Node => !!c));

    // name
    const name = h('input', { type: 'text', id: 'opt-name', value: g.pet.name, maxlength: 16, autocomplete: 'off' });
    const nameMsg = h('p', { class: 'small', role: 'status' });
    const rename = () => {
      const err = A.rename(app.g, name.value);
      nameMsg.textContent = err ?? 'Gespeichert.';
      nameMsg.className = err ? 'small error' : 'small ok';
      if (!err) {
        app.act([]);
        void app.publish(true);
      }
    };
    name.addEventListener('keydown', (e) => e.key === 'Enter' && rename());
    out.push(
      group(
        'Haustier',
        'heart',
        h('label', { for: 'opt-name', class: 'small muted', text: 'Name' }),
        h('div', { class: 'field-row' }, name, button('Umbenennen', rename)),
        nameMsg,
      ),
    );

    // shell colour
    const current = getShell();
    const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Gehäusefarbe' });
    SHELLS.forEach((s) => {
      const on = s.id === current;
      const b = h(
        'button',
        { type: 'button', role: 'radio', class: 'swatch', 'aria-checked': String(on), tabindex: on ? 0 : -1, 'data-shell': s.id, 'data-focus': `shell-${s.id}`, title: s.name },
        h('span', { class: 'swatch-dot', style: `--swatch:${s.swatch}` }),
        h('span', { class: 'swatch-name', text: s.name }),
      );
      b.addEventListener('click', () => setShell(s.id));
      swatches.append(b);
    });
    radioKeys(swatches, (i) => setShell(SHELLS[i].id));
    out.push(group('Gehäuse', 'palette', h('p', { class: 'small muted', text: 'Die Farbe deines Geräts. Wird nur in diesem Browser gespeichert.' }), swatches));

    // toggles
    const toggle = (label: string, checked: boolean, on: (v: boolean) => void, help?: string) => {
      const id = `opt-${label.replace(/\W/g, '')}`;
      const box = h('input', { type: 'checkbox', role: 'switch', id, checked, class: 'switch', 'aria-describedby': help ? `${id}-help` : undefined });
      box.addEventListener('change', () => on(box.checked));
      return h(
        'div',
        { class: 'check' },
        h('div', { class: 'check-text' }, h('label', { for: id, text: label }), help ? h('p', { class: 'small muted', id: `${id}-help`, text: help }) : null),
        box,
      );
    };
    out.push(
      group(
        'Einstellungen',
        'optionen',
        toggle(
          'Ton und Vibration',
          g.settings.sound,
          (v) => {
            app.g.settings.sound = v;
            setSound(v);
            app.act([]);
          },
          'Piepsen wie ein echtes Gerät; auf dem Handy kurzes Vibrieren bei Tastendruck.',
        ),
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
      ),
    );

    // daycare
    if (hatched(g.pet)) {
      out.push(
        group(
          'Tagesstätte',
          'pause',
          h('p', { class: 'small muted', text: 'Keine Zeit, z. B. im Urlaub? In der Tagesstätte steht die Zeit für dein Haustier still: es wird nicht hungrig, aber auch nicht älter.' }),
          h(
            'div',
            { class: 'toolbar' },
            button(g.daycare ? 'Abholen' : 'In die Tagesstätte bringen', () => {
              app.act(A.setDaycare(app.g, !app.g.daycare));
              this.render();
            }, { class: g.daycare ? 'btn primary' : 'btn' }),
          ),
        ),
      );
    }

    // backup
    const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'import-file', tabindex: -1 });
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
      group(
        'Sicherung',
        'download',
        h('p', { class: 'small muted', text: 'Lade deinen Spielstand als Datei herunter, um ihn aufzuheben oder in einen anderen Browser mitzunehmen.' }),
        h(
          'div',
          { class: 'toolbar wrap' },
          button(
            h('span', { class: 'btn-in' }, icon('download'), 'Herunterladen'),
            () => {
              const blob = new Blob([JSON.stringify(app.g)], { type: 'application/json' });
              const a = h('a', { href: URL.createObjectURL(blob), download: `pixelpet-${app.g.pet.name}.json` });
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 1000);
            },
          ),
          button(h('span', { class: 'btn-in' }, icon('upload'), 'Laden …'), () => file.click()),
          file,
          button(
            h('span', { class: 'btn-in' }, icon('trash'), 'Ganz neu anfangen'),
            async () => {
              if (!(await confirmDialog('Ganz neu anfangen?', 'Haustier, Münzen, Lexikon und Erfolge werden gelöscht. Das lässt sich nicht rückgängig machen.', 'Alles löschen', true))) return;
              app.sync.replace(newGame(Date.now()));
            },
            { class: 'btn danger ghost' },
          ),
        ),
      ),
    );
    out.push(group('Konto', 'user', this.accountBox()));
    return out;
  }
}

// ---------- helpers ----------

/** Roving focus with arrow keys in a group of role=radio buttons. */
function radioKeys(group: HTMLElement, pick: (i: number) => void): void {
  group.addEventListener('keydown', (e) => {
    const items = [...group.querySelectorAll<HTMLElement>('[role="radio"]')];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    const to: Record<string, number> = {
      ArrowRight: (i + 1) % items.length,
      ArrowDown: (i + 1) % items.length,
      ArrowLeft: (i - 1 + items.length) % items.length,
      ArrowUp: (i - 1 + items.length) % items.length,
      Home: 0,
      End: items.length - 1,
    };
    if (!(e.key in to)) return;
    e.preventDefault();
    e.stopPropagation();
    pick(to[e.key]);
  });
}

function price(n: number): HTMLElement {
  return h('span', { class: 'price', 'aria-label': `${n} Münzen` }, icon('coin'), h('span', { text: String(n) }));
}

function coinBadge(n: number, label: string): HTMLElement {
  return h('div', { class: 'coin-badge', 'aria-label': `${label}: ${n} Münzen` }, icon('coin'), h('strong', { text: n.toLocaleString('de-DE') }), h('span', { class: 'small muted', text: 'Münzen' }));
}

function meter(n: number, max: number, word: string): HTMLElement {
  return h(
    'div',
    { class: 'meter' },
    h('strong', { text: `${n}` }, h('span', { class: 'muted', text: ` / ${max}` })),
    h('span', { class: 'small muted', text: word }),
    h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': n, 'aria-label': `${n} von ${max} ${word}` }, h('span', { style: `width:${(n / max) * 100}%` })),
  );
}

function empty(text: string, ico: IconName, action?: () => void, actionLabel?: string): HTMLElement {
  return h('div', { class: 'empty' }, h('span', { class: 'empty-ico' }, icon(ico)), h('p', { text }), action && actionLabel ? button(actionLabel, action, { class: 'btn small' }) : null);
}

function friendChip(g: Game, username: string): HTMLElement {
  const lv = friendship(g, username);
  return h('span', { class: `chip-s friend-lv l${lv.level}`, title: `Freundschaft: ${lv.points} Punkte` }, icon('heart'), lv.name);
}

function friendLine(g: Game, username: string): HTMLElement {
  const lv = friendship(g, username);
  const pct = lv.next ? Math.min(100, (lv.points / lv.next) * 100) : 100;
  return h(
    'div',
    { class: 'friend-line' },
    h('div', { class: 'friend-line-top' }, friendChip(g, username), h('span', { class: 'small muted', text: lv.next ? `${lv.points} / ${lv.next} Punkte` : `${lv.points} Punkte` })),
    h('div', { class: 'progress', role: 'progressbar', 'aria-label': 'Freundschaft', 'aria-valuemin': 0, 'aria-valuemax': lv.next ?? lv.points, 'aria-valuenow': lv.points }, h('span', { style: `width:${pct}%` })),
  );
}

function petChips(f: Profile): HTMLElement {
  const chips: [string, string][] = [];
  if (f.stage === 'gone') chips.push(['bei den Sternen', 'muted']);
  else if (f.daycare) chips.push(['in der Tagesstätte', 'muted']);
  else {
    if (f.asleep) chips.push(['schläft', 'sleep']);
    if (f.sick) chips.push(['ist krank', 'warn']);
    if (!f.asleep && !f.sick) chips.push(['munter', 'okay']);
  }
  return h('div', { class: 'chips' }, ...chips.map(([t, c]) => h('span', { class: `chip-s ${c}`, text: t })));
}

/** One fixed integer scale for all pet pictures on cards (crisp pixels), and for item icons. */
const PORTRAIT_SCALE = 3;
const SHOP_PORTRAIT_SCALE = 5;
const ITEM_SCALE = 5;

function portrait(look: Look, scale = PORTRAIT_SCALE): HTMLCanvasElement {
  const c = petPortrait(look, scale);
  c.setAttribute('aria-hidden', 'true');
  return c;
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** A form to show in previews: the own pet, or the baby while still an egg. */
function previewForm(g: Game): FormId {
  const f = g.pet.form;
  return g.pet.stage === 'egg' || g.pet.stage === 'gone' ? ('pip' in PETS ? 'pip' : f) : f;
}

/**
 * A still frame of the LCD with a pet (shop and wardrobe previews, ancestors, leaderboard).
 * `zoom` crops the lower middle half of the screen around the pet (2× larger figure in small tiles).
 */
function lookCanvas(look: Look, scale: number, zoom = false): HTMLCanvasElement {
  const c = h('canvas', { class: 'lcd still', 'aria-hidden': 'true' });
  const lcd = new Lcd(c, scale);
  lcd.clear();
  if (look.bg) drawBackground(lcd, look.bg, 0);
  const s = PETS[look.form] ?? PETS.egg;
  const sw = Math.max(...s.map((r) => r.length));
  const x = Math.round((W - sw) / 2);
  const y = Math.max(0, H - s.length - Math.max(1, Math.round(H / 14)));
  drawPet(lcd, look, x, y, 0, false);
  lcd.flushFlat();
  if (!zoom) return c;
  const cw = Math.round(W / 2) * scale;
  const ch = Math.round(H / 2) * scale;
  const out = h('canvas', { class: 'lcd still', 'aria-hidden': 'true', width: cw, height: ch });
  const top = Math.max(0, Math.min(c.height - ch, (y + s.length + 1) * scale - ch + Math.round(H / 14) * scale));
  out.getContext('2d')!.drawImage(c, Math.round((c.width - cw) / 2), top, cw, ch, 0, 0, cw, ch);
  return out;
}

function dayLabel(t: number): string {
  const d = new Date(t);
  const today = new Date();
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 86_400_000);
  if (diff === 0) return 'Heute';
  if (diff === 1) return 'Gestern';
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long' });
}

/** Everything next to / below the device: shop, wardrobe, lexicon, achievements, diary, friends, leaderboard, options. */
import type { App } from '../app.ts';
import type { Look } from '../art/scene.ts';
import { PETS } from '../art/sprites.ts';
import * as A from '../game/actions.ts';
import {
  ACHIEVEMENT,
  ACHIEVEMENTS,
  CALL_GRACE,
  CALL_REPEAT,
  DAILY_BONUS,
  DAY,
  DIRTY_POOP,
  DISCIPLINE_IGNORE,
  DISCIPLINE_PINO,
  DISCIPLINE_SCOLD,
  DISCIPLINE_STELLA,
  FORM_IDS,
  FRIEND_LEVELS,
  FORMS,
  GAME_MAX_COINS,
  GIFT_ITEMS,
  HOUR,
  ITEM,
  ITEMS,
  LIFESPAN_BASE,
  LIFESPAN_BONUS,
  LIGHT_GRACE,
  MARRIAGE_FRIENDSHIP,
  MAX_DOSES,
  MEAL,
  MORNING_MIN,
  MORNING_SLOW,
  OVERWEIGHT,
  PRAISE_COOLDOWN,
  SENIOR_AT,
  SLEEP,
  SNACK,
  SNACK_ACHE,
  SNACK_REFUSE,
  STAGE_MIN,
  STAGE_NAME,
  WHIM_MAX,
  type Item,
  type ItemKind,
} from '../game/rules.ts';
import { ageText, CAUSE_TEXT, friendship, historyText } from '../game/info.ts';
import { hatched, newGame, normalize } from '../game/sim.ts';
import type { FormId, Game, GameEvent, Stage } from '../game/types.ts';
import { currentUser, ready as kontoReady } from '@yezun/konto';
import { accountUrl, errorMessage, loginUrl, readSession, statusHint } from '../online/account.ts';
import { PUSH_HINT } from '../online/push.ts';
import { STICKERS, type AddFriendResult, type Board, type FriendRequest, type Profile, type Proposal } from '../online/social.ts';
import { closeUp, miniLcd } from './device.ts';
import { confirmDialog } from './dialogs.ts';
import { newsText, waitingText } from './nav.ts';
import { button, formatAge, formatTime, h, keyboardInput, modal, toast, working } from './dom.ts';
import { coinMark, icon, type IconName } from './icons.ts';
import { canInstall, install, onInstall } from './install.ts';
import { keyDemo } from './keydemo.ts';
import { calm, play, toss } from './motion.ts';
import { glide, settle, visible } from './change.ts';
import { see, seeAll, unseen, type SeenKind } from './seen.ts';
import { getShell, onShell, setShell, SHELLS } from './shell.ts';
import { setSound, sfx } from './sound.ts';
import { emptyMotif, goods, patch, petShape, petSticker, poster, type EmptyMotif } from './stickers.ts';
import { getTime, getTimeChoice, onTime, setTime, type TimeChoice } from './time.ts';
import { lookOf, moodOf, type Visits } from './visit.ts';
import { PRESENCE_REFRESH_MS } from '../online/presence.ts';

export type Tab = 'laden' | 'schrank' | 'lexikon' | 'erfolge' | 'tagebuch' | 'freunde' | 'rangliste' | 'optionen' | 'hilfe';
/** A view of the panel: one of the sections, the "Mehr" list (phones) or the short how-to next to the device (phone landscape). */
export type View = Tab | 'mehr' | 'geraet';
export const TABS: [Tab, string][] = [
  ['laden', 'Laden'],
  ['schrank', 'Schrank'],
  ['lexikon', 'Lexikon'],
  ['erfolge', 'Erfolge'],
  ['tagebuch', 'Tagebuch'],
  ['freunde', 'Freunde'],
  ['rangliste', 'Bestenliste'],
  ['optionen', 'Optionen'],
  ['hilfe', 'So geht’s'],
];
/** Views with form fields or network data (or static ones): not re-rendered by game ticks. */
const STICKY: View[] = ['freunde', 'rangliste', 'optionen', 'hilfe', 'mehr', 'geraet'];
/** Views that show the account box or online data: re-rendered when the account changes. */
const ONLINE_VIEWS: View[] = ['freunde', 'rangliste', 'optionen'];
/** The sections in the "Mehr" list on phones (the others have their own entry in the tab bar). */
export const MORE: { id: Tab; lead: string }[] = [
  { id: 'lexikon', lead: 'Stickeralbum' },
  { id: 'erfolge', lead: 'Aufnäher und Statistik' },
  { id: 'tagebuch', lead: 'Neues und Ahnen' },
  { id: 'rangliste', lead: 'Wer liegt vorn?' },
  { id: 'hilfe', lead: 'Anleitung' },
  { id: 'optionen', lead: 'Name, Farbe, Ton, Konto' },
];
const VIEW_TITLE: Record<View, string> = { ...(Object.fromEntries(TABS) as Record<Tab, string>), mehr: 'Mehr', geraet: 'Gerät' };

const petAge = (min: number) => ageText({ ageMin: min });
const KIND_NAME: Record<ItemKind, string> = { food: 'Essen', toy: 'Spielzeug', hat: 'Kopfschmuck', bg: 'Hintergründe' };
const SHOP_KINDS: ItemKind[] = ['food', 'toy', 'hat', 'bg'];
/** One line of small print per group of goods. */
const KIND_NOTE: Record<ItemKind, string> = {
  food: `Süßes zählt wie ein Snack: ${SNACK_ACHE}-mal oder öfter kurz hintereinander genascht, kann es Bauchweh machen. Suppe isst dein Haustier auch krank – sie wirkt wie eine Dosis Medizin.`,
  toy: 'Einmal kaufen, immer wieder spielen: im Menü „Spielen“ am Gerät.',
  hat: 'Zum Anprobieren antippen. Gekauftes hängt danach im Schrank.',
  bg: 'Zum Anprobieren antippen. Gekauftes hängt danach im Schrank.',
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

/** What a line of the diary is about, by its wording (the log only stores text). First match wins; none: no picture. */
const DIARY_ICON: [RegExp, IconName][] = [
  [/^Erfolg:/, 'star'],
  [/^Pflegefehler/, 'alert'],
  [/geheiratet|Heiratsantrag|^Ein Ei von/, 'ring'],
  [/schenkt dir/, 'gift'],
  [/vorbeigeschaut/, 'freunde'],
  [/krank/, 'medicine'],
  [/gesund/, 'heart'],
  [/Tagesstätte/, 'pause'],
  [/Sternen/, 'star'],
  [/benommen|beruhigt/, 'discipline'],
  [/heißt jetzt/, 'tagebuch'],
  [/Ei!|geschlüpft|ist jetzt|erwachsen/, 'geraet'],
  [/gegessen/, 'feed'],
];

/** How long a button says "Gekauft" or "Gespeichert" before it is itself again. */
const DONE_MS = 1300;

export class Panel {
  readonly el: HTMLElement;
  private readonly body: HTMLElement;
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private view: View = 'laden';
  private board: Board = 'age_min';
  private shopKind: ItemKind = 'food';
  /** Try-on in the shop: shown on the header LCD only, nothing is bought or changed. */
  private tryOn: { kind: 'hat' | 'bg'; id: string } | null = null;
  private readonly title: HTMLElement;
  private readonly headCoins: HTMLElement;
  private readonly headMini: ReturnType<typeof closeUp>;
  private readonly head: HTMLElement;
  private readonly back: HTMLButtonElement;
  /** Room in the view header for the page (phones: the account chip, as the top bar is hidden on subpages). */
  readonly headTools = h('span', { class: 'view-extra' });
  /** Set by the page: views are opened through the navigation (URL hash, history); without it the panel switches itself. */
  onNavigate: ((v: View, then?: () => void) => void) | null = null;
  private stops: (() => void)[] = [];
  /** Bumped on every render: late network answers for an older render are ignored. */
  private req = 0;
  /** Last loaded open friend requests (both directions), so a re-render does not flash "Lade …". */
  private requestsCache: { user: string; list: FriendRequest[] } | null = null;
  private requestsSeq = 0;
  /** The friends and boards loaded last: shown at once, while the current ones are on their way. */
  private friendsCache: { user: string; list: Profile[] } | null = null;
  private readonly boardCache = new Map<string, Profile[]>();
  /** The order of the friends' cards while the view is open (also when it is painted again). */
  private friendOrder: string[] = [];
  /** Friends seen online last (null: not known yet): only who comes in later is worth a hint. */
  private onlineBefore: Set<string> | null = null;
  /** Cards that were on the board already: only a new one is pinned on visibly. */
  private readonly pinned = new Set<string>();
  /** Cards that move right now (pinned on, just came online), by their key. */
  private readonly moving = new Map<string, { cls: string; ms: number; t0: number }>();
  /** Live visits (set by the page): online status of friends, going over to them. */
  visits: Visits | null = null;
  /** New stickers and patches nobody has looked at yet (for the badges; also in the tab bar, see nav.ts). */
  news: Record<SeenKind, number> = { lexikon: 0, erfolge: 0 };
  onNews: (() => void) | null = null;
  /** Whose list of seen things counts: '' = this browser's pet, null = not known yet (the account is being checked). */
  private seenOwner: string | null = null;
  /** Marked "Neu" as long as the section stays open, and those of them that still have to be stuck in. */
  private readonly fresh = new Set<string>();
  private readonly unstuck = new Set<string>();
  /** Bought a moment ago: its button says so. */
  private bought: string | null = null;
  private boughtTimer = 0;
  /** Tried to buy without enough coins: its note gets louder. */
  private poor: string | null = null;

  constructor(private readonly app: App) {
    const list = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Bereiche' });
    for (const [id, label] of TABS) {
      const b = h(
        'button',
        { type: 'button', role: 'tab', class: 'tab', id: `tab-${id}`, 'aria-controls': 'panel-body' },
        h('span', { class: 'tab-label', text: label }),
      );
      b.addEventListener('click', () => this.go(id));
      this.tabs.set(id, b);
      list.append(b);
    }
    list.addEventListener('keydown', (e) => {
      const ids = TABS.map(([id]) => id);
      const i = Math.max(0, ids.indexOf(this.view as Tab));
      const to: Record<string, number> = {
        ArrowRight: (i + 1) % ids.length,
        ArrowLeft: (i - 1 + ids.length) % ids.length,
        Home: 0,
        End: ids.length - 1,
      };
      if (!(e.key in to)) return;
      e.preventDefault();
      e.stopPropagation();
      const to2 = ids[to[e.key]];
      this.go(to2);
      this.tabs.get(to2)!.focus();
    });

    // compact header of every view: live mini LCD of the own pet (with try-on), title, coins
    this.headMini = closeUp(() => this.headLook(), 72);
    this.title = h('h2', { class: 'view-title', id: 'view-title', tabindex: -1 });
    this.headCoins = h('span', { class: 'view-coins' });
    this.back = button(h('span', { class: 'btn-in' }, icon('back'), h('span', { class: 'view-back-label', text: 'Mehr' })), () => this.go('mehr'), { class: 'btn small ghost view-back', 'aria-label': 'Zurück zu „Mehr“' });
    this.head = h(
      'header',
      { class: 'view-head' },
      this.back,
      this.headMini.el,
      h('div', { class: 'view-name' }, this.title),
      h('div', { class: 'view-tools' }, h('span', { class: 'view-money', role: 'img' }, coinMark(), this.headCoins), this.headTools),
    );

    this.body = h('div', { class: 'panel-body', id: 'panel-body', role: 'tabpanel', tabindex: -1, 'aria-labelledby': 'view-title' });
    this.el = h('section', { class: 'panel', 'aria-labelledby': 'view-title' }, list, h('div', { class: 'sheet' }, this.head, this.body));
    let requests = '';
    const accountKey = () => `${app.online.status}:${app.online.userId ?? ''}`;
    let account = accountKey();
    // someone is typing in this view (friend's name, pet name): no re-render under their fingers
    const typing = () => {
      const a = document.activeElement;
      return a instanceof HTMLInputElement && a.type === 'text' && this.body.contains(a);
    };
    app.onChange((full) => {
      this.badge();
      this.paintHead();
      let again = full && !STICKY.includes(this.view);
      // signed in / out, or confirmed meanwhile: the views with the account box or online data follow
      if (accountKey() !== account) {
        account = accountKey();
        if (ONLINE_VIEWS.includes(this.view)) again = true;
        this.findOwner();
      }
      // new or answered friend requests: refresh "Freunde"
      if (app.requestsKey !== requests) {
        requests = app.requestsKey;
        if (this.view === 'freunde') again = true;
      }
      if (again && !typing()) this.render();
      this.countNews();
    });
    onShell((id) => markRadio(this.body, 'data-shell', id));
    onTime(() => this.paintTime());
    app.onPush = () => this.paintNotify();
    onInstall(() => this.paintInstall());
    this.show('laden');
    this.findOwner();
  }

  /** Open a view through the page navigation (URL hash), or directly without one. `then`: once it is shown. */
  go(v: View, then?: () => void): void {
    if (this.onNavigate) return this.onNavigate(v, then);
    this.show(v);
    then?.();
  }

  get current(): View {
    return this.view;
  }

  /**
   * Move the focus to the title of the view (after a view change), for screen readers and keyboard users. The ring
   * shows only after keyboard input: not after a tap, the back gesture or a link opened from outside.
   */
  focusTitle(): void {
    this.title.classList.toggle('no-ring', !keyboardInput());
    this.title.focus({ preventScroll: true });
  }

  /** The look on the header LCD: the own pet (the baby stands in while it is an egg or gone), with a try-on if any. */
  private headLook(): Look {
    const g = this.app.g;
    const t = this.tryOn;
    return {
      form: previewForm(g),
      hat: t?.kind === 'hat' ? t.id : g.hat,
      bg: t?.kind === 'bg' ? t.id : g.bg,
      senior: g.pet.stage === 'senior',
    };
  }

  private paintHead(): void {
    const g = this.app.g;
    const coins = g.coins.toLocaleString('de-DE');
    if (this.headCoins.textContent && this.headCoins.textContent !== coins) play(this.headCoins, 'tick', 300);
    this.headCoins.textContent = coins;
    this.headCoins.parentElement!.setAttribute('aria-label', `${g.coins} Münzen`);
    const t = this.tryOn;
    const look = this.headLook();
    const label = `${g.pet.name}${look.hat ? ` mit ${ITEM[look.hat]?.name}` : ''}${look.bg ? `, Hintergrund ${ITEM[look.bg]?.name}` : ''}${t ? ' (Anprobe)' : ''}`;
    this.headMini.canvas.setAttribute('aria-label', label);
  }

  /** A number on "Freunde" while marriage proposals or friend requests wait. */
  private badge(): void {
    const n = this.app.pending;
    this.el.dataset.proposals = String(n);
    this.tabBadge('freunde', n, waitingText(this.app.proposals.length, this.app.friendRequests.length));
  }

  private tabBadge(id: Tab, n: number, text: string): void {
    const b = this.tabs.get(id)!;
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
    b.setAttribute('aria-description', text);
  }

  // ---------- new stickers and patches ----------

  /** Whose pet is played is only certain once the account was checked: nothing is "new" before. */
  private findOwner(): void {
    this.seenOwner = null;
    void this.app.sync.settled().then(() => {
      const { status, userId } = this.app.online;
      this.seenOwner = status === 'active' ? (userId ?? '') : '';
      if (this.view === 'lexikon' || this.view === 'erfolge') this.render();
      this.countNews();
    });
  }

  private countNews(): void {
    if (this.seenOwner === null || this.app.sync.switchingAccount) return;
    const { lexikon, erfolge } = unseen(this.seenOwner, this.app.g);
    if (lexikon.length === this.news.lexikon && erfolge.length === this.news.erfolge) return;
    if (!this.app.device.told(() => this.countNews())) return;
    this.news = { lexikon: lexikon.length, erfolge: erfolge.length };
    this.tabBadge('lexikon', lexikon.length, newsText(lexikon.length, 0));
    this.tabBadge('erfolge', erfolge.length, newsText(0, erfolge.length));
    this.onNews?.();
  }

  /** The album or the patches are looked at: what is new there is marked, stuck in once, and counts as seen. */
  private lookAt(kind: SeenKind): void {
    if (this.seenOwner === null || this.app.sync.switchingAccount) return;
    const ids = unseen(this.seenOwner, this.app.g)[kind];
    for (const id of ids) {
      this.fresh.add(id);
      this.unstuck.add(id);
    }
    see(this.seenOwner, kind, ids);
  }

  /** Each new one is stuck in when it comes into sight for the first time; until then its place is empty. */
  private stickIn(): void {
    if (calm()) this.unstuck.clear();
    if (!this.unstuck.size) return;
    const io = new IntersectionObserver(
      (seen) => {
        let n = 0;
        for (const { isIntersecting, target } of seen) {
          if (!isIntersecting) continue;
          io.unobserve(target);
          this.unstuck.delete((target as HTMLElement).dataset.new!);
          target.classList.remove('waiting');
          (target as HTMLElement).style.setProperty('--turn', String(n++));
          play(target, 'stick', 900 + n * 120);
          if (n === 1) sfx.stick();
        }
      },
      { threshold: 0.6 },
    );
    for (const el of this.body.querySelectorAll<HTMLElement>('[data-new]')) {
      if (!this.unstuck.has(el.dataset.new!)) continue;
      el.classList.add('waiting');
      io.observe(el);
    }
    this.stops.push(() => io.disconnect());
  }

  // ---------- changing sections ----------

  /** `push`: the new sheet pushes the old one out, from the side it lies on. */
  show(view: View, push?: 'next' | 'prev'): void {
    const changed = view !== this.view;
    const old = changed && push && visible() ? this.leaveBehind() : null;
    this.view = view;
    if (changed) {
      this.setTry(null);
      this.poor = this.bought = null;
      this.fresh.clear();
      this.unstuck.clear();
    }
    const tabbed = this.tabs.has(view as Tab);
    for (const [id, b] of this.tabs) {
      b.setAttribute('aria-selected', String(id === view));
      // roving tabindex: the selected tab, or the first one if none is (Mehr list)
      b.tabIndex = id === view || (!tabbed && id === TABS[0][0]) ? 0 : -1;
    }
    this.el.dataset.view = view;
    this.title.textContent = VIEW_TITLE[view];
    this.back.hidden = !MORE.some((m) => m.id === view);
    this.paintHead();
    // (hidden next to the device: to draw it would only hold up the click)
    if (document.documentElement.dataset.layout === 'phone') this.headMini.refresh();
    this.render();
    // a new view starts at its top (on phones the panel itself scrolls, on wide screens its page)
    if (changed) this.el.scrollTop = this.body.scrollTop = 0;
    this.countNews();
    if (!old) return;
    // chosen: pulled up out of the row
    this.tabs.get(view as Tab)?.animate({ transform: ['translateY(11px)', 'none'] }, { duration: 280, easing: 'cubic-bezier(0.3, 1.5, 0.5, 1)' });
    // both move as one strip, each cut off at the edges of the sheet
    const side = push === 'next' ? 100 : -100;
    const away = (x: number) => `translateX(${x}%)`;
    glide([[old.firstElementChild!, away(0), away(-side)], [this.head, away(side), away(0)], [this.body, away(side), away(0)]], 260, () => old.remove());
  }

  /** The sheet as it is now, scrolled as it is, lies as a picture over the place of the new one. */
  private leaveBehind(): HTMLElement {
    settle();
    const wide = document.documentElement.dataset.layout === 'wide';
    const { left, top, width } = (wide ? this.head : this.el).getBoundingClientRect();
    const height = this.el.getBoundingClientRect().bottom - top;
    const scroll = [this.el.scrollTop, this.body.scrollTop];
    const head = this.head.cloneNode(true) as HTMLElement;
    const pics = this.head.querySelectorAll('canvas');
    head.querySelectorAll('canvas').forEach((c, i) => pics[i].width && c.getContext('2d')!.drawImage(pics[i], 0, 0));
    const body = this.body.cloneNode(false) as HTMLElement;
    const sheet = this.el.cloneNode(false) as HTMLElement;
    for (const el of [sheet, body, head, ...head.querySelectorAll('[id]')]) el.removeAttribute('id');
    // the old content itself moves over: it is about to be thrown away anyway
    body.append(...this.body.childNodes);
    sheet.append(head, body);
    const old = h('div', { class: 'sheet-ghost', 'aria-hidden': 'true', inert: true, style: `left:${left}px;top:${top}px;width:${width}px;height:${height}px` }, sheet);
    this.el.after(old);
    [sheet.scrollTop, body.scrollTop] = scroll;
    return old;
  }

  render(): void {
    // keep keyboard focus on the "same" control across re-renders
    const active = document.activeElement;
    const focusKey = active instanceof HTMLElement && this.body.contains(active) ? active.dataset.focus : undefined;
    this.stops.forEach((s) => s());
    this.stops = [];
    this.req++;
    if (this.view === 'lexikon' || this.view === 'erfolge') this.lookAt(this.view);
    const nodes = this[this.view]();
    // the game goes on while a section is open: only what changed is touched (nothing blinks, moves or loses the pointer)
    if (this.body.dataset.tab === this.view && this.body.hasChildNodes() && !STICKY.includes(this.view)) patchChildren(this.body, nodes);
    else this.body.replaceChildren(...nodes);
    this.body.dataset.tab = this.view;
    if (focusKey && !this.body.contains(document.activeElement)) this.body.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focusKey)}"]`)?.focus({ preventScroll: true });
    this.stickIn();
  }

  // ---------- navigation views ----------

  /** Phones: the sections without their own entry in the tab bar, as a stack of books; on top sits the pet. */
  private mehr(): Node[] {
    const g = this.app.g;
    const p = g.pet;
    const n = this.app.proposals.length;
    const r = this.app.friendRequests.length;
    const facts = hatched(p) ? `${STAGE_NAME[p.stage]}, ${p.ageMin < DAY ? formatAge(p.ageMin) : petAge(p.ageMin)} alt, Generation ${p.generation}` : p.stage === 'egg' ? `Ei, Generation ${p.generation}` : `Generation ${p.generation}`;
    const card = h(
      'div',
      { class: 'more-card' },
      h('div', { class: 'more-card-art' }, petSticker({ form: previewForm(g), hat: g.hat, bg: null, senior: p.stage === 'senior' }, 5, 0)),
      h('div', { class: 'more-card-text' }, h('strong', { class: 'more-card-name', text: p.name }), h('span', { class: 'small', text: facts })),
    );
    const out: Node[] = [
      card,
      h(
        'ul',
        { class: 'spines' },
        ...MORE.map(({ id, lead }) => {
          const a = h('a', { class: `spine s-${id}`, href: `#${id}`, 'data-focus': `more-${id}` }, h('span', { class: 'spine-name', text: VIEW_TITLE[id] }), h('span', { class: 'spine-lead', text: lead }));
          const news = id === 'lexikon' || id === 'erfolge' ? this.news[id] : 0;
          if (news) a.lastElementChild!.replaceWith(h('span', { class: 'spine-new', text: `${news} neu` }));
          a.addEventListener('click', (e) => {
            e.preventDefault();
            this.go(id);
          });
          return h('li', {}, a);
        }),
      ),
    ];
    if (n) out.push(h('p', { class: 'note', text: `${n} ${n === 1 ? 'Heiratsantrag wartet' : 'Heiratsanträge warten'} im Bereich „Freunde“.` }));
    if (r) out.push(h('p', { class: 'note', text: `${r} ${r === 1 ? 'Freundschaftsanfrage wartet' : 'Freundschaftsanfragen warten'} im Bereich „Freunde“.` }));
    return out;
  }

  /** Phone landscape, next to the device: how to play, in short. */
  private geraet(): Node[] {
    const row = (k: string, text: string) => h('li', {}, h('span', { class: 'howto-key', text: k }), h('span', { text }));
    return [
      h('h3', { class: 'howto-title', text: 'So spielst du' }),
      h(
        'ul',
        { class: 'howto' },
        row('A', 'wählt das nächste Symbol'),
        row('B', 'bestätigt'),
        row('C', 'geht zurück – ohne Auswahl zeigt es die Uhr'),
      ),
      h('p', { class: 'small muted', text: 'Du kannst die Symbole auch direkt antippen. Blinkt das Ruf-Symbol, braucht dein Haustier etwas – die Zeile über diesem Text sagt dir, was.' }),
      this.helpLink(),
    ];
  }

  /** A link to the full how-to ("So geht’s"). */
  private helpLink(): HTMLElement {
    const a = h('a', { class: 'btn small help-link', href: '#hilfe', 'data-focus': 'help-link' }, 'Ganze Anleitung: So geht’s');
    a.addEventListener('click', (e) => {
      e.preventDefault();
      this.go('hilfe');
    });
    return a;
  }

  /** "So geht’s": the whole game in short. Every number comes from the rules (src/game/rules.ts). */
  private hilfe(): Node[] {
    const sections: { id: string; title: string; body: Node[] }[] = [];
    const add = (id: string, title: string, ...body: (Node | null)[]) => sections.push({ id, title, body: body.filter((b): b is Node => !!b) });
    const list = (...items: (string | [string, string])[]) =>
      h('ul', { class: 'help-list' }, ...items.map((it) => (typeof it === 'string' ? h('li', { text: tight(it) }) : h('li', {}, h('strong', { text: `${it[0]} ` }), tight(it[1])))));

    add(
      'tasten',
      'Die Tasten',
      keyDemo(this.headLook()),
      h('p', { class: 'small muted', text: 'Symbole und Menüzeilen kannst du auch direkt antippen. Mit der Tastatur: 1 oder ← für A, 2, → oder Enter für B, 3 oder Esc für C.' }),
    );

    const symbols: [IconName, string, string][] = [
      ['feed', 'Füttern', 'Mahlzeit, Snack oder Essen aus deinem Vorrat.'],
      ['light', 'Licht', 'An oder aus. Schläft dein Haustier, mach das Licht aus.'],
      ['play', 'Spielen', 'Minispiele für gute Laune und Münzen; auch dein Spielzeug ist hier.'],
      ['medicine', 'Medizin', 'Macht ein krankes Haustier gesund, manchmal erst nach mehreren Dosen.'],
      ['clean', 'Putzen', 'Macht die Häufchen weg.'],
      ['status', 'Status', 'Alter und Gewicht, Hunger, Laune, Disziplin, Gesundheit und Pflegefehler. A oder B blättert weiter, C geht zurück.'],
      ['discipline', 'Erziehen', '„Schimpfen“ oder „Loben“ – wichtig bei Launen.'],
      ['call', 'Ruf', 'Blinkt, wenn dein Haustier etwas braucht. Antippen verrät, was los ist.'],
    ];
    add(
      'symbole',
      'Die acht Symbole',
      h(
        'ul',
        { class: 'help-icons' },
        ...symbols.map(([ico, name, text]) => h('li', {}, h('span', { class: 'help-ico' }, icon(ico)), h('span', {}, h('strong', { text: name }), h('span', { class: 'small', text })))),
      ),
      h('p', { class: 'small muted', text: 'Ein Punkt an einem Symbol zeigt, was gerade gebraucht wird.' }),
    );

    const sweets = ITEMS.filter((i) => i.kind === 'food' && isSweet(i)).map((i) => i.name);
    add(
      'essen',
      'Mahlzeit oder Snack',
      list(
        ['Mahlzeit:', `macht satt – Hunger +${MEAL.hunger}, Gewicht +${MEAL.weight} g. Ist dein Haustier satt, lehnt es ab.`],
        ['Snack:', `macht froh – Laune +${SNACK.happy}, Hunger +${SNACK.hunger}, Gewicht +${SNACK.weight} g.`],
        'Beides ist immer da und kostet nichts. Gekauftes Essen steht im selben Menü.',
        'Hunger und Laune reichen bis 100; unter „Status“ steht jedes Herz für 25.',
        ['Naschen:', `Süßes (Snack${sweets.length ? `, ${sweets.join(', ')}` : ''}) ${SNACK_ACHE}-mal oder öfter kurz hintereinander kann Bauchweh machen; nach dem ${SNACK_REFUSE}. Mal will es nichts Süßes mehr. Jede Stunde zählt ein Naschen weniger.`],
        ['Gewicht:', `Mehr als ${OVERWEIGHT} g über dem Normalgewicht macht es leichter krank. Spielen macht wieder schlanker.`],
      ),
    );

    add(
      'launen',
      'Launen und Disziplin',
      list(
        'Manchmal ruft dein Haustier, obwohl ihm nichts fehlt: Es hat eine Laune. Dann will es keine Mahlzeit und nicht spielen.',
        ['Schimpfen', `(„Erziehen“ → „Schimpfen“) beendet die Laune: Disziplin +${DISCIPLINE_SCOLD} %.`],
        ['Loben', `bei einer Laune verwöhnt es – die Disziplin sinkt. Wartest du ab, vergeht die Laune nach ${durDat(WHIM_MAX)} von selbst (Disziplin −${DISCIPLINE_IGNORE} %).`],
        `Schimpfen ohne Laune macht traurig. Loben ohne Laune freut es – höchstens einmal in ${durDat(PRAISE_COOLDOWN)}.`,
        'Die besten erwachsenen Formen brauchen Disziplin. Ab 100 % hat es keine Launen mehr.',
      ),
    );

    add(
      'fehler',
      'Pflegefehler',
      list(
        `Ruft dein Haustier, weil es großen Hunger hat, traurig ist oder ${DIRTY_POOP} oder mehr Häufchen herumliegen, und du kommst nicht innerhalb von ${durDat(CALL_GRACE)}, zählt ein Pflegefehler – und danach ${durEvery(CALL_REPEAT)} wieder, solange es so bleibt.`,
        `Brennt ${durDat(LIGHT_GRACE)} nach dem Einschlafen noch das Licht, ist das auch ein Pflegefehler.`,
        'Launen sind keine Pflegefehler.',
        'Die Fehler zählen in jeder Lebensphase neu und entscheiden, welche Form als Nächstes kommt. Du siehst sie unter „Status“ auf der letzten Seite.',
      ),
    );

    const sleepers = (['child', 'teen', 'adult', 'senior'] as Stage[]).filter((st) => SLEEP[st][0] <= 24);
    add(
      'schlafen',
      'Schlafen und Licht',
      h('ul', { class: 'help-times' }, ...sleepers.map((st) => h('li', {}, h('strong', { text: STAGE_NAME[st] }), h('span', { text: `${SLEEP[st][0]}–${SLEEP[st][1]} Uhr` })))),
      list(
        ...(SLEEP.baby[0] > 24 ? ['Babys schlafen noch nicht.'] : []),
        'Im Schlaf werden Hunger und Laune nicht weniger. Mach das Licht aus, sobald es schläft. Morgens wacht es von selbst auf, und das Licht geht an.',
        `${cap(morningText())} nach dem Aufwachen sinken Hunger und Laune ${MORNING_SLOW === 0.5 ? 'nur halb so schnell' : 'langsamer'} – Zeit für Schule oder Arbeit.`,
        'Ist es wach und das Licht aus, wird es schneller traurig.',
      ),
    );

    add(
      'krank',
      'Krank und schmutzig',
      list(
        ['Häufchen', `macht „Putzen“ weg. Je mehr herumliegen, desto leichter wird es krank; ab ${DIRTY_POOP} leidet auch die Gesundheit, und es ruft.`],
        ['Krank', 'wird es leichter bei vielen Häufchen, Übergewicht, schwacher Gesundheit und im Alter – oder vom Naschen. Dann blinkt „Ruf“.'],
        ['Medizin', `geben, bis es gesund ist (bis zu ${MAX_DOSES} Dosen). Suppe aus dem Laden wirkt wie eine Dosis. Krank isst es nur Suppe und spielt nicht. Ohne Krankheit mag es keine Medizin.`],
        ['Gesundheit', '(unter „Status“) sinkt bei großem Hunger, Krankheit und vielen Häufchen und erholt sich von selbst, wenn alles in Ordnung ist. Fällt sie auf null, reist dein Haustier zu den Sternen.'],
      ),
    );

    const steps: [Stage, string][] = (['egg', 'baby', 'child', 'teen'] as Stage[]).map((st) => [st, durNom(STAGE_MIN[st] ?? 0)]);
    add(
      'formen',
      'Wie es aufwächst',
      h(
        'ol',
        { class: 'help-steps' },
        ...steps.map(([st, d]) => h('li', {}, h('strong', { text: STAGE_NAME[st] }), h('span', { text: d }))),
        h('li', {}, h('strong', { text: STAGE_NAME.adult }), h('span', { text: `bis ${SENIOR_AT / DAY} Jahre` })),
        h('li', {}, h('strong', { text: STAGE_NAME.senior }), h('span', { text: 'danach' })),
      ),
      list(
        'Ein echter Tag ist ein Jahr.',
        `Welche Form als Nächstes kommt, hängt von den Pflegefehlern der Phase davor ab: je weniger, desto besser. Die besten erwachsenen Formen brauchen auch Disziplin (Pino ab ${DISCIPLINE_PINO} %, Stella ab ${DISCIPLINE_STELLA} %). Dazu gibt es geheime Formen. Alle Formen mit Tipps stehen im Lexikon.`,
        `Im hohen Alter (ab ${LIFESPAN_BASE / DAY} Jahren) reist es zu den Sternen – mit guter Pflege in der Jugend bis zu ${LIFESPAN_BONUS / DAY} Jahre später. Dann beginnt mit einem neuen Ei die nächste Generation, und du erbst Münzen.`,
      ),
    );

    add(
      'muenzen',
      'Münzen und Laden',
      list(
        `Münzen gibt es für Minispiele (jedes Spiel bringt genau die Münzen, die am Ende angezeigt werden – bis zu ${GAME_MAX_COINS}), den Tagesbonus (${DAILY_BONUS} Münzen, an Folgetagen mehr), Erfolge und Besuche.`,
        'Im Laden gibt es Essen für den Vorrat, Spielzeug (im Menü „Spielen“, nach jedem Spielen mit einer Pause), Kopfschmuck und Hintergründe (wechseln im Schrank).',
      ),
    );

    add(
      'tagesstaette',
      'Tagesstätte',
      list('Keine Zeit, z. B. im Urlaub? Bring dein Haustier unter „Optionen“ in die Tagesstätte: Dort steht die Zeit still – es wird weder hungrig noch älter. Pflegen kannst du es erst wieder, wenn du es abholst.'),
    );

    const marryLevel = FRIEND_LEVELS.find((l) => l.min >= MARRIAGE_FRIENDSHIP)?.name ?? FRIEND_LEVELS[1].name;
    add(
      'online',
      'Online mit Freunden',
      h('p', { class: 'help-p', text: 'Mit einem bestätigten yezun.de-Konto ist dein Haustier auf allen Geräten dabei, und es gibt:' }),
      list(
        ['Freunde:', 'Schick unter „Freunde“ eine Anfrage an einen Benutzernamen. Erst wenn die andere Person annimmt, seid ihr Freunde.'],
        [
          'Besuche:',
          'Besuchen kannst du Freunde, die gerade zu Hause sind: Sie sind online, und ihr Haustier ist in seinem Zimmer. Dein Haustier geht dann hinüber und erscheint auch auf ihrem Gerät – ihr könnt euch zuwinken, beschenken und Duelle spielen. Für den ersten Besuch bei einem Haustier am Tag gibt es Münzen, und beide Haustiere freuen sich.',
        ],
        ['Geschenke:', 'Schick Essen aus deinem Vorrat an andere Haustiere.'],
        ['Heiraten:', `Freundschaft wächst mit Besuchen und Geschenken. Ab der Stufe „${marryLevel}“ können erwachsene Haustiere heiraten – dann bekommt ihr beide ein Ei der nächsten Generation.`],
        ['Bestenliste:', 'die ältesten Haustiere, die meisten Generationen, das größte Lexikon, die meisten Münzen.'],
      ),
    );

    // contents: buttons (not #links – the hash is the page route), scrolling to the section and focusing its heading
    const toc = h('nav', { class: 'help-toc', 'aria-label': 'Inhalt' });
    const out: Node[] = [h('p', { class: 'help-lead', text: 'Dein Haustier lebt in echter Zeit weiter, auch wenn die Seite geschlossen ist.' }), toc];
    const folds = h('div', { class: 'leaflet' });
    out.push(folds);
    for (const sec of sections) {
      const title = h('h3', { id: `hilfe-${sec.id}`, tabindex: -1, text: sec.title });
      const b = button(sec.title, () => this.openTopic(sec.id), { class: 'toc-link', 'data-focus': `toc-${sec.id}` });
      toc.append(b);
      folds.append(h('section', { class: 'help-sec', 'aria-labelledby': `hilfe-${sec.id}` }, title, ...sec.body));
    }
    return out;
  }

  /** Scrolls to a topic of the how-to and moves the focus to its heading (opens the how-to first if needed). */
  private openTopic(id: string, glide = !calm()): void {
    if (this.view !== 'hilfe') return this.go('hilfe', () => this.view === 'hilfe' && this.openTopic(id, false));
    const title = this.body.querySelector<HTMLElement>(`#hilfe-${id}`);
    if (!title) return;
    title.scrollIntoView({ block: 'start', behavior: glide ? 'smooth' : 'auto' });
    title.classList.toggle('no-ring', !keyboardInput());
    title.focus({ preventScroll: true });
  }

  // ---------- local ----------

  private laden(): Node[] {
    const g = this.app.g;
    const kind = this.shopKind;
    // the four groups: one at a time (segmented control)
    const seg = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Warengruppe' });
    SHOP_KINDS.forEach((k) => {
      const on = k === kind;
      const r = h('button', { type: 'button', role: 'radio', class: 'seg', 'aria-checked': String(on), tabindex: on ? 0 : -1, text: KIND_NAME[k], 'data-text': KIND_NAME[k], 'data-focus': `kind-${k}` });
      r.addEventListener('click', () => this.pickShopKind(k));
      seg.append(r);
    });
    radioKeys(seg, (i) => this.pickShopKind(SHOP_KINDS[i]));

    const grid = h('div', { class: 'shelves' });
    for (const item of ITEMS.filter((i) => i.kind === kind)) {
      const owned = kind !== 'food' && g.owned.includes(item.id);
      const worn = owned && (kind === 'hat' || kind === 'bg') && g[kind] === item.id;
      const count = kind === 'food' ? (g.inventory[item.id] ?? 0) : 0;
      const missing = item.price - g.coins;
      const wearable = kind === 'hat' || kind === 'bg';
      const trying = this.tryOn?.id === item.id;
      const pic = kind === 'bg' ? poster(item.id) : goods(item.id, ITEM_SCALE);
      // hats and backgrounds: the picture itself is a try-on button
      const art = wearable
        ? h('button', { type: 'button', class: `item-art ${kind} try`, 'aria-label': `${item.name} anprobieren`, 'aria-pressed': String(trying), 'data-focus': `try-art-${item.id}` }, pic)
        : h('div', { class: `item-art ${kind}` }, pic);
      if (wearable) art.addEventListener('click', () => this.tryItem(kind, item.id));
      const foot = h('div', { class: 'item-foot' });
      // (the buttons ask the game when they are pressed: they outlive a re-render, see patchChildren)
      if (!owned) {
        const done = this.bought === item.id;
        foot.append(
          // not enough coins: off, but it still answers (and keeps the focus)
          button(done ? 'Gekauft' : 'Kaufen', () => (item.price > this.app.g.coins ? this.tooPoor(item) : this.buy(item.id)), {
            class: `btn primary buy${done ? ' done' : ''}`,
            'aria-disabled': missing > 0 ? 'true' : undefined,
            'aria-describedby': missing > 0 ? `missing-${item.id}` : undefined,
            'aria-label': `${item.name} kaufen für ${item.price} Münzen`,
            'data-focus': `buy-${item.id}`,
          }),
        );
      } else if (wearable) {
        foot.append(button(worn ? WEAR[kind].off : WEAR[kind].on, () => this.equip(kind, this.app.g[kind] === item.id ? null : item.id, true), { class: 'btn', 'aria-label': `${item.name} ${(worn ? WEAR[kind].off : WEAR[kind].on).toLowerCase()}`, 'data-focus': `use-${item.id}` }));
      } else foot.append(h('p', { class: 'item-state', text: 'Im Menü „Spielen“ am Gerät.' }));

      if (wearable && !owned)
        foot.append(
          button(trying ? 'Ausziehen' : 'Anprobieren', () => this.tryItem(kind, item.id), {
            class: 'btn quiet',
            'aria-pressed': String(trying),
            'aria-label': trying ? `Anprobe von ${item.name} beenden` : `${item.name} anprobieren`,
            'data-focus': `try-${item.id}`,
          }),
        );
      const state = worn ? `Gerade ${WEAR[item.kind as Wearable].worn}.` : owned ? 'Gehört dir.' : missing > 0 ? `${missingText(missing)}.` : null;
      grid.append(
        h(
          'article',
          { class: `item${owned ? ' is-owned' : ''}${trying ? ' is-trying' : ''}`, 'data-item': item.id, tabindex: -1 },
          art,
          h('div', { class: 'plank' }, owned ? h('span', { class: 'tag sold', text: 'Gekauft' }) : price(item.price), trying ? h('span', { class: 'tag trying', text: 'Anprobe' }) : null),
          h('h3', { text: item.name }),
          h('p', { class: 'item-desc', text: tight(cap(item.desc.replace(/^Spielzeug: /, ''))) }),
          kind === 'food' ? foodFacts(item) : null,
          kind === 'food' ? h('p', { class: 'item-state' }, h('span', { class: 'stock-now', text: String(count) }), ' im Vorrat.') : null,
          // (this line is always there, also when it has nothing to say: buying does not move the shelves)
          h('p', { class: `item-state${this.poor === item.id && missing > 0 ? ' loud' : ''}`, id: missing > 0 && !owned ? `missing-${item.id}` : undefined, text: state ?? '' }),
          foot,
        ),
      );
    }
    return [seg, h('section', { class: 'shop-group', 'aria-label': KIND_NAME[kind] }, grid, h('p', { class: 'small-print', text: KIND_NOTE[kind] }))];
  }

  private pickShopKind(k: ItemKind): void {
    if (k === this.shopKind) return;
    this.shopKind = k;
    this.setTry(null);
    this.paintHead();
    this.headMini.refresh();
    this.render();
    this.body.querySelector<HTMLElement>(`[data-focus="kind-${k}"]`)?.focus({ preventScroll: true });
  }

  /** The try-on, also on the device's LCD (visible next to the shop on wide screens and in landscape). */
  private setTry(t: { kind: 'hat' | 'bg'; id: string } | null): void {
    this.tryOn = t;
    this.app.device.setPreview(t ? { [t.kind]: t.id } : null);
  }

  /** Show a hat or background on the pet without buying it; once more: take it off again. */
  private tryItem(kind: 'hat' | 'bg', id: string): void {
    this.setTry(this.tryOn?.id === id ? null : { kind, id });
    this.paintHead();
    this.headMini.refresh();
    this.render();
    play(this.headMini.el, 'hop', 400);
  }

  /** Not enough coins: the button shakes its head, the note says how many are missing. */
  private tooPoor(item: Item): void {
    const missing = item.price - this.app.g.coins;
    this.poor = item.id;
    this.render();
    const el = this.itemEl(item.id);
    if (el) play(el.querySelector('.buy')!, 'no', 400);
    sfx.poor();
    const text = `${item.name}: ${missingText(missing)}. Beim Spielen gibt es welche.`;
    this.app.device.line.post(text, 'event', 'coin', { group: 'poor', merge: () => text });
  }

  private itemEl(id: string): HTMLElement | null {
    return this.body.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"]`);
  }

  /**
   * Food and toys fly from their shelf (if that is in sight) into the wardrobe; a hat or background is on the pet
   * already. The tag swings, the count goes up.
   */
  private celebrate(item: Item): void {
    const el = this.itemEl(item.id);
    if (!el) return;
    const pic = el.querySelector('.item-art canvas')!;
    const { top, width, height } = pic.getBoundingClientRect();
    if (item.kind === 'hat' || item.kind === 'bg') play(this.headMini.el, 'hop', 400);
    else if (top >= this.head.getBoundingClientRect().bottom) {
      const tab = this.tabs.get('schrank')!;
      const home = tab.getClientRects().length ? tab : (document.querySelector('.tabbar-item[data-route="schrank"] .tabbar-ico') ?? tab);
      const flying = h('span', { class: 'flying' }, goods(item.id, ITEM_SCALE));
      void toss(flying, pic, home, { size: Math.max(width, height), ms: 520 }).then(() => this.view === 'laden' && play(home, 'catch', 350));
    }
    play(el.querySelector('.tag')!, 'swing', 900);
    const n = el.querySelector('.stock-now');
    if (n) play(n, 'tick', 300);
  }

  private buy(id: string): void {
    const g = this.app.g;
    const item = ITEM[id];
    const ev = A.buy(g, id);
    const ok = !ev.some((e) => e.kind === 'refuse');
    if (ok) {
      if (this.tryOn?.kind === item.kind) this.setTry(null);
      this.poor = null;
      this.bought = id;
      clearTimeout(this.boughtTimer);
      this.boughtTimer = window.setTimeout(() => {
        this.bought = null;
        const b = this.itemEl(id)?.querySelector('.buy.done');
        b?.classList.remove('done');
        if (b) b.textContent = 'Kaufen';
      }, DONE_MS);
    }
    const keep = this.body.contains(document.activeElement);
    this.app.act(ev);
    if (!ok) return;
    sfx.buy();
    this.celebrate(item);
    // bought for good: its button is gone, the focus stays with the thing
    if (keep && !this.body.contains(document.activeElement)) (this.itemEl(id)?.querySelector<HTMLElement>(`[data-focus="use-${id}"]`) ?? this.itemEl(id))?.focus({ preventScroll: true });
    const text =
      item.kind === 'food'
        ? `${item.name} gekauft – jetzt ${g.inventory[id] ?? 0} im Vorrat.`
        : item.kind === 'toy'
          ? `${item.name} gekauft – jetzt im Menü „Spielen“.`
          : `${item.name} gekauft und ${WEAR[item.kind].worn}.`;
    // several purchases in a row become one message (a hat or background put on says so by itself)
    const wear = item.kind === 'hat' || item.kind === 'bg';
    this.app.device.line.post(text, 'event', 'laden', wear ? {} : { group: 'buy', merge: (n) => `${n} Sachen gekauft – zuletzt ${item.name}.` });
  }

  private schrank(): Node[] {
    const g = this.app.g;
    const out: Node[] = [];
    // the rail: hats on hooks, posters below; the first hook is empty ("Ohne")
    for (const kind of ['hat', 'bg'] as const) {
      const owned = g.owned.filter((o) => ITEM[o]?.kind === kind);
      const sec = h('section', { class: `group rail-${kind}` }, h('h3', { text: KIND_NAME[kind] }));
      if (!owned.length) {
        sec.append(kind === 'hat' ? empty('Der Haken ist noch frei.', () => this.openShop(kind), 'Kopfschmuck ansehen', 'hook') : empty('Hier ist Platz für ein Poster.', () => this.openShop(kind), 'Hintergründe ansehen', 'poster'));
        out.push(sec);
        continue;
      }
      const grid = h('div', { class: `rail ${kind}`, role: 'group', 'aria-label': KIND_NAME[kind] });
      for (const id of [null, ...owned]) {
        const on = g[kind] === id;
        const b = h(
          'button',
          { type: 'button', class: 'peg', 'aria-pressed': String(on), 'data-focus': `${kind}-${id ?? 'none'}` },
          h('span', { class: 'peg-art' }, id ? (kind === 'hat' ? goods(id, 7) : poster(id)) : null),
          h('span', { class: 'peg-name', text: id ? ITEM[id].name : 'Ohne' }),
        );
        // tapping what the pet wears takes it off again
        b.addEventListener('click', () => {
          const worn = this.app.g[kind];
          if (id || worn) this.equip(kind, worn === id ? null : id, true);
        });
        grid.append(b);
      }
      sec.append(grid);
      out.push(sec);
    }

    const food = Object.entries(g.inventory).filter(([, n]) => n > 0);
    const board = (ids: [string, number | null][]) =>
      h('ul', { class: 'stock' }, ...ids.map(([id, n]) => h('li', {}, h('span', { class: 'stock-art' }, goods(id, 4)), h('span', { class: 'stock-name', text: ITEM[id]?.name ?? id }), n ? h('span', { class: 'stock-n', text: `×${n}` }) : null)));
    const toys = g.owned.filter((o) => ITEM[o]?.kind === 'toy');
    out.push(
      h('section', { class: 'group' }, h('h3', { text: 'Vorrat' }), food.length ? board(food) : empty('Die Speisekammer ist leer. Essen gibt es im Laden – oder als Geschenk von Freunden.', () => this.openShop('food'), 'Essen kaufen', 'box')),
      h('section', { class: 'group' }, h('h3', { text: 'Spielzeug' }), toys.length ? board(toys.map((t) => [t, null])) : empty('Die Spielzeugkiste ist noch leer.', () => this.openShop('toy'), 'Spielzeug ansehen', 'box')),
    );
    return out;
  }

  private equip(kind: 'hat' | 'bg', id: string | null, say = false): void {
    const before = this.app.g[kind];
    A.equip(this.app.g, kind, id);
    if (this.tryOn?.kind === kind) this.setTry(null);
    this.app.act([]);
    this.headMini.refresh();
    if (before !== id) {
      sfx.toggle();
      // the hook (or poster) that was touched moves, and so does the pet's picture
      const touched = this.body.querySelector(`[data-focus="${kind}-${CSS.escape(id ?? before ?? 'none')}"] .peg-art`);
      if (touched) play(touched, 'swing', 900);
      play(this.headMini.el, 'hop', 400);
    }
    if (say) this.app.device.line.post(id ? `${ITEM[id].name} ${WEAR[kind].worn}.` : kind === 'hat' ? 'Kopfschmuck abgelegt.' : 'Hintergrund abgehängt.', 'say', 'check');
  }

  private openShop(kind: ItemKind): void {
    this.shopKind = kind;
    this.go('laden');
  }

  /** The day something was written into the diary; it only keeps the last 40 lines, so often this is unknown. */
  private dayOf(is: (text: string) => boolean): string | null {
    const l = this.app.g.log.find((x) => is(x.text));
    return l ? new Date(l.t).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
  }

  /** A sticker or patch, large, with what is known about it. */
  private showLarge(title: string, pic: Node, text: string, facts: [string, string | null][]): void {
    const known = facts.filter((f): f is [string, string] => !!f[1]);
    void modal<void>(
      (close) => [
        h('h2', { text: title }),
        h('div', { class: 'large-art' }, pic),
        h('p', { text: tight(text) }),
        known.length ? h('dl', { class: 'facts' }, ...known.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { text: v })))) : null,
        h('div', { class: 'toolbar' }, button('Schließen', () => close(), { class: 'btn primary' })),
      ],
      { label: title, onCancel: undefined },
    );
  }

  private showSticker(f: FormId): void {
    const g = this.app.g;
    const { name, stage, hint } = FORMS[f];
    const had = [...(g.pet.form === f ? [`${g.pet.name} (jetzt)`] : []), ...g.history.filter((e) => e.form === f).map((e) => `${e.name} (Generation ${e.generation})`)];
    this.showLarge(name, petSticker({ form: f, hat: null, bg: null, senior: false }, 9), hint, [
      ['Sticker', `${FORM_IDS.indexOf(f) + 1} von ${FORM_IDS.length}`],
      ['Lebensphase', STAGE_NAME[stage]],
      ['Bei dir', had.join(', ') || null],
      ['Zuletzt so geworden', this.dayOf((t) => t.endsWith(`: ${name}`) && t.includes(' ist jetzt '))],
    ]);
  }

  private showPatch(id: string): void {
    const g = this.app.g;
    const a = ACHIEVEMENT[id];
    const done = g.achievements.includes(id);
    const prog = PROGRESS[id]?.(g);
    this.showLarge(a.name, patch(id, done, 2), a.desc, [
      ['Stand', done ? 'Geschafft' : prog ? `${Math.min(prog[0], prog[1])} von ${prog[1]}` : 'Noch offen'],
      ['Verdient am', done ? this.dayOf((t) => t === `Erfolg: ${a.name}`) : null],
      ['Belohnung', `${a.reward} Münzen`],
    ]);
  }

  private lexikon(): Node[] {
    const g = this.app.g;
    const grid = h('ol', { class: 'album' });
    FORM_IDS.forEach((f, i) => {
      const known = g.lexicon.includes(f);
      const secret = isSecret(f);
      const pic = known ? petSticker({ form: f, hat: null, bg: null, senior: false }, STICKER_SCALE) : petShape(f, STICKER_SCALE);
      const no = h('span', { class: 'slot-no', 'aria-hidden': 'true', text: String(i + 1) });
      const isNew = this.fresh.has(f);
      // not found yet: the care hint already shows the way (secret forms keep theirs until found)
      const hint = known ? FORMS[f].hint : secret ? 'Wie es dazu kommt, steht hier, sobald du es entdeckt hast.' : FORMS[f].hint;
      grid.append(
        h(
          'li',
          {
            class: known ? 'slot' : 'slot unknown',
            'aria-label': known ? `${FORMS[f].name}, ${STAGE_NAME[FORMS[f].stage]}` : `Noch nicht entdeckt${secret ? ', geheim' : ''}, ${STAGE_NAME[FORMS[f].stage]}`,
          },
          known
            ? h('button', { type: 'button', class: 'slot-art', 'aria-label': `${FORMS[f].name} groß ansehen`, 'data-focus': `form-${f}`, 'data-new': isNew ? f : undefined, onclick: () => this.showSticker(f) }, no, pic)
            : h('div', { class: 'slot-art' }, no, pic),
          isNew ? h('span', { class: 'new-tag', text: 'Neu' }) : null,
          h('strong', { class: 'slot-name', text: known ? FORMS[f].name : secret ? 'Geheim' : 'Fehlt noch' }),
          h('span', { class: 'slot-stage', text: STAGE_NAME[FORMS[f].stage] }),
          h('p', { class: 'small', text: tight(hint) }),
        ),
      );
    });
    return [
      count(g.lexicon.length, FORM_IDS.length, 'Formen entdeckt'),
      grid,
    ];
  }

  private erfolge(): Node[] {
    const g = this.app.g;
    const list = h('ul', { class: 'achievements' });
    for (const a of ACHIEVEMENTS) {
      const done = g.achievements.includes(a.id);
      const isNew = this.fresh.has(a.id);
      const prog = PROGRESS[a.id]?.(g);
      const row = h(
        'li',
        { class: done ? 'ach done' : 'ach' },
        h('button', { type: 'button', class: 'ach-look', 'aria-label': `${a.name} groß ansehen`, 'data-focus': `ach-${a.id}`, 'data-new': isNew ? a.id : undefined, onclick: () => this.showPatch(a.id) }, patch(a.id, done)),
        isNew ? h('span', { class: 'new-tag', text: 'Neu' }) : null,
        h('div', { class: 'ach-body' }, h('strong', { text: a.name }), h('p', { class: 'small', text: tight(a.desc) })),
        done ? h('span', { class: 'sr-only', text: 'Geschafft' }) : h('span', { class: 'ach-reward', text: `+${a.reward} Münzen` }),
      );
      if (prog && !done) {
        const [n, max] = prog;
        const v = Math.min(n, max);
        row.querySelector('.ach-body')!.append(
          h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': v, 'aria-label': `${a.name}: ${v} von ${max}` }, h('span', { style: `width:${(v / max) * 100}%` })),
          h('span', { class: 'small progress-n', text: `${v} von ${max}` }),
        );
      }
      list.append(row);
    }
    const s = g.stats;
    const stat = (n: number | string, label: string) => h('div', {}, h('dt', { text: label }), h('dd', { text: typeof n === 'number' ? n.toLocaleString('de-DE') : n }));
    return [
      count(g.achievements.length, ACHIEVEMENTS.length, 'Aufnäher verdient'),
      list,
      h(
        'section',
        { class: 'group record' },
        h('h3', { text: 'Statistik' }),
        h(
          'dl',
          { class: 'stats' },
          stat(s.meals + s.snacks, 'Mahlzeiten & Snacks'),
          stat(s.cleaned, 'Mal geputzt'),
          stat(s.healed, 'Mal geheilt'),
          stat(`${s.gamesWon.toLocaleString('de-DE')} von ${s.gamesPlayed.toLocaleString('de-DE')}`, 'Spiele gewonnen'),
          stat(s.coinsEarned, 'Münzen verdient'),
          stat(s.visits, 'Besuche'),
          stat(`${s.giftsSent} / ${s.giftsReceived}`, 'Geschenke verschickt / bekommen'),
          stat(`${g.bonusStreak} ${g.bonusStreak === 1 ? 'Tag' : 'Tage'}`, 'Tagesbonus-Serie'),
        ),
      ),
    ];
  }

  private tagebuch(): Node[] {
    const g = this.app.g;
    const out: Node[] = [];
    const parents = g.pet.parents;
    if (parents) out.push(h('p', { class: 'diary-parents', text: `${g.pet.name} ist das Kind von ${parents[0]} und ${parents[1]}.` }));
    if (g.log.length) {
      const line = h('ol', { class: 'timeline' });
      let day = '';
      for (const l of g.log) {
        const d = dayLabel(l.t);
        if (d !== day) {
          day = d;
          line.append(h('li', { class: 'tl-day' }, h('span', { text: d })));
        }
        const ico = DIARY_ICON.find(([re]) => re.test(l.text))?.[1];
        line.append(
          h(
            'li',
            { class: 'tl-item' },
            h('time', { datetime: new Date(l.t).toISOString(), text: new Date(l.t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) }),
            h('span', { class: 'tl-ico' }, ico ? icon(ico) : null),
            h('p', { text: l.text }),
          ),
        );
      }
      out.push(h('section', { class: 'group' }, h('h3', { class: 'sr-only', text: 'Neuigkeiten' }), line));
    } else out.push(empty('Die erste Seite ist noch frei. Sobald etwas passiert, steht es hier.', () => this.go('hilfe'), 'So geht’s', 'pencil'));

    out.push(
      h(
        'section',
        { class: 'group' },
        h('h3', { text: 'Ahnengalerie' }),
        g.history.length
          ? h(
              'ul',
              { class: 'ancestors' },
              ...g.history.map((e) =>
                h(
                  'li',
                  { class: 'ancestor', title: historyText(e) },
                  h('div', { class: 'photo' }, petSticker({ form: e.form, hat: null, bg: null, senior: false }, 4, 0)),
                  h(
                    'div',
                    {},
                    h('strong', { text: e.name }),
                    h('p', { class: 'small', text: `${FORMS[e.form]?.name ?? '?'}, ${ageText(e)}, Generation\u00a0${e.generation}` }),
                    h('p', { class: 'small', text: e.cause === 'hochzeit' && e.partner ? `Hat ${e.partner.petName} (von ${e.partner.username}) geheiratet` : cap(CAUSE_TEXT[e.cause]) }),
                  ),
                ),
              ),
            )
          : empty('Hier kleben später Fotos deiner früheren Haustiere.', () => this.openTopic('formen'), 'Wie es aufwächst', 'photo'),
      ),
    );
    return out;
  }

  // ---------- online ----------

  private accountBox(): Node {
    const s = this.app.online;
    // signed in, but the account cannot be reached (offline, server error): the save stays in this browser for now
    const unreachable = s.status === 'active' && this.app.sync.cloudError;
    const hint = statusHint(s, unreachable);
    const box = h(
      'div',
      { class: `account-box ${s.status}${unreachable ? ' unreachable' : ''}` },
      h('div', { class: 'account-text' }, h('p', { text: hint })),
    );
    const actions = h('div', { class: 'account-actions' });
    if (s.status === 'guest' || s.status === 'signedOut') actions.append(h('a', { class: 'btn primary', href: loginUrl(), text: 'Anmelden oder registrieren' }));
    if (s.status === 'pending' || s.status === 'active') actions.append(h('a', { class: 'btn', href: accountUrl(), text: 'Konto verwalten' }));
    if (actions.childElementCount) box.append(actions);
    const text = box.querySelector('.account-text')!;
    if (this.app.profileError) text.append(h('p', { class: 'error small', text: `Profil: ${this.app.profileError}` }));
    return box;
  }

  private freunde(): Node[] {
    const app = this.app;
    const signedIn = app.online.status === 'active' && !!app.social;
    const lead = signedIn
      ? 'Deine Freunde sehen, wann du online bist – sonst niemand. Besuchen kannst du Freunde, die gerade zu Hause sind; dann könnt ihr auch zusammen spielen.'
      : 'Mit einem Konto besuchst du Freunde, wenn sie zu Hause sind: einmal am Tag gibt es Münzen und gute Laune – für beide.';
    const out: Node[] = [h('p', { class: 'lead', text: lead })];
    if (!signedIn || !app.social) return [...out, this.accountBox()];
    // all is well with the account: its box waits at the end, the friends come first
    const trouble = app.sync.cloudError || !!app.profileError;
    if (trouble) out.push(this.accountBox());
    const me = app.online.userId!;
    if (!app.g.settings.listed) {
      out.push(h('p', { class: 'note', text: 'Dein Haustier ist verborgen (Optionen). Freunde können es nicht finden und nicht besuchen.' }));
    }

    const input = h('input', { type: 'text', id: 'friend-name', placeholder: 'Benutzername', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', maxlength: 20, enterkeyhint: 'send', 'aria-describedby': 'friend-err' });
    const err = h('p', { class: 'error small', role: 'alert', id: 'friend-err' });
    const add = async () => {
      const name = input.value.trim().toLowerCase();
      if (sendBtn.getAttribute('aria-busy') === 'true') return;
      err.textContent = name ? '' : 'Gib zuerst einen Benutzernamen ein.';
      if (!name) return input.focus();
      try {
        let result: AddFriendResult = 'requested';
        await working(sendBtn, async () => void (result = await app.social!.addFriend(name)), 'Sende …');
        input.value = '';
        // the list below is reloaded by render(); drop the old one so it cannot show the state before this request
        if (result === 'requested') this.requestsCache = null;
        else if (result === 'accepted') {
          // they had asked me: their request is answered now
          const theirs = [...(this.requestsCache?.list ?? []), ...app.friendRequests].find((x) => x.incoming && x.username.toLowerCase() === name);
          if (theirs) this.forgetRequest(theirs.user_id);
          // live visits: the new friend may come over (and may have been removed in this session before)
          if (theirs) this.visits?.friendAdded(theirs.user_id);
          else this.visits?.refreshFriends();
        }
        toast(this.friendResult(result, name), 'freunde');
        this.rerender();
      } catch (e) {
        err.textContent = await errorMessage(e, 'Die Anfrage kam nicht durch. Versuch es noch einmal.');
        // the name is still there: correct it, or send it again
        input.focus();
      }
    };
    const sendBtn = button('Anfrage senden', () => void add(), { class: 'btn primary', 'data-focus': 'friend-send' });
    input.addEventListener('keydown', (e) => e.key === 'Enter' && void add());
    const mine = app.online.username ?? '';
    const copy = button(
      'Kopieren',
      () => {
        void navigator.clipboard?.writeText(mine).then(
          () => {
            copy.textContent = 'Kopiert';
            copy.classList.add('done');
            toast('Benutzername kopiert.');
            setTimeout(() => {
              copy.textContent = 'Kopieren';
              copy.classList.remove('done');
            }, 1600);
          },
          () => toast('Kopieren nicht möglich.', 'alert', { error: true }),
        );
      },
      { class: 'btn small ghost', 'aria-label': `Deinen Benutzernamen ${mine} kopieren` },
    );
    const form = h(
      'section',
      { class: 'form-card' },
      h('label', { for: 'friend-name', class: 'form-title', text: 'Freund hinzufügen' }),
      h('p', { class: 'small muted', text: 'Du schickst eine Anfrage. Sobald die andere Person sie annimmt, seid ihr beide Freunde.' }),
      h('div', { class: 'field-row' }, input, sendBtn),
      err,
      h('p', { class: 'small muted my-name' }, 'Dein Benutzername zum Weitergeben: ', h('strong', { text: mine }), copy),
    );

    const props = h('section', { class: 'group proposals', hidden: true });
    out.push(props);
    const showProposals = (list: Proposal[]) => {
      props.hidden = !list.length;
      props.replaceChildren(
        h('h3', { text: `Heiratsanträge für ${app.g.pet.name}` }),
        h('div', { class: 'proposal-list' }, ...list.map((pr) => this.proposalCard(pr))),
      );
    };
    showProposals(app.proposals);
    void app.marriageProposals().then((l) => props.isConnected && showProposals(l), () => {});

    // what waits for an answer first (only when there is something), then the friends; the requests I sent are always
    // shown once loaded, directly under the form, so a fresh request is visible right where it was sent
    const incoming = h('section', { class: 'group friend-requests', hidden: true, 'aria-labelledby': 'requests-in-title' });
    const sentBody = h('div', { class: 'sent-body' });
    const outgoing = h(
      'section',
      { class: 'group friend-requests sent', 'aria-labelledby': 'requests-out-title' },
      h('h3', { id: 'requests-out-title', text: 'Gesendete Anfragen' }),
      sentBody,
    );
    let listed = '';
    const showRequests = (all: FriendRequest[] | null, error?: string) => {
      // nothing new: the cards (and the focus on them) stay
      const key = JSON.stringify([all, error]);
      if (all && key === listed) return;
      listed = key;
      const inc = (all ?? app.friendRequests).filter((r) => r.incoming);
      incoming.hidden = !inc.length;
      incoming.replaceChildren(
        h('h3', { id: 'requests-in-title', text: 'Freundschaftsanfragen' }),
        h('div', { class: 'proposal-list' }, ...inc.map((r) => this.requestCard(r))),
      );
      // newest first: a request just sent is at the top of the list
      const sent = (all?.filter((r) => !r.incoming) ?? []).sort((x, y) => y.created_at.localeCompare(x.created_at));
      if (error) sentBody.replaceChildren(this.failed(error, 'requests'));
      else if (!all) sentBody.replaceChildren(h('p', { class: 'sr-only', role: 'status', text: 'Lade Anfragen …' }), h('div', { class: 'proposal-list', 'aria-hidden': 'true' }, blankCard('proposal')));
      else if (!sent.length) sentBody.replaceChildren(h('p', { class: 'small muted sent-empty', text: 'Keine offenen Anfragen. Wenn du jemandem eine Anfrage schickst, steht sie hier, bis sie angenommen wird.' }));
      else sentBody.replaceChildren(h('div', { class: 'proposal-list' }, ...sent.map((r) => this.requestCard(r))));
    };
    const cached = this.requestsCache?.user === me ? this.requestsCache.list : null;
    showRequests(cached);
    // only the latest load counts: an older answer (e.g. from before a request was sent) must not overwrite a newer one
    const seq = ++this.requestsSeq;
    void app.social.friendRequests().then(
      (all) => {
        if (seq !== this.requestsSeq) return;
        this.requestsCache = { user: me, list: all };
        if (outgoing.isConnected) showRequests(all);
        app.setFriendRequests(all, false);
      },
      async (e) => {
        const text = await errorMessage(e, 'Anfragen konnten nicht geladen werden.');
        if (seq === this.requestsSeq && outgoing.isConnected) showRequests(this.requestsCache?.user === me ? this.requestsCache.list : null, text);
      },
    );

    // loading: about as many blank cards as there are friends (everyone known by friendship points)
    const blanks = Math.min(6, Math.max(1, Object.keys(app.g.friendship).length));
    const list = h('div', { class: 'friends' }, ...Array.from({ length: blanks }, () => blankCard('friend')));
    const count = h('p', { class: 'small muted friends-online', role: 'status', text: 'Lade Freunde …' });
    out.push(
      incoming,
      h('section', { class: 'group', 'aria-labelledby': 'friends-title' }, h('div', { class: 'group-head' }, h('h3', { id: 'friends-title', text: 'Deine Freunde' }), count), list),
      form,
      outgoing,
    );
    if (!trouble) out.push(this.accountBox());
    const token = ++this.req;
    const visits = this.visits;
    // the online status comes with the list (a card must not jump from "zuletzt …" to "online" right after showing)
    const presence = visits ? visits.refreshPresence() : Promise.resolve();
    let friends: Profile[] = [];
    if (this.body.dataset.tab !== 'freunde') this.friendOrder = [];
    // the cards follow the online status and the visit in place (no re-render of the whole view)
    let cards = new Map<string, { key: string; el: HTMLElement; stops: (() => void)[] }>();
    const paint = () => {
      if (!friends.length) return;
      // only a card that says something else is made anew: the others stay as they are (their picture, a movement, the focus)
      const old = cards;
      cards = new Map(
        friends.map((f) => {
          const key = `${JSON.stringify(f)}:${visits?.presenceText(f) ?? ''}:${visits?.isIn(f.user_id)}:${visits?.visitOff(f) ?? ''}:${visits?.checking(f.user_id) ?? ''}`;
          const was = old.get(f.user_id);
          if (was?.key === key) return [f.user_id, was];
          const stops: (() => void)[] = [];
          const el = this.friendCard(f, true, stops);
          this.goOn(el, `friend|${f.user_id}`);
          return [f.user_id, { key, el, stops }];
        }),
      );
      const active = document.activeElement;
      const focusKey = active instanceof HTMLElement && list.contains(active) ? active.dataset.focus : undefined;
      for (const [id, c] of old) if (cards.get(id) !== c) c.stops.forEach((stop) => stop());
      const els = [...cards.values()].map((c) => c.el);
      const there = [...list.children] as HTMLElement[];
      if (there.length === els.length && there.every((c, i) => c === els[i] || !els.includes(c))) {
        // one for one: a card that stays is not even taken out
        there.forEach((c, i) => c !== els[i] && c.replaceWith(els[i]));
      } else {
        list.replaceChildren(...els);
        for (const [id, c] of cards) this.goOn(c.el, `friend|${id}`);
      }
      if (focusKey && !list.contains(document.activeElement)) {
        let el = list.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focusKey)}"]`);
        // "Besuchen" is off now (the friend went offline): the focus stays on the card, on its Profil button
        if (el instanceof HTMLButtonElement && el.disabled && focusKey.startsWith('go:')) el = list.querySelector<HTMLElement>(`[data-focus="${CSS.escape(`profile:${focusKey.slice(3)}`)}"]`);
        el?.focus();
      }
      if (!visits) return;
      const online = new Set(friends.filter((f) => visits.isOnline(f.user_id)).map((f) => f.user_id));
      const text = online.size === 0 ? 'Gerade ist niemand online' : online.size === 1 ? '1 ist online' : `${online.size} sind online`;
      if (count.textContent !== text) count.textContent = text;
      // someone came online since the last look
      for (const id of online) if (this.onlineBefore && !this.onlineBefore.has(id)) this.move(cards.get(id)!.el, `friend|${id}`, 'came', 1600);
      this.onlineBefore = visits.presenceKnown ? online : null;
    };
    /** Who is online comes first; the order stays while the list is open (no card moves away under the finger), new friends go on top. */
    const showFriends = (all: Profile[]) => {
      const place = new Map(this.friendOrder.map((id, i) => [id, i]));
      const rank = (f: Profile) => (place.size ? (place.get(f.user_id) ?? -1) : visits?.isOnline(f.user_id) ? 0 : 1);
      friends = [...all].sort((a, b) => rank(a) - rank(b));
      this.friendOrder = friends.map((f) => f.user_id);
      paint();
    };
    const known = this.friendsCache?.user === me ? this.friendsCache.list : null;
    if (!known) this.onlineBefore = null;
    else if (known.length) showFriends(known);
    const off = visits?.onChange(paint);
    const timer = visits ? setInterval(() => void visits.refreshPresence().then(() => token === this.req && paint()), PRESENCE_REFRESH_MS) : null;
    this.stops.push(() => {
      off?.();
      if (timer !== null) clearInterval(timer);
      for (const c of cards.values()) c.stops.forEach((stop) => stop());
    });
    void Promise.all([app.social.friends(me), presence]).then(
      ([all]) => {
        if (token !== this.req || !list.isConnected) return;
        const before = known ? new Set(known.map((f) => f.user_id)) : null;
        this.friendsCache = { user: me, list: all };
        if (!all.length) {
          friends = [];
          count.textContent = '';
          list.replaceChildren(empty('Noch keine Freunde. Frag jemanden nach dem Benutzernamen und schick eine Anfrage.', () => input.focus(), 'Freund hinzufügen'));
          return;
        }
        // a request of ours may have been accepted meanwhile: the first friendship counts here at the latest
        if (!app.g.achievements.includes('freund')) {
          const ev: GameEvent[] = [];
          A.unlockFriend(app.g, ev);
          app.act(ev);
        }
        showFriends(all);
        // a new friendship: its card is pinned to the board
        for (const [id, c] of cards) if (before && !before.has(id)) this.move(c.el, `friend|${id}`, 'pinned');
      },
      async (e) => {
        const text = await errorMessage(e, 'Freunde konnten nicht geladen werden.');
        if (token !== this.req) return;
        // friends loaded before stay on the board
        if (!friends.length) {
          count.textContent = '';
          list.replaceChildren(this.failed(text, 'friends'));
        } else count.replaceChildren(this.failed(text, 'friends'));
      },
    );
    return out;
  }

  /** Something could not be loaded: what, and another try. */
  private failed(text: string, key: string): HTMLElement {
    const again = () => {
      this.render();
      this.focusTitle();
    };
    return h('div', { class: 'load-failed' }, h('p', { class: 'error', role: 'alert', text }), button('Noch einmal versuchen', again, { class: 'btn small', 'data-focus': `retry-${key}` }));
  }

  /** Shows the view again after an answer; if the button that asked is gone, the focus goes to the view's title. */
  private rerender(): void {
    const had = this.body.contains(document.activeElement);
    this.render();
    if (had && !this.body.contains(document.activeElement)) this.focusTitle();
  }

  /** A friend's card: its pet as it is now (asleep in the dark, sad …), online or when last seen, Besuchen and Profil. */
  private friendCard(f: Profile, isFriend: boolean, stops: (() => void)[] = this.stops): HTMLElement {
    const visits = this.visits;
    const mood = moodOf(f);
    const mini = miniLcd(lookOf(f), 3, mood);
    stops.push(mini.stop);
    const alive = f.stage !== 'gone' && f.stage !== 'egg' && !f.daycare;
    if (alive) mini.el.querySelector('canvas')?.setAttribute('aria-label', `${f.pet_name} ${mood.asleep ? 'schläft' : mood.sick ? 'ist krank' : mood.sad ? 'ist traurig' : 'ist munter'}`);
    // gone, egg and daycare are no state of the screen: chips (asleep, sick and sad show on the screen)
    const chips = h('div', { class: 'chips' }, friendChip(this.app.g, f.username));
    if (!visits) {
      chips.append(...petChips(f).childNodes);
      return h(
        'article',
        { class: 'postcard friend' },
        mini.el,
        h('div', { class: 'friend-body' }, h('h4', { text: f.pet_name }), h('p', { class: 'small muted', text: `von ${f.username} · ${FORMS[f.form]?.name ?? '?'} · ${petAge(f.age_min)}` }), chips),
        button('Profil', () => void this.showProfile(f, isFriend), { class: 'btn primary small', 'aria-label': `Profil von ${f.pet_name} (${f.username})` }),
      );
    }
    chips.append(...stateChips(f).childNodes);
    const isHere = visits.isIn(f.user_id);
    if (isHere) chips.prepend(h('span', { class: 'chip-s here', text: 'Du bist hier' }));
    const on = visits.isOnline(f.user_id);
    const presence = h('p', { class: `presence ${on ? 'on' : 'off'}` }, h('span', { class: 'presence-dot', 'aria-hidden': 'true' }), h('span', { text: visits.presenceText(f) }));
    const offId = `visit-off-${f.user_id}`;
    return h(
      'article',
      { class: `postcard friend${isHere ? ' is-here' : ''}`, 'data-friend': f.username },
      mini.el,
      h('div', { class: 'friend-body' }, h('h4', { text: f.pet_name }), h('p', { class: 'small muted', text: `von ${f.username} · ${FORMS[f.form]?.name ?? '?'} · ${petAge(f.age_min)}` }), presence, chips),
      isHere ? null : this.visitOffNote(f, visits, offId),
      h(
        'div',
        { class: 'friend-actions' },
        isHere
          ? button('Zum Gerät', () => visits.showDevice(), { class: 'btn small', 'data-focus': `go:${f.user_id}`, 'aria-label': `Zum Gerät – du bist bei ${f.username}` })
          : this.visitButton(f, visits, 'btn primary small', offId, () => visits.visit(f)),
        button('Profil', () => void this.showProfile(f, true), { class: 'btn small', 'data-focus': `profile:${f.user_id}`, 'aria-label': `Profil von ${f.pet_name} (${f.username})` }),
      ),
    );
  }

  /**
   * "Besuchen" for a friend: off while the friend is not at home as far as known (offline), with the reason as its
   * description (`offId`, see visitOffNote). While the friend's room is asked: "Schaue nach …", busy and off (but
   * focusable: the focus stays on it).
   */
  private visitButton(f: Profile, visits: Visits, cls: string, offId: string, go: () => void): HTMLButtonElement {
    const off = visits.visitOff(f);
    const busy = !off && visits.checking(f.user_id);
    return button(busy ? 'Schaue nach …' : 'Besuchen', () => !visits.checking(f.user_id) && go(), {
      class: busy ? `${cls} busy` : cls,
      'data-focus': `go:${f.user_id}`,
      'aria-label': busy ? `Schaue nach, ob ${f.username} zu Hause ist …` : `${f.pet_name} von ${f.username} besuchen`,
      disabled: !!off,
      'aria-disabled': busy ? 'true' : undefined,
      'aria-busy': busy ? 'true' : undefined,
      title: off ?? undefined,
      'aria-describedby': off ? offId : undefined,
    });
  }

  /** Why "Besuchen" is off (offline), shown with the button; null while it is on. */
  private visitOffNote(f: Profile, visits: Visits, id: string): HTMLElement | null {
    const off = visits.visitOff(f);
    return off ? h('p', { class: 'small muted visit-off', id, text: off }) : null;
  }

  /** What a friend request did, as a sentence. Becoming friends right away also unlocks the achievement. */
  private friendResult(result: AddFriendResult, name: string): string {
    if (result === 'accepted') {
      const ev: GameEvent[] = [];
      A.unlockFriend(this.app.g, ev);
      this.app.act(ev);
      return `${name} hatte dich schon angefragt: Ihr seid jetzt Freunde!`;
    }
    if (result === 'friends') return `Ihr seid schon Freunde.`;
    if (result === 'pending') return `Du hast ${name} schon eine Anfrage geschickt.`;
    return `Anfrage an ${name} geschickt. Sobald ${name} sie annimmt, seid ihr Freunde.`;
  }

  /** Removes a request that was just answered or withdrawn, so a redraw from the cache cannot show it again. */
  private forgetRequest(userId: string): void {
    if (this.requestsCache) this.requestsCache = { ...this.requestsCache, list: this.requestsCache.list.filter((x) => x.user_id !== userId) };
    this.app.dropFriendRequest(userId);
  }

  /** An open friend request: incoming (accept / decline) or sent by me (withdraw). */
  private requestCard(r: FriendRequest): HTMLElement {
    const app = this.app;
    const err = h('p', { class: 'error small', role: 'alert' });
    let busy = false;
    const run = async (b: HTMLButtonElement, task: () => Promise<void>, done: string, fallback: string) => {
      if (busy) return;
      busy = true;
      err.textContent = '';
      try {
        await working(b, task);
        this.forgetRequest(r.user_id);
        toast(done, 'freunde');
        this.rerender();
      } catch (e) {
        err.textContent = await errorMessage(e, fallback);
      } finally {
        busy = false;
      }
    };
    const accept = (b: HTMLButtonElement) =>
      run(
        b,
        async () => {
          await app.social!.acceptFriend(r.user_id);
          this.visits?.friendAdded(r.user_id);
          const ev: GameEvent[] = [];
          A.unlockFriend(app.g, ev);
          app.act(ev);
        },
        `Du und ${r.username} seid jetzt Freunde!`,
        'Annehmen fehlgeschlagen. Versuch es noch einmal.',
      );
    const decline = (b: HTMLButtonElement) => run(b, () => app.social!.declineFriend(r.user_id), `Anfrage von ${r.username} abgelehnt.`, 'Ablehnen fehlgeschlagen. Versuch es noch einmal.');
    const cancel = (b: HTMLButtonElement) => run(b, () => app.social!.cancelFriendRequest(r.user_id), `Anfrage an ${r.username} zurückgezogen.`, 'Zurückziehen fehlgeschlagen. Versuch es noch einmal.');
    const who = `${r.username} · ${r.pet_name}`;
    // not a friend yet: its profile can be looked at (like from the leaderboard)
    const look = async (b: HTMLButtonElement) => {
      if (busy) return;
      busy = true;
      err.textContent = '';
      try {
        let p: Profile | null = null;
        await working(b, async () => void (p = await app.social!.profile(r.user_id)));
        if (p) void this.showProfile(p, false);
        else err.textContent = `${r.username} hat gerade kein sichtbares Haustier.`;
      } catch (e) {
        err.textContent = await errorMessage(e, 'Profil konnte nicht geladen werden. Versuch es noch einmal.');
      } finally {
        busy = false;
      }
    };
    const act = (label: string, run: (b: HTMLButtonElement) => Promise<void>, cls: string, aria: string) => {
      const b = button(label, () => void run(b), { class: cls, 'aria-label': aria });
      return b;
    };
    const card = h(
      'article',
      { class: `postcard proposal request${r.incoming ? '' : ' sent'}` },
      h('span', { class: 'board-art' }, petSticker({ form: (PETS[r.form] ? r.form : 'egg') as FormId, hat: null, bg: null, senior: r.stage === 'senior' }, 2)),
      h(
        'div',
        { class: 'proposal-body' },
        h('strong', { text: r.username }),
        h('p', { class: 'small muted', text: `mit ${r.pet_name} · ${formatTime(r.created_at)}` }),
        r.incoming ? null : h('p', { class: 'small request-status', text: 'Wartet auf Antwort' }),
        err,
      ),
      r.incoming
        ? h(
            'div',
            { class: 'proposal-actions' },
            act('Ablehnen', decline, 'btn small ghost', `Anfrage von ${who} ablehnen`),
            act('Annehmen', accept, 'btn small primary', `Anfrage von ${who} annehmen`),
          )
        : h(
            'div',
            { class: 'proposal-actions' },
            act('Ansehen', look, 'btn small', `Profil von ${r.pet_name} (${r.username}) ansehen`),
            act('Zurückziehen', cancel, 'btn small ghost', `Anfrage an ${who} zurückziehen`),
          ),
    );
    // one that just came in or was just sent is pinned on visibly; the others hang there already
    const fresh = r.incoming || Date.now() - Date.parse(r.created_at) < 60_000;
    return this.pinOn(card, `request|${r.user_id}|${r.created_at}`, fresh);
  }

  /** Pins a card to the board: seen the first time only. */
  private pinOn(card: HTMLElement, key: string, fresh = true): HTMLElement {
    if (fresh && !this.pinned.has(key)) this.move(card, key, 'pinned');
    else this.goOn(card, key);
    this.pinned.add(key);
    return card;
  }

  private move(card: HTMLElement, key: string, cls: string, ms = 1200): void {
    this.moving.set(key, { cls, ms, t0: Date.now() });
    this.goOn(card, key);
  }

  /** A card made anew while it moves (the view was painted again) goes on where the old one was. */
  private goOn(card: HTMLElement, key: string): void {
    const m = this.moving.get(key);
    if (!m) return;
    const at = Date.now() - m.t0;
    if (at >= m.ms) {
      this.moving.delete(key);
      return;
    }
    card.style.setProperty('--at', `${-at}ms`);
    play(card, m.cls, m.ms - at);
  }

  private proposalCard(pr: Proposal): HTMLElement {
    const app = this.app;
    const err = h('p', { class: 'error small', role: 'alert' });
    const accept = async () => {
      if (acceptBtn.getAttribute('aria-busy') === 'true' || declineBtn.getAttribute('aria-busy') === 'true') return;
      err.textContent = '';
      const ok = await confirmDialog(
        `${pr.pet_name} heiraten?`,
        `${app.g.pet.name} und ${pr.pet_name} (von ${pr.username}): Beide Haustiere ziehen zusammen aus, und ihr bekommt beide ein Ei der nächsten Generation.`,
        'Annehmen',
      );
      if (!ok) return;
      try {
        const name = app.g.pet.name;
        if (!(await working(acceptBtn, () => app.acceptMarriage(pr.id)))) return;
        toast(`${name} hat geheiratet!`, 'ring');
        // the wedding is on the device
        this.visits?.showDevice();
        this.rerender();
      } catch (e) {
        err.textContent = await errorMessage(e, 'Annehmen fehlgeschlagen. Versuch es noch einmal.');
      }
    };
    const decline = async () => {
      if (acceptBtn.getAttribute('aria-busy') === 'true') return;
      err.textContent = '';
      try {
        if (!(await working(declineBtn, () => app.declineMarriage(pr.id)))) return;
        toast(`Antrag von ${pr.username} abgelehnt.`, 'ring');
        this.rerender();
      } catch (e) {
        err.textContent = await errorMessage(e, 'Ablehnen fehlgeschlagen. Versuch es noch einmal.');
      }
    };
    const declineBtn = button('Ablehnen', () => void decline(), { class: 'btn small ghost', 'aria-label': `Antrag von ${pr.username} ablehnen` });
    const acceptBtn = button('Annehmen', () => void accept(), { class: 'btn small primary', 'aria-label': `Antrag von ${pr.username} annehmen` });
    const card = h(
      'article',
      { class: 'postcard proposal' },
      h('span', { class: 'board-art' }, petSticker({ form: (PETS[pr.form] ? pr.form : 'egg') as FormId, hat: null, bg: null, senior: false }, 2)),
      h(
        'div',
        { class: 'proposal-body' },
        h('strong', { text: pr.pet_name }),
        h('p', { class: 'small muted', text: `von ${pr.username} · ${formatTime(pr.created_at)}` }),
        err,
      ),
      h('div', { class: 'proposal-actions' }, declineBtn, acceptBtn),
    );
    return this.pinOn(card, `proposal|${pr.id}`);
  }

  private async propose(f: Profile, msg: HTMLElement, b: HTMLButtonElement): Promise<void> {
    const app = this.app;
    const ok = await confirmDialog(
      'Heiratsantrag machen?',
      `${app.g.pet.name} fragt ${f.pet_name} (von ${f.username}). Nimmt ${f.username} an, ziehen beide Haustiere zusammen aus, und ihr bekommt beide ein Ei der nächsten Generation.`,
      'Antrag machen',
    );
    if (!ok) return;
    try {
      if (!(await working(b, () => app.proposeMarriage(f)))) return;
      // asked once is enough
      b.textContent = 'Antrag verschickt';
      b.disabled = true;
      b.closest('dialog')?.querySelector('h2')?.focus();
      msg.textContent = `Antrag verschickt! ${f.username} kann ihn im Bereich „Freunde“ annehmen.`;
      msg.className = 'small visit-msg ok';
    } catch (e) {
      msg.textContent = await errorMessage(e, 'Antrag fehlgeschlagen. Versuch es noch einmal.');
      msg.className = 'small visit-msg error';
    }
  }

  /** The profile of a pet (friends: with Besuchen, the duels; others: with a friend request). Looking is no visit. */
  private async showProfile(f: Profile, isFriend: boolean): Promise<void> {
    const app = this.app;
    if (!app.social || app.online.status !== 'active') return;
    // open requests between us decide the friend button (errors: the plain request button)
    const pending: Promise<FriendRequest | null> =
      isFriend || f.user_id === app.online.userId
        ? Promise.resolve(null)
        : app.social.friendRequests().then(
            (all) => all.find((r) => r.user_id === f.user_id) ?? null,
            () => null,
          );
    // a profile is no visit: going over is "Besuchen" (friends who are at home, see Visits.visit)
    const visits = isFriend ? this.visits : null;
    const mood = visits ? moodOf(f) : {};
    const mini = miniLcd(lookOf(f), 5, mood);
    if (visits && f.stage !== 'gone' && f.stage !== 'egg' && !f.daycare) {
      const state = mood.asleep ? 'schläft' : mood.sick ? 'ist krank' : mood.sad ? 'ist traurig' : 'ist munter';
      mini.el.querySelector('canvas')?.setAttribute('aria-label', `${f.pet_name} ${state}`);
    }
    const duels = h('dd', { text: '…' });
    if (visits)
      void visits.tally(f.user_id).then(
        (t) => (duels.textContent = t),
        () => (duels.textContent = '–'),
      );
    const hearts = (n: number, label: string) =>
      h(
        'div',
        { class: 'hearts', role: 'img', 'aria-label': `${label}: ${n} von 4` },
        h('span', { class: 'small muted', text: label }),
        h('span', { class: 'hearts-row' }, ...[0, 1, 2, 3].map((i) => h('span', { class: i < n ? 'heart on' : 'heart' }, icon('heart')))),
      );
    await modal<void>(
      (close) => {
        // the title takes the focus first: else a select would have it
        const title = h('h2', { text: f.pet_name, tabindex: -1, autofocus: true });
        const giftItems = GIFT_ITEMS.filter((i) => (app.g.inventory[i] ?? 0) > 0);
        const sel = h('select', { id: 'gift-item' }, ...giftItems.map((i) => h('option', { value: i, text: `${ITEM[i].name} (${app.g.inventory[i]})` })));
        const sticker = h('select', { id: 'gift-msg' }, ...STICKERS.map((s, i) => h('option', { value: String(i), text: s })));
        const msg = h('p', { role: 'status', class: 'small visit-msg' });
        const send = async () => {
          const item = sel.value;
          if (!item || !(app.g.inventory[item] > 0)) return;
          msg.textContent = '';
          try {
            if (!(await working(sendBtn, () => app.social!.sendGift(f.user_id, item, Number(sticker.value)), 'Packe ein …', 'Verschickt'))) return;
            app.act(A.giftSent(app.g, item, f.username));
            const picture = goods(item, 3);
            if (picture) void toss(picture, sendBtn, mini.el, { size: 48, lift: 40 });
            msg.textContent = `${ITEM[item].name} ist unterwegs zu ${f.pet_name}!`;
            msg.className = 'small visit-msg ok';
            const option = sel.querySelector(`option[value="${item}"]`)!;
            const left = app.g.inventory[item] ?? 0;
            if (left > 0) option.textContent = `${ITEM[item].name} (${left})`;
            else option.remove();
            // the last one is given away
            if (!sel.options.length) {
              sel.append(h('option', { value: '', text: 'Nichts mehr da' }));
              sel.disabled = sendBtn.disabled = true;
              title.focus();
            }
          } catch (e) {
            msg.textContent = await errorMessage(e, 'Das Geschenk ging nicht raus. Versuch es noch einmal.');
            msg.className = 'small visit-msg error';
          }
        };
        const sendBtn = button('Schicken', () => void send(), { class: 'btn primary' });
        const removeBtn = button('Freund entfernen', () => void remove(), { class: 'btn quiet danger' });
        const remove = async () => {
          if (removeBtn.getAttribute('aria-busy') === 'true' || !(await confirmDialog('Freund entfernen?', `${f.username} als Freund entfernen? Ihr seid dann beide keine Freunde mehr.`, 'Entfernen', true))) return;
          try {
            if (!(await working(removeBtn, () => app.social!.removeFriend(f.user_id)))) return;
            this.visits?.friendRemoved(f.user_id);
            if (this.friendsCache) this.friendsCache = { ...this.friendsCache, list: this.friendsCache.list.filter((x) => x.user_id !== f.user_id) };
            close();
            toast(`Du und ${f.username} seid keine Freunde mehr.`, 'freunde');
            this.rerender();
          } catch (e) {
            msg.textContent = await errorMessage(e, 'Entfernen fehlgeschlagen. Versuch es noch einmal.');
            msg.className = 'small visit-msg error';
          }
        };
        let asking = false;
        let theyAsked = false;
        const setAdd = (text: string, label: string, disabled: boolean) => {
          addBtn.textContent = text;
          addBtn.setAttribute('aria-label', label);
          addBtn.disabled = disabled;
        };
        const sentState = () => setAdd('Anfrage gesendet', `Anfrage gesendet an ${f.username}, wartet auf Antwort`, true);
        const addFriend = async () => {
          if (asking) return;
          asking = true;
          msg.textContent = '';
          try {
            if (theyAsked) {
              await working(addBtn, () => app.social!.acceptFriend(f.user_id));
              this.forgetRequest(f.user_id);
              this.visits?.friendAdded(f.user_id);
              const ev: GameEvent[] = [];
              A.unlockFriend(app.g, ev);
              app.act(ev);
              msg.textContent = `Du und ${f.username} seid jetzt Freunde!`;
              setAdd('Ihr seid Freunde', `Ihr seid Freunde, du und ${f.username}`, true);
            } else {
              let result: AddFriendResult = 'requested';
              await working(addBtn, async () => void (result = await app.social!.addFriend(f.username)), 'Sende …');
              msg.textContent = this.friendResult(result, f.username);
              if (result === 'requested' || result === 'pending') {
                this.requestsCache = null;
                sentState();
              } else {
                if (result === 'accepted') this.forgetRequest(f.user_id);
                this.visits?.friendAdded(f.user_id);
                setAdd('Ihr seid Freunde', `Ihr seid Freunde, du und ${f.username}`, true);
              }
            }
            msg.className = 'small visit-msg ok';
            // the "Freunde" view and the badge follow (silently: errors change nothing here)
            void app.social!.friendRequests().then((all) => app.setFriendRequests(all, false), () => {});
            if (this.view === 'freunde') this.render();
          } catch (e) {
            msg.textContent = await errorMessage(e, theyAsked ? 'Annehmen fehlgeschlagen. Versuch es noch einmal.' : 'Die Anfrage kam nicht durch. Versuch es noch einmal.');
            msg.className = 'small visit-msg error';
          } finally {
            asking = false;
          }
        };
        const addBtn = button('Freundschaftsanfrage', () => void addFriend(), { class: 'btn primary', 'aria-label': `Freundschaftsanfrage an ${f.username} senden` });
        void pending.then((r) => {
          if (!r || asking || addBtn.disabled) return;
          if (r.incoming) {
            theyAsked = true;
            setAdd('Anfrage annehmen', `Anfrage annehmen von ${f.username}`, false);
          } else sentState();
        });
        const own = f.user_id === app.online.userId;
        const alive = f.stage !== 'gone' && f.stage !== 'egg';
        const marryWhy = own ? null : app.marriageCheck(f);
        const marryBtn = button('Heiratsantrag', () => void this.propose(f, msg, marryBtn), { class: 'btn', disabled: !!marryWhy, 'aria-describedby': marryWhy ? 'marry-why' : undefined });
        const marry = own
          ? null
          : h(
              'div',
              { class: 'marry' },
              marryBtn,
              marryWhy ? h('p', { class: 'small muted', id: 'marry-why', text: marryWhy }) : null,
            );
        return [
          title,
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
              visits ? stateChips(f) : petChips(f),
              h(
                'dl',
                { class: 'facts' },
                h('div', {}, h('dt', { text: 'Alter' }), h('dd', { text: petAge(f.age_min) })),
                h('div', {}, h('dt', { text: 'Lexikon' }), h('dd', { text: `${f.lexicon}/${FORM_IDS.length}` })),
                h('div', {}, h('dt', { text: 'Erfolge' }), h('dd', { text: String(f.achievements) })),
                h('div', {}, h('dt', { text: 'Zuletzt' }), h('dd', { text: formatTime(f.updated_at) })),
                visits && !own ? h('div', { class: 'duels' }, h('dt', { text: 'Duelle' }), duels) : null,
              ),
            ),
          ),
          !own && giftItems.length
            ? h(
                'div',
                { class: 'gift' },
                h('h3', { text: 'Geschenk schicken' }),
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
          !own && isFriend ? h('p', { class: 'visit-more' }, removeBtn) : null,
          h(
            'div',
            { class: 'toolbar' },
            // answers and reasons stand with the buttons: these are always in sight
            msg,
            visits && !own && visits.at !== f.user_id ? this.visitOffNote(f, visits, 'profile-visit-off') : null,
            button('Schließen', () => close(), { class: own ? 'btn primary' : 'btn' }),
            !own && !isFriend ? addBtn : null,
            // from the profile over to the friend's room (the profile itself is no visit)
            visits && !own
              ? visits.at === f.user_id
                ? button('Zum Gerät', () => (close(), visits.showDevice()), { class: 'btn primary', 'aria-label': `Zum Gerät – du bist bei ${f.username}` })
                : this.visitButton(f, visits, 'btn primary', 'profile-visit-off', () => (close(), visits.visit(f)))
              : null,
          ),
        ];
      },
      { label: `Profil von ${f.pet_name}`, onCancel: undefined, wide: true },
    );
    mini.stop();
  }

  private rangliste(): Node[] {
    const app = this.app;
    const status = app.online.status;
    // profiles need a confirmed account: only then the rows are buttons
    const canVisit = status === 'active';
    const out: Node[] = [];
    if (status === 'unconfigured') return [...out, h('div', { class: 'board-login' }, this.accountBox())];
    if (status === 'signedOut') {
      // the account may still be checked right after the start: a found session re-renders this view (onChange)
      const slot = h('div', { class: 'board-login' }, h('p', { class: 'muted loading', role: 'status', text: 'Lade …' }));
      const token = this.req;
      // also when the account check failed: then nobody is signed in either
      void kontoReady
        .catch(() => undefined)
        .then(() => {
          if (token !== this.req || !slot.isConnected || this.app.online.status !== 'signedOut' || currentUser()) return;
          slot.replaceChildren(h('p', { class: 'board-login-lead', text: 'Melde dich an, um die Bestenliste zu sehen.' }), this.accountBox());
        });
      return [...out, slot];
    }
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
    const cacheKey = `${app.online.userId ?? ''}|${this.board}`;
    const table = h('div', { class: 'board-wrap' }, h('p', { class: 'sr-only', role: 'status', text: 'Lade Bestenliste …' }), blankBoard());
    out.push(table);
    if (!canVisit) {
      out.push(h('p', { class: 'small muted board-note', text: 'Mit einem bestätigten Konto erscheint auch dein Haustier hier, und du kannst dir die Profile der anderen ansehen.' }), this.accountBox());
    }
    const board = this.board;
    const token = this.req;
    const showBoard = (rows: Profile[]) => {
      if (!rows.length) {
        table.replaceChildren(empty('Noch niemand hier – sei die oder der Erste!'));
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
          h('span', { class: 'board-art' }, petSticker({ form: (PETS[r.form] ? r.form : 'egg') as FormId, hat: r.hat, bg: null, senior: false }, 2)),
          h('span', { class: 'who' }, h('strong', { text: r.pet_name }), h('span', { class: 'small muted', text: r.username }), me ? h('span', { class: 'me-chip', text: 'Du' }) : null),
          h('span', { class: 'val', text: value(r) }),
        );
        if (me) li.setAttribute('aria-current', 'true');
        if (canVisit && !me) {
          li.tabIndex = 0;
          li.setAttribute('role', 'button');
          li.setAttribute('aria-label', `Platz ${i + 1}: ${r.pet_name} von ${r.username}, ${value(r)} – Profil ansehen`);
          li.title = 'Profil ansehen';
          const go = () => void this.showProfile(r, false);
          li.addEventListener('click', go);
          li.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), go()));
        }
        ol.append(li);
      });
      table.replaceChildren(ol);
      if (canVisit && !rows.some((r) => r.user_id === app.online.userId)) table.append(this.ownRow(board, rows.length));
    };
    const cached = this.boardCache.get(cacheKey);
    if (cached) showBoard(cached);
    void (async () => {
      try {
        if (!app.social || !(canVisit || (await readSession()))) throw new Error('no session');
        const rows = await app.social.leaderboard(board);
        this.boardCache.set(cacheKey, rows);
        if (token !== this.req || JSON.stringify(rows) === JSON.stringify(cached)) return;
        const focused = table.contains(document.activeElement);
        showBoard(rows);
        if (focused) this.focusTitle();
      } catch (e) {
        const text = await errorMessage(e, 'Die Bestenliste ist gerade nicht erreichbar.');
        // the list loaded before stays
        if (token === this.req && !cached) table.replaceChildren(this.failed(text, 'board'));
      }
    })();
    return out;
  }

  /** Not among the best: the own pet under the list, with its number. */
  private ownRow(board: Board, rows: number): HTMLElement {
    const g = this.app.g;
    const p = g.pet;
    const value = board === 'age_min' ? petAge(p.ageMin) : board === 'generation' ? `Gen. ${p.generation}` : board === 'lexicon' ? `${g.lexicon.length}/${FORM_IDS.length}` : g.coins.toLocaleString('de-DE');
    const why = !g.settings.listed ? 'verborgen (Optionen)' : rows < BOARD_ROWS ? 'erscheint hier bald' : `noch nicht unter den ersten ${BOARD_ROWS}`;
    return h(
      'div',
      { class: 'board-own' },
      h('span', { class: 'board-art' }, petSticker({ form: p.form, hat: g.hat, bg: null, senior: false }, 2)),
      h('span', { class: 'who' }, h('strong', { text: p.name }), h('span', { class: 'me-chip', text: 'Du' }), h('span', { class: 'small muted', text: why })),
      h('span', { class: 'val', text: value }),
    );
  }

  private optionen(): Node[] {
    const app = this.app;
    const g = app.g;
    const out: Node[] = [];
    const group = (title: string, ...children: (Node | null)[]) =>
      h('section', { class: 'opt-group' }, h('h3', { text: title }), h('div', { class: 'opt-body' }, ...children.filter((c): c is Node => !!c)));

    // name
    const name = h('input', { type: 'text', id: 'opt-name', value: g.pet.name, maxlength: 16, autocomplete: 'off', 'aria-describedby': 'opt-name-help' });
    const nameMsg = h('p', { class: 'small muted', role: 'status', id: 'opt-name-help', text: 'Der Name braucht 3 bis 16 Zeichen: Buchstaben, Ziffern, Leerzeichen, _ oder -.' });
    const rename = () => {
      const err = A.rename(app.g, name.value);
      answer(nameMsg, err ?? `Gespeichert: ${app.g.pet.name}.`, !err);
      if (!err) {
        app.act([]);
        void app.publish(true);
        flashDone(renameBtn);
      }
    };
    const renameBtn = button('Umbenennen', rename);
    name.addEventListener('keydown', (e) => e.key === 'Enter' && rename());
    out.push(
      group(
        'Haustier',
        h('label', { for: 'opt-name', class: 'small muted', text: 'Name' }),
        h('div', { class: 'field-row' }, name, renameBtn),
        nameMsg,
      ),
    );

    // shell colour
    const current = getShell();
    const pickShell = (id: string) => {
      if (id === getShell()) return;
      // the wall is painted over (nav.css), the class has to be there before the colour changes
      play(document.documentElement, 'repaint', 600);
      setShell(id);
      sfx.toggle();
      const b = swatches.querySelector<HTMLElement>(`[data-shell="${id}"]`)!;
      b.focus({ preventScroll: true });
      play(b.firstElementChild!, 'swing', 900);
    };
    const swatches = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Gehäusefarbe' });
    SHELLS.forEach((s) => {
      const on = s.id === current;
      const b = h(
        'button',
        { type: 'button', role: 'radio', class: 'swatch', 'aria-checked': String(on), tabindex: on ? 0 : -1, 'data-shell': s.id, 'data-focus': `shell-${s.id}`, title: s.name },
        h('span', { class: 'swatch-dev', 'aria-hidden': 'true' }, h('span', { class: 'swatch-lcd' }), h('span', { class: 'swatch-keys' }, h('i'), h('i'), h('i'))),
        h('span', { class: 'swatch-name', text: s.name }),
      );
      b.addEventListener('click', () => pickShell(s.id));
      swatches.append(b);
    });
    radioKeys(swatches, (i) => pickShell(SHELLS[i].id));
    out.push(group('Gehäuse', swatches, h('p', { class: 'small muted', text: 'Gilt nur in diesem Browser.' })));

    // day or night in the room: also changed by tapping the lamp, so it is painted from time.ts
    const times: [TimeChoice, string][] = [
      ['auto', 'Automatisch'],
      ['day', 'Tag'],
      ['night', 'Nacht'],
    ];
    const windows = h('div', { class: 'daytimes', role: 'radiogroup', 'aria-label': 'Zimmer' });
    const pickTime = (c: TimeChoice) => {
      if (c !== getTimeChoice()) sfx.lamp();
      const b = windows.querySelector<HTMLElement>(`[data-choice="${c}"]`)!;
      setTime(c);
      b.focus({ preventScroll: true });
    };
    for (const [c, label] of times) {
      const b = h('button', { type: 'button', role: 'radio', class: 'daytime', 'data-choice': c, 'data-focus': `time-${c}` }, h('span', { class: 'daytime-pane', 'aria-hidden': 'true' }, h('span', { class: 'daytime-sun' }), h('span', { class: 'daytime-moon' })), h('span', { text: label }));
      b.addEventListener('click', () => pickTime(c));
      windows.append(b);
    }
    radioKeys(windows, (i) => pickTime(times[i][0]));
    const timeNote = h('p', { class: 'small muted time-note' });
    out.push(group('Zimmer', windows, timeNote));
    this.paintTime(windows, timeNote);

    // toggles: `on` returns an error if it did not work (then the switch goes back, and the help says why)
    const toggle = (label: string, checked: boolean, on: (v: boolean) => string | void | Promise<string | void>, help: string) => {
      const id = `opt-${label.replace(/\W/g, '')}`;
      const box = h('input', { type: 'checkbox', role: 'switch', id, checked, class: 'switch', 'aria-describedby': `${id}-help` });
      const state = h('span', { class: 'check-state', 'aria-hidden': 'true', text: checked ? 'An' : 'Aus' });
      const note = h('span', { class: 'small muted check-help', id: `${id}-help`, role: 'status', text: help });
      const paint = () => (state.textContent = box.checked ? 'An' : 'Aus');
      box.addEventListener('change', async () => {
        paint();
        const want = box.checked;
        const error = await on(want);
        if (error) {
          box.checked = !want;
          paint();
          answer(note, error, false);
        } else {
          sfx.toggle();
          if (note.classList.contains('error')) {
            note.className = 'small muted check-help';
            note.textContent = help;
          }
        }
      });
      // the whole row is the label: a big touch target
      return h('label', { class: 'check', for: id }, h('span', { class: 'check-text' }, h('span', { class: 'check-label', text: label }), note), h('span', { class: 'check-switch' }, state, box));
    };
    const notify = toggle(
      'Benachrichtigungen',
      app.push.on,
      async (v) => {
        if (!v) return app.push.disable();
        // (called right in the tap, see Push.enable)
        const answer = await app.push.enable();
        if (answer === 'denied') return PUSH_HINT.blocked;
        if (answer !== 'granted') return 'Benachrichtigungen wurden nicht erlaubt.';
        app.showNotification(`Benachrichtigungen sind an. ${hatched(app.g.pet) ? app.g.pet.name : 'Dein Haustier'} meldet sich hier.`);
      },
      '',
    );
    notify.classList.add('opt-notify');
    this.paintNotify(notify);
    const installBtn = h('div', { class: 'toolbar opt-install' }, button('App installieren', () => void install(), { 'data-focus': 'install' }));
    this.paintInstall(installBtn);
    out.push(
      group(
        'Einstellungen',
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
        notify,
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
        installBtn,
      ),
    );

    // daycare
    if (hatched(g.pet)) {
      out.push(
        group(
          'Tagesstätte',
          h('p', { class: 'small muted', text: 'Keine Zeit, z. B. im Urlaub? In der Tagesstätte steht die Zeit für dein Haustier still: es wird nicht hungrig, aber auch nicht älter.' }),
          h(
            'div',
            { class: 'toolbar' },
            button(g.daycare ? 'Abholen' : 'In die Tagesstätte bringen', () => {
              app.act(A.setDaycare(app.g, !app.g.daycare));
              this.render();
            }, { class: g.daycare ? 'btn primary' : 'btn', 'data-focus': 'daycare' }),
          ),
        ),
      );
    }

    // backup
    const file = h('input', { type: 'file', accept: 'application/json,.json', class: 'sr-only', id: 'import-file', tabindex: -1 });
    const say = (text: string, ok: boolean) => {
      // (a loaded save repaints the options: the message belongs to what is shown now)
      const msg = this.body.querySelector<HTMLElement>('.backup-said');
      if (!msg) return;
      answer(msg, text, ok);
    };
    file.addEventListener('change', async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      let game: Game | null = null;
      try {
        game = normalize(JSON.parse(await f.text()), Date.now());
      } catch {
        /* no JSON: same answer as a file without a pet */
      }
      if (!game) {
        say(`„${f.name}“ ist kein gültiger Spielstand. Dein Haustier ist unverändert.`, false);
        return;
      }
      if (!(await confirmDialog('Spielstand laden?', `${game.pet.name} (Generation ${game.pet.generation}) ersetzt dein aktuelles Haustier.`, 'Laden', true))) return;
      if (this.replaceGame(game)) say(`Geladen: ${game.pet.name}, Generation ${game.pet.generation}.`, true);
      else say('Gerade wird dein Konto geprüft. Versuch es gleich noch einmal.', false);
    });
    out.push(
      group(
        'Sicherung',
        h('p', { class: 'small muted backup-said', role: 'status', text: 'Lade deinen Spielstand als Datei herunter, um ihn aufzuheben oder in einen anderen Browser mitzunehmen.' }),
        h(
          'div',
          { class: 'toolbar wrap' },
          button(
            'Herunterladen',
            (e) => {
              const name = `pixelpet-${app.g.pet.name}.json`;
              try {
                const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(app.g)], { type: 'application/json' })), download: name });
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 1000);
              } catch {
                say('Die Datei ließ sich hier nicht speichern. Versuch es in einem anderen Browser.', false);
                return;
              }
              flashDone(e.currentTarget as HTMLElement);
              say(`Die Datei „${name}“ liegt bei deinen Downloads.`, true);
            },
            { 'data-focus': 'save-file' },
          ),
          button('Datei laden …', () => file.click(), { 'data-focus': 'load-file' }),
          file,
        ),
      ),
    );
    out.push(group('Konto', this.accountBox()));
    out.push(
      group(
        'Rechtliches',
        h(
          'div',
          { class: 'toolbar wrap' },
          h('a', { class: 'btn', href: 'https://yezun.de/konto/#/datenschutz', text: 'Datenschutzerklärung' }),
          h('a', { class: 'btn', href: 'https://yezun.de/konto/#/nutzungsbedingungen', text: 'Nutzungsbedingungen' }),
        ),
      ),
    );
    // far away from everything harmless
    const over = group(
      'Neu anfangen',
      h('p', { class: 'small muted', text: 'Löscht Haustier, Münzen, Lexikon und Erfolge. Lade vorher lieber deinen Spielstand herunter.' }),
      button(
        'Ganz neu anfangen',
        async () => {
          if (!(await confirmDialog('Ganz neu anfangen?', 'Haustier, Münzen, Lexikon und Erfolge werden gelöscht. Das lässt sich nicht rückgängig machen.', 'Alles löschen', true))) return;
          this.replaceGame(newGame(Date.now()));
        },
        { class: 'btn danger' },
      ),
    );
    over.classList.add('opt-danger');
    out.push(over);
    return out;
  }

  /** Another save takes over: nothing in it is "new", and the options show its name and settings. */
  private replaceGame(game: Game): boolean {
    this.app.sync.replace(game);
    if (this.app.g !== game) return false;
    if (this.seenOwner !== null) seeAll(this.seenOwner, game);
    this.countNews();
    if (this.view === 'optionen') this.render();
    return true;
  }

  /** The switch for notifications: what this device really does now (permission, account and network change by themselves). */
  private paintNotify(row = this.body.querySelector<HTMLElement>('.opt-notify')): void {
    if (!row) return;
    const { on, status } = this.app.push;
    const box = row.querySelector('input')!;
    box.checked = on;
    // nothing to switch here
    box.disabled = status === 'install' || status === 'old-ios' || status === 'unsupported';
    row.querySelector('.check-state')!.textContent = on ? 'An' : 'Aus';
    const note = row.querySelector<HTMLElement>('.check-help')!;
    if (note.textContent === PUSH_HINT[status]) return;
    note.className = 'small muted check-help';
    note.textContent = PUSH_HINT[status];
  }

  private paintInstall(row = this.body.querySelector<HTMLElement>('.opt-install')): void {
    if (row) row.hidden = !canInstall();
  }

  /** The chosen window in the options, and what "Automatisch" means right now. */
  private paintTime(windows = this.body.querySelector<HTMLElement>('.daytimes'), note = this.body.querySelector<HTMLElement>('.time-note')): void {
    if (!windows || !note) return;
    const c = getTimeChoice();
    markRadio(windows, 'data-choice', c);
    const now = getTime() === 'night' ? 'Nacht' : 'Tag';
    note.textContent = c === 'auto' ? `Richtet sich nach deinem Gerät: gerade ${now}. Ein Tipp auf die Lampe im Zimmer schaltet um.` : `Im Zimmer bleibt es ${now}. Ein Tipp auf die Lampe im Zimmer schaltet um.`;
  }
}

// ---------- helpers ----------

/** Moves the mark in a group of role=radio buttons without rebuilding it (`attr` holds each button's value). */
function markRadio(root: HTMLElement, attr: string, value: string): void {
  for (const r of root.querySelectorAll<HTMLElement>(`[role="radio"][${attr}]`)) {
    const on = r.getAttribute(attr) === value;
    r.setAttribute('aria-checked', String(on));
    r.tabIndex = on ? 0 : -1;
  }
}

/** A short help text turns into the answer to what was just done; it keeps its height, so nothing below it moves. */
function answer(note: HTMLElement, text: string, ok: boolean): void {
  note.style.minHeight = `${note.offsetHeight}px`;
  note.textContent = text;
  note.classList.remove('muted', 'ok', 'error');
  note.classList.add(ok ? 'ok' : 'error');
}

/** What is done with the things a pet can have on: a hat is worn, a background hangs. */
type Wearable = 'hat' | 'bg';
const WEAR: Record<Wearable, { on: string; off: string; worn: string }> = {
  hat: { on: 'Anziehen', off: 'Ablegen', worn: 'angezogen' },
  bg: { on: 'Aufhängen', off: 'Abhängen', worn: 'aufgehängt' },
};

/** Classes of running animations (motion.ts, play): they belong to the element, not to the content. */
const RUNNING = ['swing', 'tick', 'stick', 'no'];

/**
 * Brings the children of `el` to the state of `next` and keeps every element that stays the same thing (same place,
 * same tag, same button, same picture), so that hover, focus, pressed buttons and running animations are not disturbed.
 * For views whose handlers only depend on `data-focus`, not on the state they were made in.
 */
function patchChildren(el: Element, next: Node[]): void {
  const old = [...el.childNodes];
  next.forEach((b, i) => {
    const a = old[i];
    if (!a) el.append(b);
    else if (a instanceof Element && b instanceof Element && sameThing(a, b)) {
      if (a.tagName !== 'CANVAS') patchElement(a, b);
    } else if (a instanceof Text && b instanceof Text) {
      if (a.data !== b.data) a.data = b.data;
    } else a.replaceWith(b);
  });
  for (const a of old.slice(next.length)) a.remove();
}
function sameThing(a: Element, b: Element): boolean {
  const key = (e: Element) => [e.tagName, e.classList[0], ...['data-focus', 'data-item', 'data-pic'].map((k) => e.getAttribute(k))].join('|');
  return key(a) === key(b);
}
function patchElement(a: Element, b: Element): void {
  const running = RUNNING.filter((c) => a.classList.contains(c));
  b.classList.add(...running);
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name) && !(name === 'style' && running.length)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  patchChildren(a, [...b.childNodes]);
}

/** A button that has just done its work shows a check for a moment. */
function flashDone(b: HTMLElement): void {
  b.classList.add('done');
  setTimeout(() => b.classList.remove('done'), DONE_MS);
}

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

const missingText = (n: number): string => (n === 1 ? '1 Münze fehlt' : `${n.toLocaleString('de-DE')} Münzen fehlen`);

function price(n: number): HTMLElement {
  return h('span', { class: 'tag price', role: 'img', 'aria-label': `${n} Münzen` }, coinMark(), h('span', { text: n.toLocaleString('de-DE') }));
}

/** Sweet food counts as a snack (same rule as actions.feed). */
const isSweet = (item: Item): boolean => (item.happy ?? 0) > (item.hunger ?? 0);

/** What a food does, from the item data (Hunger +15, Laune +5, …), plus "Süß" and the soup's effect. */
function foodFacts(item: Item): HTMLElement {
  const chips: [string, string][] = [];
  const add = (v: number | undefined, label: string, unit = '') => {
    if (v) chips.push([`${label} ${v > 0 ? '+' : '−'}${Math.abs(v)}${unit}`, '']);
  };
  add(item.hunger, 'Hunger');
  add(item.happy, 'Laune');
  add(item.health, 'Gesundheit');
  add(item.weight, 'Gewicht', '\u00a0g');
  if (isSweet(item)) chips.push(['Süß', 'warn']);
  if (item.id === 'suppe') chips.push(['Hilft bei Krankheit', 'okay']);
  return h('ul', { class: 'food-fx', 'aria-label': 'Wirkung' }, ...chips.map(([t, c]) => h('li', { class: c || null, text: t })));
}

/** "8 von 13 Formen entdeckt": the big number of a collection. */
function count(n: number, max: number, word: string): HTMLElement {
  return h('p', { class: 'count' }, h('strong', { text: String(n) }), ` von ${max} ${word}`);
}

function empty(text: string, action?: () => void, actionLabel?: string, motif?: EmptyMotif): HTMLElement {
  return h('div', { class: 'empty' }, motif ? emptyMotif(motif) : null, h('p', { text }), action && actionLabel ? button(actionLabel, action, { class: 'btn' }) : null);
}

/** The best this many are on a board (Social.leaderboard). */
const BOARD_ROWS = 25;

/** A card whose content is still on its way: screen, lines and button as empty places. */
function blankCard(kind: 'friend' | 'proposal'): HTMLElement {
  const line = (w: number) => h('span', { class: 'blank-line', style: `width:${w}%` });
  return h(
    'article',
    { class: `postcard ${kind} blank`, 'aria-hidden': 'true' },
    kind === 'friend' ? h('div', { class: 'mini-screen' }) : h('span', { class: 'board-art' }),
    h('div', { class: `${kind}-body` }, line(55), line(85), line(40)),
    h('div', { class: `${kind}-actions` }, h('span', { class: 'blank-btn' })),
  );
}

/** The empty score sheet: places without names. */
function blankBoard(): HTMLElement {
  return h(
    'ol',
    { class: 'board blank', 'aria-hidden': 'true' },
    ...Array.from({ length: 10 }, (_, i) =>
      h(
        'li',
        { class: i < 3 ? `top top${i + 1}` : '' },
        h('span', { class: 'rank', text: String(i + 1) }),
        h('span', { class: 'blank-pet' }),
        h('span', { class: 'who' }, h('span', { class: 'blank-line', style: `width:${62 - ((i * 17) % 30)}%` })),
        h('span', { class: 'blank-line val' }),
      ),
    ),
  );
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

/** Only what the screen cannot show (asleep, sick and sad are on the pet's screen): gone, daycare. */
function stateChips(f: Profile): HTMLElement {
  const chips = h('div', { class: 'chips' });
  if (f.stage === 'gone') chips.append(h('span', { class: 'chip-s muted', text: 'bei den Sternen' }));
  else if (f.daycare) chips.append(h('span', { class: 'chip-s muted', text: 'in der Tagesstätte' }));
  return chips;
}

/** Whole-number scales of the coloured pictures (crisp pixels). */
const STICKER_SCALE = 4;
const ITEM_SCALE = 8;

/** A duration after "nach", "in", "innerhalb von" (dative): "15 Minuten", "einer Stunde", "3 Stunden". */
function durDat(min: number): string {
  if (min % HOUR) return min === 1 ? 'einer Minute' : `${min} Minuten`;
  const n = min / HOUR;
  return n === 1 ? 'einer Stunde' : `${n} Stunden`;
}

/** A repetition: "jede Stunde", "alle 3 Stunden", "alle 90 Minuten". */
function durEvery(min: number): string {
  if (min % HOUR) return `alle ${min} Minuten`;
  const n = min / HOUR;
  return n === 1 ? 'jede Stunde' : `alle ${n} Stunden`;
}

/** A duration as a plain fact: "2 Minuten", "1 Stunde", "1 Tag", "3 Tage". */
function durNom(min: number): string {
  if (min % DAY === 0) return min === DAY ? '1 Tag' : `${min / DAY} Tage`;
  if (min % HOUR === 0) return min === HOUR ? '1 Stunde' : `${min / HOUR} Stunden`;
  return min === 1 ? '1 Minute' : `${min} Minuten`;
}

/** The slow start after waking up (MORNING_MIN), e.g. "in den ersten 3 Stunden". */
function morningText(): string {
  if (MORNING_MIN === HOUR) return 'in der ersten Stunde';
  return MORNING_MIN % HOUR ? `in den ersten ${MORNING_MIN} Minuten` : `in den ersten ${MORNING_MIN / HOUR} Stunden`;
}

/** Secret forms: their care hint gives the secret away, so it stays hidden until the form is discovered. */
const isSecret = (f: FormId): boolean => FORMS[f].hint.startsWith('Geheim');

/** For narrow columns: no line break between a number and its unit, but one inside the longest word. */
const tight = (t: string): string => t.replace('Freundschaftsstufe', 'Freundschafts\u00adstufe').replace(/(\d) (?=(?:g|%|Uhr|Münzen|Minuten|Stunden|Tage|Jahre)(?![a-zäöüß]))/g, '$1\u00a0');

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** A form to show in previews: the own pet, or the baby while still an egg. */
function previewForm(g: Game): FormId {
  const f = g.pet.form;
  return g.pet.stage === 'egg' || g.pet.stage === 'gone' ? ('pip' in PETS ? 'pip' : f) : f;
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

/** Tiny DOM helpers. User data only ever goes through textContent (shared origin: no innerHTML with user data). */
import { icon, type IconName } from './icons.ts';
import { calm } from './motion.ts';

type Child = Node | string | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener> & { text?: string };

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'text') el.textContent = String(v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  append(el, ...children);
  return el;
}

export function append(el: Element, ...children: Child[]): void {
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
}

export function button(label: string | Node, onClick: (e: MouseEvent) => void, attrs: Attrs = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'btn', ...attrs });
  b.append(label);
  b.addEventListener('click', onClick);
  return b;
}

/**
 * Runs what a button asks of the network: the button says so (`busy`, a second tap does nothing), then briefly that it
 * worked (`done`). It keeps its width and the focus. On an error it is ready for another try and the error is thrown on.
 * False: it was busy already, nothing was started.
 */
export async function working(b: HTMLButtonElement, task: () => Promise<void>, busy = 'Moment …', done = ''): Promise<boolean> {
  if (b.getAttribute('aria-busy') === 'true') return false;
  const label = b.textContent;
  b.style.minWidth = `${b.offsetWidth}px`;
  b.classList.remove('done');
  b.classList.add('busy');
  b.setAttribute('aria-busy', 'true');
  b.setAttribute('aria-disabled', 'true');
  b.textContent = busy;
  const ready = () => {
    b.textContent = label;
    b.style.minWidth = '';
  };
  try {
    await task();
  } catch (e) {
    ready();
    throw e;
  } finally {
    b.classList.remove('busy');
    b.removeAttribute('aria-busy');
    b.removeAttribute('aria-disabled');
  }
  if (!done) ready();
  else {
    b.textContent = done;
    b.classList.add('done');
    setTimeout(() => {
      // sent again meanwhile, or the button says something else now
      if (!b.classList.contains('done') || b.textContent !== done) return;
      b.classList.remove('done');
      ready();
    }, 1600);
  }
  return true;
}

/** Was the last input a key (not a pointer)? Then focus moved by script shows its ring (see Panel.focusTitle). */
let keyboard = false;
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', () => (keyboard = true), true);
  window.addEventListener('pointerdown', () => (keyboard = false), true);
}
export const keyboardInput = (): boolean => keyboard;

type Sink = (msg: string, ico: IconName, error: boolean) => void;
let sink: Sink | null = null;
const pending: Parameters<Sink>[] = [];

/** Where short messages go (the message line under the device); messages sent before are delivered then. */
export function setMessageSink(fn: Sink): void {
  sink = fn;
  for (const args of pending.splice(0)) fn(...args);
}

/** A short message in the message line under the device. The icon is picked from the text unless given; errors stay longer. */
export function toast(msg: string, kind?: IconName, opts: { error?: boolean } = {}): void {
  const error = opts.error ?? /nicht möglich|nicht erlaubt|fehlgeschlagen|Fehler|ungültig|kein gültig|konnte nicht|nicht geladen|nicht gespeichert/i.test(msg);
  const ico: IconName = kind ?? (error ? 'alert' : /schenkt dir/.test(msg) ? 'gift' : /Heiratsantr/.test(msg) ? 'ring' : /zu Besuch|Besuche!/.test(msg) ? 'freunde' : /Münze/.test(msg) ? 'coin' : /Erfolg|geschafft/i.test(msg) ? 'star' : 'check');
  if (sink) sink(msg, ico, error);
  else pending.push([msg, ico, error]);
}

let dialogSeq = 0;
/** Cancel functions of the open dialogs that may be cancelled. */
const cancels = new Set<() => void>();
let focusFallback: (() => void) | null = null;

/** Cancel every open dialog (navigation away from the page it belongs to). Dialogs that need a choice stay. */
export function closeDialogs(): void {
  for (const c of [...cancels]) c();
}

/** Where the focus goes when a dialog closes and the element that opened it is gone or hidden. */
export function setFocusFallback(fn: () => void): void {
  focusFallback = fn;
}

/**
 * A closing dialog goes away as a mere picture (nothing in it can be reached, no ids): the dialog itself is over, nobody
 * waits for this. The picture starts exactly as the dialog looks now (also half way in, scrolled) and leaves over the
 * lower edge of the page, in the top layer: above a dialog that stays open, below one that opens next.
 * Called before the dialog closes; returns the second half, for afterwards.
 */
function leave(dlg: HTMLElement): () => void {
  if (calm() || document.hidden) return () => dlg.remove();
  const at = getComputedStyle(dlg).transform;
  const shaded = getComputedStyle(dlg, '::backdrop').opacity;
  const body = dlg.firstElementChild!;
  const scroll = body.scrollTop;
  return () => {
    for (const el of dlg.querySelectorAll('[id]')) el.removeAttribute('id');
    const shade = h('div', { class: 'dialog-shade' });
    const out = h('div', { class: 'dialog-out', 'aria-hidden': 'true', inert: true, popover: 'manual' }, shade, dlg);
    document.body.append(out);
    out.showPopover?.();
    body.scrollTop = scroll;
    const timing: KeyframeAnimationOptions = { duration: 220, fill: 'forwards' };
    shade.animate([{ opacity: shaded }, { opacity: 0 }], timing);
    // far enough for the strip of tape on top
    const way = window.innerHeight - dlg.offsetTop + 20;
    const gone = () => out.remove();
    dlg.animate([{ transform: at }, { transform: `translateY(${way}px)` }], { ...timing, easing: 'cubic-bezier(0.5, 0, 0.9, 0.6)' }).finished.then(gone, gone);
  };
}

/** Phones: the on-screen keyboard covers the lower part of the page; `--kb` is how much (the dialog stays above it). */
function aboveKeyboard(dlg: HTMLElement): () => void {
  const vv = window.visualViewport;
  if (!vv) return () => undefined;
  const fit = () => {
    const covered = vv.scale > 1.01 ? 0 : Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    dlg.style.setProperty('--kb', `${covered}px`);
    if (covered && dlg.contains(document.activeElement)) document.activeElement?.scrollIntoView({ block: 'nearest' });
  };
  fit();
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
  return () => {
    vv.removeEventListener('resize', fit);
    vv.removeEventListener('scroll', fit);
  };
}

/** A modal dialog; resolves with the value passed to close(). */
export function modal<T>(
  build: (close: (v: T) => void) => (Node | null | false)[],
  opts: { label: string; onCancel: T; wide?: boolean; /** No close button, Escape or backdrop: only an explicit choice closes it. */ explicit?: boolean },
): Promise<T> {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: opts.wide ? 'dialog wide' : 'dialog' });
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let done = false;
    let keyboardOff = () => {};
    const cancel = () => close(opts.onCancel);
    const close = (v: T) => {
      if (done) return;
      done = true;
      cancels.delete(cancel);
      keyboardOff();
      const away = leave(dlg);
      dlg.close();
      dlg.remove();
      // the opener may have been hidden or replaced meanwhile (another view, a new list): focus the current view instead of the page body
      const visible = !!opener && opener !== document.body && opener.isConnected && opener.getClientRects().length > 0;
      if (!visible) focusFallback?.();
      else if (document.activeElement === document.body || document.activeElement === null) opener.focus({ preventScroll: true });
      resolve(v);
      away();
    };
    if (!opts.explicit) cancels.add(cancel);
    const body = h('div', { class: 'dialog-body' });
    body.append(...build(close).filter((n): n is Node => !!n));
    const title = body.querySelector('h2');
    if (title) {
      title.id ||= `dlg-title-${++dialogSeq}`;
      dlg.setAttribute('aria-labelledby', title.id);
    } else dlg.setAttribute('aria-label', opts.label);
    const x = h('button', { type: 'button', class: 'dialog-close', 'aria-label': 'Schließen', title: 'Schließen' }, icon('close'));
    x.addEventListener('click', () => close(opts.onCancel));
    dlg.append(body);
    if (!opts.explicit) dlg.append(x);
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      if (!opts.explicit) close(opts.onCancel);
    });
    // click on the backdrop closes like Escape
    dlg.addEventListener('pointerdown', (e) => {
      if (e.target === dlg && !opts.explicit) close(opts.onCancel);
    });
    document.body.append(dlg);
    dlg.showModal();
    // a sheet with more than fits: the browser gives the focus to its scrolling inside, it belongs to the first control
    if (document.activeElement === body) body.querySelector<HTMLElement>('input, select, button')?.focus({ preventScroll: true });
    keyboardOff = aboveKeyboard(dlg);
  });
}

export function formatAge(min: number): string {
  const d = Math.floor(min / 1440);
  const hrs = Math.floor((min % 1440) / 60);
  if (d > 0) return `${d} ${d === 1 ? 'Tag' : 'Tage'}${hrs ? `, ${hrs} Std.` : ''}`;
  if (hrs > 0) return `${hrs} Std.`;
  return `${Math.floor(min)} Min.`;
}

export function formatTime(t: number | string): string {
  return new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Tiny DOM helpers. User data only ever goes through textContent (shared origin: no innerHTML with user data). */
import { icon, type IconName } from './icons.ts';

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
 * Text for the pixel font (Pixelify Sans): its "ß" looks like a capital B, so each ß is set in the body font
 * (class "sz"). For headings and names in the pixel font.
 */
export function pixelText(text: string): (string | HTMLElement)[] {
  const out: (string | HTMLElement)[] = [];
  text.split('ß').forEach((part, i) => {
    if (i) out.push(h('span', { class: 'sz', text: 'ß' }));
    if (part) out.push(part);
  });
  return out;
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
  const ico: IconName = kind ?? (error ? 'alert' : /Münze/.test(msg) ? 'coin' : /Erfolg|geschafft/i.test(msg) ? 'star' : 'check');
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

/** A modal dialog; resolves with the value passed to close(). */
export function modal<T>(
  build: (close: (v: T) => void) => (Node | null | false)[],
  opts: { label: string; onCancel: T; wide?: boolean; icon?: IconName; /** No close button, Escape or backdrop: only an explicit choice closes it. */ explicit?: boolean },
): Promise<T> {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: opts.wide ? 'dialog wide' : 'dialog' });
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let done = false;
    const cancel = () => close(opts.onCancel);
    const close = (v: T) => {
      if (done) return;
      done = true;
      cancels.delete(cancel);
      dlg.close();
      dlg.remove();
      // the opener may have been hidden meanwhile (another view): focus the current view instead of the page body
      const visible = !!opener && opener.isConnected && opener.getClientRects().length > 0;
      if (!visible) focusFallback?.();
      else if (document.activeElement === document.body || document.activeElement === null) opener.focus({ preventScroll: true });
      resolve(v);
    };
    if (!opts.explicit) cancels.add(cancel);
    const body = h('div', { class: 'dialog-body' });
    body.append(...build(close).filter((n): n is Node => !!n));
    const title = body.querySelector('h2');
    if (title) {
      title.id ||= `dlg-title-${++dialogSeq}`;
      dlg.setAttribute('aria-labelledby', title.id);
      if (opts.icon) {
        const head = h('div', { class: 'dialog-head' }, h('span', { class: 'dialog-ico' }, icon(opts.icon)));
        title.replaceWith(head);
        head.append(title);
      }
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

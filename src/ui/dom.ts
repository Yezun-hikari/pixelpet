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

let toastTimer = 0;
/** A short message at the bottom of the screen. The icon is picked from the text unless given. */
export function toast(msg: string, kind?: IconName): void {
  const el = document.getElementById('toast');
  if (!el) return;
  const ico: IconName =
    kind ?? (/Münze/.test(msg) ? 'coin' : /Erfolg|geschafft/i.test(msg) ? 'star' : /nicht|fehlgeschlagen|Fehler|ungültig/i.test(msg) ? 'info' : 'check');
  el.replaceChildren(h('span', { class: `toast-ico ${ico}` }, icon(ico)), h('span', { class: 'toast-text', text: msg }));
  el.classList.remove('show');
  // normally over the speech bubble below the device; if that is scrolled away, at the bottom of the window
  const host = el.parentElement?.getBoundingClientRect();
  el.classList.toggle('float', !host || host.bottom < 0 || host.top > window.innerHeight - 40);
  void el.offsetWidth;
  el.classList.add('show');
  el.setAttribute('aria-hidden', 'false');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.classList.remove('show');
    el.setAttribute('aria-hidden', 'true');
  }, 3600);
}

let dialogSeq = 0;
/** A modal dialog; resolves with the value passed to close(). */
export function modal<T>(
  build: (close: (v: T) => void) => (Node | null | false)[],
  opts: { label: string; onCancel: T; wide?: boolean; icon?: IconName; /** No close button, Escape or backdrop: only an explicit choice closes it. */ explicit?: boolean },
): Promise<T> {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: opts.wide ? 'dialog wide' : 'dialog' });
    let done = false;
    const close = (v: T) => {
      if (done) return;
      done = true;
      dlg.close();
      dlg.remove();
      resolve(v);
    };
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

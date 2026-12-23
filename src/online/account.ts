/**
 * Shared yezun.de account (@yezun/konto). No own login form: the chip links to the account page, which returns here.
 * Online features need a registered account with a confirmed email (status 'active').
 */
import { accountUrl, currentUser, ensureSession, getClient, isConfigured, loginUrl, onAuthChange, ready, refreshUser, toAuthUser, type AuthUser } from '@yezun/konto';

export type OnlineStatus = 'unconfigured' | 'signedOut' | 'guest' | 'pending' | 'active';

export interface OnlineState {
  status: OnlineStatus;
  userId?: string;
  username?: string;
}

export function stateFor(user: AuthUser | null, configured: boolean): OnlineState {
  if (!configured) return { status: 'unconfigured' };
  if (!user) return { status: 'signedOut' };
  if (user.isGuest) return { status: 'guest', userId: user.id };
  if (user.status !== 'active' || !user.username) return { status: 'pending', userId: user.id, username: user.username ?? undefined };
  return { status: 'active', userId: user.id, username: user.username };
}

export function safeConfigured(): boolean {
  try {
    return isConfigured();
  } catch {
    return false;
  }
}

/** Calls `cb` now and on every change of the account (sign-in elsewhere, other tab, returning from the account page). */
export async function watchAccount(cb: (s: OnlineState) => void): Promise<void> {
  const configured = safeConfigured();
  if (!configured) {
    cb({ status: 'unconfigured' });
    return;
  }
  // a stored session that cannot be loaded is no account: the game must not wait for one forever
  await ready.catch(() => undefined);
  let last = '';
  const emit = (u: AuthUser | null) => {
    const s = stateFor(u, true);
    const key = JSON.stringify(s);
    if (key === last) return;
    last = key;
    cb(s);
  };
  emit(currentUser());
  onAuthChange(emit);
  // Only read the shared session here: refreshUser() writes a new token to localStorage, and answering a storage
  // event with it makes two open tabs refresh each other's session forever.
  const read = async () => {
    try {
      const { data, error } = await getClient().auth.getSession();
      if (!error) emit(toAuthUser(data.session?.user)); // error: offline with an expired token, still signed in
    } catch {
      /* keep the current state */
    }
  };
  window.addEventListener('pageshow', (e) => e.persisted && void read());
  window.addEventListener('storage', (e) => (e.key === null || e.key.startsWith('yezun-games-auth')) && void read());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    // the email may have been confirmed on another device: only a new token shows it
    if (stateFor(currentUser(), true).status === 'pending') void refreshUser().then(emit, () => undefined);
    else void read();
  });
}

/** A session for reading public data (leaderboard). Guests get an anonymous session from the SDK. */
export async function readSession(): Promise<boolean> {
  if (!safeConfigured()) return false;
  await ready;
  if (currentUser()) return true;
  try {
    await ensureSession();
    return true;
  } catch {
    return false;
  }
}

export { accountUrl, getClient, loginUrl };

/** `offline`: signed in, but the account cannot be reached right now (Sync.cloudError). */
export function chipLabel(s: OnlineState, offline = false): string {
  switch (s.status) {
    case 'active':
      return offline ? `${s.username!} (offline)` : s.username!;
    case 'pending':
      return s.username ? `${s.username} (unbestätigt)` : 'Konto unvollständig';
    case 'guest':
      return 'Gast';
    case 'signedOut':
      return 'Anmelden';
    default:
      return 'Offline';
  }
}

export function statusHint(s: OnlineState, offline = false): string {
  switch (s.status) {
    case 'active':
      return offline
        ? 'Dein Konto ist gerade nicht erreichbar. Bis dahin wird dein Haustier in diesem Browser gesichert und danach automatisch im Konto gespeichert.'
        : 'Dein Haustier wird in deinem Konto gespeichert und ist auf allen Geräten dabei.';
    case 'pending':
      return 'Bitte bestätige zuerst deine E-Mail-Adresse (bzw. wähle einen Benutzernamen), dann sind die Online-Funktionen frei.';
    case 'guest':
    case 'signedOut':
      return 'Dein Haustier lebt nur in diesem Browser. Mit einem yezun.de-Konto ist es auf allen Geräten dabei und kann Freunde besuchen.';
    default:
      return 'Online-Funktionen sind in dieser Version nicht eingerichtet. Dein Haustier lebt in diesem Browser.';
  }
}

/** German message from a supabase-js / Edge Function error. */
export async function errorMessage(e: unknown, fallback: string): Promise<string> {
  const err = e as { message?: string; hint?: string; context?: Response; code?: string } | null;
  if (err?.context && typeof err.context.json === 'function') {
    try {
      const body = (await err.context.clone().json()) as { message?: string; error?: string };
      if (body.message) return body.message;
      if (body.error === 'profane') return 'Dieser Name ist nicht erlaubt.';
    } catch {
      /* not json */
    }
  }
  if (err?.hint?.startsWith('tamagotchi_') && err.message) return err.message;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'Keine Internetverbindung.';
  return fallback;
}

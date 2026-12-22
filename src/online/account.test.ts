import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '@yezun/konto';

const sdk = vi.hoisted(() => ({
  user: null as unknown,
  getSession: vi.fn(),
  refreshUser: vi.fn(),
}));
vi.mock('@yezun/konto', () => ({
  accountUrl: () => '',
  loginUrl: () => '',
  isConfigured: () => true,
  ready: Promise.resolve(),
  currentUser: () => sdk.user,
  onAuthChange: () => () => undefined,
  ensureSession: vi.fn(),
  refreshUser: sdk.refreshUser,
  toAuthUser: (u: unknown) => u ?? null,
  getClient: () => ({ auth: { getSession: sdk.getSession } }),
}));
const { watchAccount } = await import('./account.ts');

const user = (status: AuthUser['status']): AuthUser => ({
  id: 'u1', username: 'anna', isGuest: false, provider: 'password', needsUsername: false, emailVerified: status === 'active', status,
});

/** One window of the browser: localStorage is shared, so a write in one fires `storage` in the others. */
interface Tab {
  window: EventTarget;
  document: EventTarget & { visibilityState: string };
}
let tabs: Tab[] = [];
async function open(cb = vi.fn()) {
  const tab: Tab = { window: new EventTarget(), document: Object.assign(new EventTarget(), { visibilityState: 'visible' }) };
  vi.stubGlobal('window', tab.window);
  vi.stubGlobal('document', tab.document);
  await watchAccount(cb);
  tabs.push(tab);
  return { tab, cb };
}
const storage = (t: Tab) => t.window.dispatchEvent(Object.assign(new Event('storage'), { key: 'yezun-games-auth' }));
const visible = (t: Tab) => t.document.dispatchEvent(new Event('visibilitychange'));
const settle = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  tabs = [];
  sdk.getSession.mockReset().mockImplementation(async () => ({ data: { session: sdk.user ? { user: sdk.user } : null }, error: null }));
  // a refresh stores a new token; capped so that a loop ends as a failed assertion
  sdk.refreshUser.mockReset().mockImplementation(async () => {
    if (sdk.refreshUser.mock.calls.length < 50) for (const t of tabs) storage(t);
    return sdk.user;
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('watchAccount', () => {
  it.each(['active', 'unverified'] as const)('two open windows do not refresh each other endlessly (%s)', async (status) => {
    sdk.user = user(status);
    const a = await open();
    const b = await open();
    storage(b.tab); // e.g. the hourly token refresh of any other page
    await settle();
    expect(sdk.refreshUser).not.toHaveBeenCalled();
    visible(a.tab);
    visible(b.tab);
    await settle();
    // only an unconfirmed account asks the server, once per window
    expect(sdk.refreshUser).toHaveBeenCalledTimes(status === 'active' ? 0 : 2);
  });

  it('picks up sign-out and account change from another tab', async () => {
    sdk.user = user('active');
    const { tab, cb } = await open();
    sdk.user = { ...user('active'), id: 'u2', username: 'ben' };
    storage(tab);
    await settle();
    expect(cb).toHaveBeenLastCalledWith({ status: 'active', userId: 'u2', username: 'ben' });
    sdk.user = null;
    storage(tab);
    await settle();
    expect(cb).toHaveBeenLastCalledWith({ status: 'signedOut' });
  });

  it('shows the account as soon as the email was confirmed elsewhere', async () => {
    sdk.user = user('unverified');
    const { tab, cb } = await open();
    expect(cb).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'pending' }));
    sdk.refreshUser.mockImplementation(async () => (sdk.user = user('active')));
    visible(tab);
    await settle();
    expect(cb).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'active' }));
  });

  it('an unreadable session (offline, expired token) is no sign-out', async () => {
    sdk.user = user('active');
    const { tab, cb } = await open();
    sdk.getSession.mockResolvedValue({ data: { session: null }, error: new Error('offline') });
    storage(tab);
    await settle();
    expect(cb).toHaveBeenCalledTimes(1);
  });
});

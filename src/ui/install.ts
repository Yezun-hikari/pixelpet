/** "App installieren" where the browser offers it (Chrome, Edge, Android): its offer is kept for a button in the options. */
interface InstallOffer extends Event {
  prompt(): Promise<unknown>;
}

let offer: InstallOffer | null = null;
let changed: (() => void) | null = null;

export function initInstall(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // (its own banner would come at any moment, over the device)
    offer = e as InstallOffer;
    changed?.();
  });
  window.addEventListener('appinstalled', () => {
    offer = null;
    changed?.();
  });
}

/** `cb` is told when `canInstall` may have changed. */
export function onInstall(cb: () => void): void {
  changed = cb;
}

export const canInstall = (): boolean => offer !== null;

/** Asks the browser to install the app (an offer is good for one question). */
export async function install(): Promise<void> {
  const e = offer;
  offer = null;
  await e?.prompt().catch(() => undefined);
  changed?.();
}

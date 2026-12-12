/** Online status of friends: "online" or when they were last seen. */

/** Seen within this many seconds: online. */
export const ONLINE_S = 120;
/** The game says "I am here" this often while it is visible (ms). */
export const HEARTBEAT_MS = 60_000;
/** The friends list asks again this often while it is open (ms). */
export const PRESENCE_REFRESH_MS = 30_000;

export const isOnline = (secondsAgo: number | null | undefined): boolean => secondsAgo !== null && secondsAgo !== undefined && secondsAgo < ONLINE_S;

/** Midnight of the local day of `t`. */
const dayStart = (t: number): number => {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/**
 * "online", "zuletzt vor 5 Min.", "zuletzt vor 3 Std.", "zuletzt gestern", "zuletzt am 3.12.". `canBeOnline` false:
 * only a rough time is known (no heartbeat, only the last profile update) – never "online".
 */
export function lastSeenText(secondsAgo: number, now = Date.now(), canBeOnline = true): string {
  const s = Math.max(0, secondsAgo);
  if (canBeOnline && s < ONLINE_S) return 'online';
  const min = Math.max(1, Math.floor(s / 60));
  if (min < 60) return `zuletzt vor ${min} Min.`;
  const hrs = Math.floor(min / 60);
  const seen = now - s * 1000;
  if (hrs < 12 || seen >= dayStart(now)) return `zuletzt vor ${hrs} Std.`;
  // the local day before today (also across a daylight saving change)
  if (dayStart(seen) === dayStart(dayStart(now) - 1)) return 'zuletzt gestern';
  const d = new Date(seen);
  return `zuletzt am ${d.getDate()}.${d.getMonth() + 1}.`;
}

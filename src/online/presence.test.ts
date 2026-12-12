import { describe, expect, it } from 'vitest';
import { isOnline, lastSeenText, ONLINE_S } from './presence.ts';

const at = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

describe('presence', () => {
  it('online within two minutes', () => {
    expect(isOnline(0)).toBe(true);
    expect(isOnline(ONLINE_S - 1)).toBe(true);
    expect(isOnline(ONLINE_S)).toBe(false);
    expect(isOnline(null)).toBe(false);
    expect(isOnline(undefined)).toBe(false);
  });

  it('says when a friend was last seen', () => {
    const now = at(2026, 12, 12, 18, 30);
    expect(lastSeenText(0, now)).toBe('online');
    expect(lastSeenText(-5, now)).toBe('online');
    expect(lastSeenText(119, now)).toBe('online');
    expect(lastSeenText(120, now)).toBe('zuletzt vor 2 Min.');
    expect(lastSeenText(59 * 60 + 59, now)).toBe('zuletzt vor 59 Min.');
    expect(lastSeenText(3600, now)).toBe('zuletzt vor 1 Std.');
    // earlier today
    expect(lastSeenText(18 * 3600, now)).toBe('zuletzt vor 18 Std.');
    // yesterday evening, less than 12 hours ago: still hours
    const early = at(2026, 12, 13, 6, 0);
    expect(lastSeenText(11 * 3600, early)).toBe('zuletzt vor 11 Std.');
    expect(lastSeenText(13 * 3600, early)).toBe('zuletzt gestern');
    // two days ago: the date
    expect(lastSeenText(2 * 86400, now)).toBe('zuletzt am 10.12.');
    expect(lastSeenText(40 * 86400, now)).toBe('zuletzt am 2.11.');
  });

  it('a rough time is never "online"', () => {
    const now = at(2026, 12, 12, 18, 30);
    expect(lastSeenText(10, now, false)).toBe('zuletzt vor 1 Min.');
  });

  it('yesterday across a change of daylight saving time', () => {
    // Europe/Berlin is not guaranteed here; the rule works on local days either way
    const now = at(2026, 3, 30, 10, 0);
    const seen = at(2026, 3, 29, 9, 0);
    expect(lastSeenText((now - seen) / 1000, now)).toBe('zuletzt gestern');
  });
});

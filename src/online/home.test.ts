import { describe, expect, it } from 'vitest';
import { beforeVisit, hostAt, hostGone } from './home.ts';
import { peersOf } from './protocol.ts';

const HOST = '11111111-1111-4111-8111-111111111111';
const GUEST = '22222222-2222-4222-8222-222222222222';
const meta = (role: 'host' | 'guest', name: string) => ({ v: 1, dv: 2, role, name, pet: 'Flocke', look: { form: 'pip', hat: null, bg: null, senior: false }, mood: {} });

describe('a friend at home', () => {
  it('is in its room as the host', () => {
    expect(hostAt(peersOf({ [HOST]: [meta('host', 'mia')] }), HOST)).toBe(true);
    // the room is joined, nobody in it: the friend is out (visiting, daycare) or offline
    expect(hostAt(peersOf({}), HOST)).toBe(false);
    // only a guest in the room (the host left it to go visiting)
    expect(hostAt(peersOf({ [GUEST]: [meta('guest', 'yezun')] }), HOST)).toBe(false);
    // the host's key with the guest role does not count
    expect(hostAt(peersOf({ [HOST]: [meta('guest', 'mia')] }), HOST)).toBe(false);
    // a malformed presence does not count
    expect(hostAt(peersOf({ [HOST]: [{ role: 'host' }] }), HOST)).toBe(false);
  });

  it('decides before going over', () => {
    expect(beforeVisit({ online: true, known: true, visitingMe: false })).toBe('check');
    expect(beforeVisit({ online: false, known: true, visitingMe: false })).toBe('offline');
    // heartbeats not known yet: the room is asked
    expect(beforeVisit({ online: false, known: false, visitingMe: false })).toBe('check');
    // its pet is visiting the own room: not at home
    expect(beforeVisit({ online: true, known: true, visitingMe: true })).toBe('here');
  });

  it('is gone only after the grace time (a short hiccup is not leaving)', () => {
    let r = hostGone(false, null, 1000, 8000);
    expect(r).toEqual({ since: 1000, gone: false });
    r = hostGone(false, r.since, 8999, 8000);
    expect(r.gone).toBe(false);
    // back in time: the clock starts again
    r = hostGone(true, r.since, 9000, 8000);
    expect(r).toEqual({ since: null, gone: false });
    r = hostGone(false, r.since, 10_000, 8000);
    r = hostGone(false, r.since, 18_000, 8000);
    expect(r).toEqual({ since: 10_000, gone: true });
  });
});

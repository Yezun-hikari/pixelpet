import { describe, expect, it } from 'vitest';
import { msg, parseMeta, parseMove, parseMsg, peersOf, PROTOCOL, visitTopic } from './protocol.ts';

const ME = '11111111-1111-4111-8111-111111111111';
const YOU = '22222222-2222-4222-8222-222222222222';
const DUEL = '33333333-3333-4333-8333-333333333333';
const PREV = '44444444-4444-4444-8444-444444444444';

describe('protocol: messages', () => {
  it('round-trips every kind of message', () => {
    const bodies = [
      { k: 'hallo' },
      { k: 'bye' },
      { k: 'end' },
      { k: 'gift', item: 'apfel' },
      { k: 'invite', duel: DUEL, game: 'huepfen', seed: 4294967295 },
      { k: 'again', duel: DUEL, game: 'sterne', seed: 0, prev: PREV },
      { k: 'answer', duel: DUEL, yes: true, busy: false },
      { k: 'answer', duel: DUEL, yes: false, busy: true },
      { k: 'cancel', duel: DUEL },
      { k: 'ping', duel: DUEL },
      { k: 'move', duel: DUEL, m: { k: 'guess', r: 5, g: -1 } },
      { k: 'move', duel: DUEL, m: { k: 'score', n: 12 } },
      { k: 'move', duel: DUEL, m: { k: 'final', n: 0 } },
      { k: 'move', duel: DUEL, m: { k: 'jump', t: 1234.5 } },
      { k: 'move', duel: DUEL, m: { k: 'at', t: 0 } },
    ] as const;
    for (const b of bodies) {
      const m = msg(YOU, ME, b);
      // what goes over the wire is JSON
      expect(parseMsg(JSON.parse(JSON.stringify(m)), ME)).toEqual(m);
    }
  });

  it('answer without busy reads as not busy', () => {
    expect(parseMsg({ v: PROTOCOL, from: YOU, to: ME, k: 'answer', duel: DUEL, yes: true }, ME)).toMatchObject({ busy: false });
  });

  it('drops other versions, other recipients, own messages and bad senders', () => {
    const ok = { v: PROTOCOL, from: YOU, to: ME, k: 'hallo' };
    expect(parseMsg(ok, ME)).not.toBeNull();
    expect(parseMsg({ ...ok, v: 2 }, ME)).toBeNull();
    expect(parseMsg({ ...ok, v: '1' }, ME)).toBeNull();
    expect(parseMsg({ ...ok, to: YOU }, ME)).toBeNull();
    expect(parseMsg({ ...ok, from: ME }, ME)).toBeNull();
    expect(parseMsg({ ...ok, from: 'mia' }, ME)).toBeNull();
    expect(parseMsg({ ...ok, from: 'ABCDEF12-2222-4222-8222-222222222222' }, ME)).toBeNull();
    expect(parseMsg({ ...ok, k: 'boom' }, ME)).toBeNull();
    for (const x of [null, undefined, 1, 'hallo', [ok]]) expect(parseMsg(x, ME)).toBeNull();
  });

  it('checks every field', () => {
    const base = { v: PROTOCOL, from: YOU, to: ME };
    const bad = [
      { k: 'gift', item: 'hut' },
      { k: 'gift', item: 'toString' },
      { k: 'gift' },
      { k: 'invite', duel: 'x', game: 'huepfen', seed: 1 },
      { k: 'invite', duel: DUEL, game: 'schach', seed: 1 },
      { k: 'invite', duel: DUEL, game: 'huepfen', seed: -1 },
      { k: 'invite', duel: DUEL, game: 'huepfen', seed: 1.5 },
      { k: 'invite', duel: DUEL, game: 'huepfen', seed: 2 ** 32 },
      { k: 'invite', duel: DUEL, game: 'huepfen', seed: '1' },
      { k: 'again', duel: DUEL, game: 'sterne', seed: 1 },
      { k: 'again', duel: DUEL, game: 'sterne', seed: 1, prev: 'x' },
      { k: 'answer', duel: DUEL, yes: 'ja' },
      { k: 'answer', duel: DUEL },
      { k: 'cancel' },
      { k: 'ping', duel: 42 },
      { k: 'move', duel: DUEL },
      { k: 'move', duel: 'x', m: { k: 'score', n: 1 } },
    ];
    for (const b of bad) expect(parseMsg({ ...base, ...b }, ME), JSON.stringify(b)).toBeNull();
  });

  it('checks moves', () => {
    expect(parseMove({ k: 'guess', r: 0, g: 1 })).toEqual({ k: 'guess', r: 0, g: 1 });
    expect(parseMove({ k: 'guess', r: 6, g: 1 })).toBeNull();
    expect(parseMove({ k: 'guess', r: -1, g: 1 })).toBeNull();
    expect(parseMove({ k: 'guess', r: 0, g: 0 })).toBeNull();
    expect(parseMove({ k: 'guess', r: 0.5, g: 1 })).toBeNull();
    expect(parseMove({ k: 'score', n: -1 })).toBeNull();
    expect(parseMove({ k: 'score', n: 1001 })).toBeNull();
    expect(parseMove({ k: 'final', n: 2.5 })).toBeNull();
    expect(parseMove({ k: 'jump', t: -1 })).toBeNull();
    expect(parseMove({ k: 'jump', t: Infinity })).toBeNull();
    expect(parseMove({ k: 'jump', t: NaN })).toBeNull();
    expect(parseMove({ k: 'jump', t: 10 * 60_000 + 1 })).toBeNull();
    expect(parseMove({ k: 'at', t: '5' })).toBeNull();
    expect(parseMove({ k: 'jump', t: 5, extra: 1 })).toEqual({ k: 'jump', t: 5 });
    expect(parseMove(null)).toBeNull();
    expect(parseMove({ k: 'warp' })).toBeNull();
  });

  it('names the host room', () => {
    expect(visitTopic(ME)).toBe(`pixelpet:visit:${ME}`);
  });
});

describe('protocol: presence', () => {
  const meta = { v: PROTOCOL, role: 'guest', name: 'mia', pet: 'Flocke', look: { form: 'stella', hat: 'muetze', bg: 'wiese', senior: false }, mood: { asleep: false, sick: true, sad: false } };

  it('reads a player', () => {
    expect(parseMeta(YOU, meta)).toEqual({ id: YOU, ...meta, look: { form: 'stella', hat: 'muetze', bg: 'wiese', senior: false } });
  });

  it('drops malformed players, cleans up the rest', () => {
    expect(parseMeta('mia', meta)).toBeNull();
    expect(parseMeta(YOU, { ...meta, v: 2 })).toBeNull();
    expect(parseMeta(YOU, { ...meta, role: 'admin' })).toBeNull();
    expect(parseMeta(YOU, { ...meta, name: 'Mia' })).toBeNull();
    expect(parseMeta(YOU, { ...meta, name: '<b>' })).toBeNull();
    expect(parseMeta(YOU, { ...meta, pet: '' })).toBeNull();
    expect(parseMeta(YOU, { ...meta, pet: 'x'.repeat(25) })).toBeNull();
    expect(parseMeta(YOU, { ...meta, look: { form: 'drache' } })).toBeNull();
    expect(parseMeta(YOU, { ...meta, look: null })).toBeNull();
    const odd = parseMeta(YOU, { ...meta, pet: ' Flo\u0007cke ', look: { form: 'pino', hat: 'krone?', bg: 'apfel', senior: 'ja' }, mood: 'traurig' })!;
    expect(odd.pet).toBe('Flocke');
    expect(odd.look).toEqual({ form: 'pino', hat: null, bg: null, senior: false });
    expect(odd.mood).toEqual({ asleep: false, sick: false, sad: false });
  });

  it('takes the latest entry of each key and leaves out broken ones', () => {
    const state = {
      [YOU]: [{ ...meta, pet: 'Alt' }, meta],
      [ME]: [{ ...meta, role: 'host', name: 'yezun', pet: 'Tofu' }],
      [DUEL]: [{ nope: true }],
      x: [meta],
      [PREV]: [],
    };
    const peers = peersOf(state as unknown as Record<string, unknown[]>);
    expect([...peers.keys()].sort()).toEqual([ME, YOU].sort());
    expect(peers.get(YOU)!.pet).toBe('Flocke');
    expect(peers.get(ME)!.role).toBe('host');
  });
});

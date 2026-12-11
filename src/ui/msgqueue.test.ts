import { describe, expect, it } from 'vitest';
import { BUSY_MS, MsgQueue, showMs } from './msgqueue.ts';

/** Runs the queue's clock to `t`, taking the next message whenever the current one's time is up. */
function runTo(q: MsgQueue, from: number, to: number, seen: string[] = []): string[] {
  for (let t = from; t <= to; t += 50) {
    if (q.current && t >= q.until) q.next(t);
    const s = q.current?.text ?? '';
    if (seen[seen.length - 1] !== s) seen.push(s);
  }
  return seen;
}

describe('message line order', () => {
  it('news pushed aside by an answer come back first with the time they had left', () => {
    const q = new MsgQueue();
    q.post('Pipo hat sich entwickelt: Kiko!', 'event', 'info', 0, {}, 0);
    // the player taps 2 s later: the answer shows at once
    q.post('Apfel gekauft.', 'event', 'laden', 7, {}, 2000);
    expect(q.current?.text).toBe('Apfel gekauft.');
    const seen = runTo(q, 2000, 20_000);
    expect(seen).toEqual(['Apfel gekauft.', 'Pipo hat sich entwickelt: Kiko!', '']);
    // it got its remaining time (3.5 s - 2 s, at least 1.5 s)
    const q2 = new MsgQueue();
    q2.post('Neuigkeit', 'event', 'info', 0, {}, 0);
    q2.post('Antwort', 'say', 'info', 3, {}, 2000);
    q2.next(2000 + showMs('Antwort', 'say'));
    expect(q2.current?.text).toBe('Neuigkeit');
    expect(q2.until - q2.shownAt).toBe(Math.max(1500, showMs('Neuigkeit', 'event') - 2000));
  });

  it('an answer to a new tap replaces an older answer at once, and stale answers are not queued', () => {
    const q = new MsgQueue();
    q.post('Mütze angezogen.', 'say', 'check', 1, {}, 0);
    q.post('Hut abgelegt.', 'say', 'check', 2, {}, 300);
    expect(q.current?.text).toBe('Hut abgelegt.');
    expect(q.queue).toHaveLength(0);
  });

  it('errors win; news wait behind them', () => {
    const q = new MsgQueue();
    q.post('Spielstand geladen.', 'event', 'check', 1, {}, 0);
    q.post('Kein gültiger Spielstand.', 'error', 'alert', 2, {}, 500);
    expect(q.current?.kind).toBe('error');
    q.post('+5 Münzen', 'event', 'coin', 0, {}, 600);
    q.post('Antwort', 'say', 'info', 3, {}, 700);
    expect(q.current?.kind).toBe('error');
    expect(q.until).toBeGreaterThanOrEqual(500 + 3000);
  });

  it('several waiting: each one briefly', () => {
    const q = new MsgQueue();
    for (let i = 0; i < 4; i++) q.post(`Neuigkeit ${i}`, 'event', 'info', 0, {}, i * 10);
    q.next(2000);
    expect(q.until - q.shownAt).toBe(BUSY_MS);
  });

  it('merges purchases and says an achievement only once', () => {
    const q = new MsgQueue();
    const merge = (n: number) => `${n} Sachen gekauft.`;
    q.post('Apfel gekauft.', 'event', 'laden', 1, { group: 'buy', merge }, 0);
    q.post('Eis gekauft.', 'event', 'laden', 2, { group: 'buy', merge }, 300);
    q.post('Suppe gekauft.', 'event', 'laden', 3, { group: 'buy', merge }, 600);
    expect(q.current?.text).toBe('3 Sachen gekauft.');
    const a = new MsgQueue();
    a.post('Erfolg: Sparschwein', 'event', 'star', 0, {}, 0);
    a.post('+60 Münzen (Tagesbonus, Erfolg „Sparschwein“)', 'event', 'coin', 0, {}, 10);
    a.post('Erfolg: Sparschwein', 'event', 'star', 0, {}, 20);
    expect(runTo(a, 20, 20_000)).toEqual(['+60 Münzen (Tagesbonus, Erfolg „Sparschwein“)', '']);
  });

  it('holds news (not errors) while a minigame runs and shows them afterwards', () => {
    const q = new MsgQueue();
    q.post('+60 Münzen (Tagesbonus)', 'event', 'coin', 0, {}, 0);
    q.setHold(true, 1000);
    // the news on screen steps back, nothing covers the rules
    expect(q.current).toBeNull();
    q.post('Pipo hat ein Häufchen gemacht.', 'say', 'info', 0, {}, 2000);
    q.post('Erfolg: Spielkind', 'event', 'star', 0, {}, 3000);
    expect(q.current).toBeNull();
    q.post('Speichern fehlgeschlagen.', 'error', 'alert', 0, {}, 4000);
    expect(q.current?.kind).toBe('error');
    q.next(4000 + 6500);
    expect(q.current).toBeNull();
    // the game's result (an answer to the last key press) comes first
    q.post('+6 Münzen (Spiel gewonnen)', 'event', 'coin', 9, {}, 19_000);
    // game over: the held news follow, the coins first with the time they had left
    q.setHold(false, 20_000);
    expect(q.current?.text).toBe('+6 Münzen (Spiel gewonnen)');
    expect(runTo(q, 20_000, 40_000)).toEqual(['+6 Münzen (Spiel gewonnen)', '+60 Münzen (Tagesbonus)', 'Pipo hat ein Häufchen gemacht.', 'Erfolg: Spielkind', '']);
  });
});

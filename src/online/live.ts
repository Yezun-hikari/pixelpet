/**
 * The live connection of a visit: one private Realtime channel per host room (`pixelpet:visit:<host>`), with
 * Broadcast for the messages and Presence for who is in the room. Who may join is decided by the RLS policies of the
 * live-visits migration (the host and its mutual friends). The game only talks to the small LiveTransport interface,
 * so tests can put a fake behind it.
 */
import type { RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { EVENT, type Msg, type PeerMeta } from './protocol.ts';

export type LiveStatus = 'joined' | 'failed' | 'lost';

export interface LiveHandlers {
  /** A broadcast arrived (not checked yet: see parseMsg). */
  message(payload: unknown): void;
  /** Who is in the room now (raw presence state: key → metas). */
  presence(state: Record<string, unknown[]>): void;
  /** joined: in the room (again); failed: not allowed in, not reachable or closed by the server (the channel is closed); lost: connection gone for now (it joins again by itself). */
  status(s: LiveStatus): void;
}

export interface LiveChannel {
  /** Sends a message to the others in the room (dropped while not joined). */
  send(m: Msg): void;
  /** Shows the own player in the room (sent again after every (re)join). */
  track(meta: PeerMeta): void;
  /** The own player is not shown in the room any more (until the next track). */
  untrack(): void;
  close(): void;
}

export interface LiveTransport {
  open(topic: string, key: string, h: LiveHandlers): LiveChannel;
}

/** Realtime of the shared Supabase client. */
export function supabaseTransport(db: SupabaseClient): LiveTransport {
  /**
   * Channels being left, per topic. Until the server has answered the leave, the client hands out that same leaving
   * channel for the topic (and joining it does nothing): a new channel of the topic waits for it.
   */
  const leaving = new Map<string, Promise<unknown>>();
  return {
    open(topic, key, h) {
      let ch: RealtimeChannel | null = null;
      let joined = false;
      let ever = false;
      let closed = false;
      let meta: PeerMeta | null = null;
      const close = () => {
        if (closed) return;
        closed = true;
        joined = false;
        if (ch) {
          const done: Promise<unknown> = db.removeChannel(ch).catch(() => undefined);
          leaving.set(topic, done);
          void done.then(() => leaving.get(topic) === done && leaving.delete(topic));
        }
        ch = null;
      };
      const start = () => {
        if (closed) return;
        const c = db.channel(topic, { config: { private: true, broadcast: { self: false }, presence: { key, enabled: true } } });
        ch = c;
        c.on('broadcast', { event: EVENT }, (m: { payload?: unknown }) => {
          if (!closed) h.message(m.payload);
        });
        c.on('presence', { event: 'sync' }, () => {
          if (!closed) h.presence(c.presenceState() as Record<string, unknown[]>);
        });
        c.subscribe((status) => {
          if (closed) return;
          if (status === 'SUBSCRIBED') {
            joined = true;
            ever = true;
            if (meta) void c.track(meta).catch(() => undefined);
            h.status('joined');
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            joined = false;
            // never got in (not allowed, or no connection): give up instead of retrying forever; a channel the
            // server closed is gone for good (it is not joined again by itself)
            if (!ever || status === 'CLOSED') {
              close();
              h.status('failed');
            } else h.status('lost');
          }
        });
      };
      // private channels send the user's token with the join: make sure the current one is set first (and an earlier
      // channel of this topic is gone)
      void Promise.all([db.realtime.setAuth().catch(() => undefined), leaving.get(topic)]).then(start);
      return {
        send(m) {
          if (joined && ch) void ch.send({ type: 'broadcast', event: EVENT, payload: m }).catch(() => undefined);
        },
        track(m) {
          meta = m;
          if (joined && ch) void ch.track(m).catch(() => undefined);
        },
        untrack() {
          const was = meta;
          meta = null;
          if (was && joined && ch) void ch.untrack().catch(() => undefined);
        },
        close,
      };
    },
  };
}

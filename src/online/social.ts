/** Friends, visits, gifts and the leaderboard (tables and RPCs of the tamagotchi migration). */
import type { SupabaseClient } from '@supabase/supabase-js';
import { ACHIEVEMENTS, FORM_IDS } from '../game/rules.ts';
import { hearts } from '../game/sim.ts';
import type { FormId, Game, Stage } from '../game/types.ts';

export interface Profile {
  user_id: string;
  username: string;
  pet_name: string;
  form: FormId;
  stage: Stage;
  hat: string | null;
  bg: string | null;
  age_min: number;
  generation: number;
  lexicon: number;
  achievements: number;
  coins: number;
  mood: number;
  hunger: number;
  sick: boolean;
  asleep: boolean;
  daycare: boolean;
  updated_at: string;
  /** Id of the current pet (marriage proposals are tied to it). Null before the marriage migration / old clients. */
  pet_id?: string | null;
}

/** An open friend request: `incoming` = they asked me, else I asked them. */
export interface FriendRequest {
  user_id: string;
  username: string;
  pet_name: string;
  form: FormId;
  stage: Stage;
  incoming: boolean;
  created_at: string;
}

/** Result of a friend request: sent, already sent, accepted (they had asked me) or already friends. */
export type AddFriendResult = 'requested' | 'pending' | 'accepted' | 'friends';

/** An incoming, open marriage proposal. */
export interface Proposal {
  id: number;
  username: string;
  pet_name: string;
  form: FormId;
  created_at: string;
}

/** An accepted marriage of one of the caller's pets (either side). */
export interface Marriage {
  id: number;
  /** The caller's pet that married. */
  my_pet: string;
  username: string;
  pet_name: string;
  form: FormId;
  decided_at: string;
}

// '*' instead of a column list: keeps working while the backend is a migration behind (pet_id).
const COLS = '*';

/** Duels against one friend, from the own side. */
export interface DuelTally {
  wins: number;
  losses: number;
  draws: number;
}

export type Board = 'age_min' | 'generation' | 'lexicon' | 'coins';

export const STICKERS = ['Hallo!', 'Gute Besserung!', 'Alles Gute!', 'Guten Appetit!', 'Du bist toll!', 'Danke!', 'Bis bald!', 'Hab dich lieb!'];

/** The public summary of a game, as the Edge Function tamagotchi-profile expects it. */
export function profileBody(g: Game): Record<string, unknown> {
  const p = g.pet;
  return {
    petName: p.name,
    form: FORM_IDS.includes(p.form) ? p.form : 'egg',
    stage: p.stage,
    hat: g.hat,
    bg: g.bg,
    ageMin: Math.floor(p.ageMin),
    generation: p.generation,
    lexicon: g.lexicon.length,
    achievements: g.achievements.filter((a) => ACHIEVEMENTS.some((x) => x.id === a)).length,
    coins: Math.max(0, Math.floor(g.coins)),
    mood: hearts(p.happy),
    hunger: hearts(p.hunger),
    sick: p.sick > 0,
    asleep: p.asleep,
    daycare: g.daycare,
    listed: g.settings.listed,
    petId: p.id,
  };
}

/** Fields whose change is worth publishing right away (the rest goes out every few minutes). */
export const profileKey = (g: Game) =>
  JSON.stringify([g.pet.id, g.pet.name, g.pet.form, g.pet.stage, g.hat, g.bg, g.pet.sick > 0, g.pet.asleep, hearts(g.pet.happy) <= 0, g.daycare, g.settings.listed, g.lexicon.length]);

export class Social {
  constructor(private readonly db: SupabaseClient) {}

  async publish(g: Game): Promise<void> {
    const { error } = await this.db.functions.invoke('tamagotchi-profile', { body: profileBody(g) });
    if (error) throw error;
  }

  async leaderboard(board: Board): Promise<Profile[]> {
    const { data, error } = await this.db
      .from('tamagotchi_profiles')
      .select(COLS)
      .eq('listed', true)
      .order(board, { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(25);
    if (error) throw error;
    return (data ?? []) as Profile[];
  }

  async profile(userId: string): Promise<Profile | null> {
    const { data, error } = await this.db.from('tamagotchi_profiles').select(COLS).eq('user_id', userId).maybeSingle();
    if (error) throw error;
    return data as Profile | null;
  }

  async friends(userId: string): Promise<Profile[]> {
    return (await this.friendList(userId)).profiles;
  }

  /** All friend ids (also friends whose pet is hidden) and the visible friends' profiles. */
  async friendList(userId: string): Promise<{ ids: string[]; profiles: Profile[] }> {
    const { data, error } = await this.db.from('tamagotchi_friends').select('friend_id').eq('user_id', userId);
    if (error) throw error;
    const ids = (data ?? []).map((r) => r.friend_id as string);
    if (!ids.length) return { ids, profiles: [] };
    const res = await this.db.from('tamagotchi_profiles').select(COLS).in('user_id', ids).order('username');
    if (res.error) throw res.error;
    return { ids, profiles: (res.data ?? []) as Profile[] };
  }

  /** Sends a friend request by username; if they had asked me already, we are friends right away. */
  async addFriend(username: string): Promise<AddFriendResult> {
    const { data, error } = await this.db.rpc('tamagotchi_add_friend', { p_username: username });
    if (error) throw error;
    return data === 'pending' || data === 'accepted' || data === 'friends' ? data : 'requested';
  }

  /** Open friend requests, incoming and outgoing. */
  async friendRequests(): Promise<FriendRequest[]> {
    const { data, error } = await this.db.rpc('tamagotchi_friend_requests');
    if (error) throw error;
    return (data ?? []) as FriendRequest[];
  }

  async acceptFriend(from: string): Promise<void> {
    const { error } = await this.db.rpc('tamagotchi_accept_friend', { p_from: from });
    if (error) throw error;
  }

  async declineFriend(from: string): Promise<void> {
    const { error } = await this.db.rpc('tamagotchi_decline_friend', { p_from: from });
    if (error) throw error;
  }

  async cancelFriendRequest(to: string): Promise<void> {
    const { error } = await this.db.rpc('tamagotchi_cancel_friend_request', { p_to: to });
    if (error) throw error;
  }

  /** Ends the friendship for both sides. */
  async removeFriend(friendId: string): Promise<void> {
    const { error } = await this.db.rpc('tamagotchi_remove_friend', { p_friend: friendId });
    if (error) throw error;
  }

  /** True for the first visit of this host today. */
  async visit(hostId: string): Promise<boolean> {
    const { data, error } = await this.db.rpc('tamagotchi_visit', { p_host: hostId });
    if (error) throw error;
    return data === true;
  }

  async collectVisits(): Promise<{ username: string; pet_name: string; visited_at: string }[]> {
    const { data, error } = await this.db.rpc('tamagotchi_collect_visits');
    if (error) throw error;
    return (data ?? []) as { username: string; pet_name: string; visited_at: string }[];
  }

  async sendGift(to: string, item: string, sticker: number): Promise<void> {
    const { error } = await this.db.rpc('tamagotchi_send_gift', { p_to: to, p_item: item, p_sticker: sticker });
    if (error) throw error;
  }

  // ---------- marriage ----------

  /** Proposes to `to`'s pet `theirPet` with the own pet `myPet`. Returns the proposal id. */
  async proposeMarriage(to: string, myPet: string, theirPet: string): Promise<number> {
    const { data, error } = await this.db.rpc('tamagotchi_propose_marriage', { p_to: to, p_my_pet: myPet, p_their_pet: theirPet });
    if (error) throw error;
    return Number(data);
  }

  /** Open proposals for the own pet `myPet`. */
  async marriageProposals(myPet: string): Promise<Proposal[]> {
    const { data, error } = await this.db.rpc('tamagotchi_marriage_proposals', { p_pet: myPet });
    if (error) throw error;
    return ((data ?? []) as Proposal[]).map((r) => ({ ...r, id: Number(r.id) }));
  }

  /** Accepts; returns the partner (proposer's pet). */
  async acceptMarriage(id: number, myPet: string): Promise<{ username: string; pet_name: string; form: FormId }> {
    const { data, error } = await this.db.rpc('tamagotchi_accept_marriage', { p_id: id, p_my_pet: myPet });
    if (error) throw error;
    const row = (data as { username: string; pet_name: string; form: FormId }[] | null)?.[0];
    if (!row) throw Object.assign(new Error('Dieser Antrag gilt nicht mehr.'), { hint: 'tamagotchi_expired' });
    return row;
  }

  async declineMarriage(id: number): Promise<void> {
    const { error } = await this.db.rpc('tamagotchi_decline_marriage', { p_id: id });
    if (error) throw error;
  }

  /** Accepted marriages of the last 30 days (both sides); the game applies the one of its current pet once. */
  async marriages(): Promise<Marriage[]> {
    const { data, error } = await this.db.rpc('tamagotchi_marriage_results');
    if (error) throw error;
    return ((data ?? []) as Marriage[]).map((r) => ({ ...r, id: Number(r.id) }));
  }

  // ---------- live visits ----------

  /** "I am here" for the online status friends see (a no-op on the server for unconfirmed accounts). */
  async heartbeat(): Promise<void> {
    const { error } = await this.db.rpc('tamagotchi_heartbeat');
    if (error) throw error;
  }

  /** Seconds since each mutual friend's last heartbeat (friends who never sent one are missing). */
  async friendPresence(): Promise<Map<string, number>> {
    const { data, error } = await this.db.rpc('tamagotchi_friend_presence');
    if (error) throw error;
    const out = new Map<string, number>();
    for (const r of (data ?? []) as { user_id: string; seconds_ago: number }[]) out.set(r.user_id, Number(r.seconds_ago));
    return out;
  }

  /** Records the own result of a duel (once per duel id). True: coins are paid (the first 3 per day with that friend). */
  async duelResult(friend: string, duel: string, outcome: 'win' | 'lose' | 'draw'): Promise<boolean> {
    const { data, error } = await this.db.rpc('tamagotchi_duel_result', { p_friend: friend, p_duel: duel, p_outcome: outcome });
    if (error) throw error;
    return data === true;
  }

  /** The own wins / losses / draws against a friend. */
  async duelTally(friend: string): Promise<DuelTally> {
    const { data, error } = await this.db.rpc('tamagotchi_duel_tally', { p_friend: friend });
    if (error) throw error;
    const row = (data as DuelTally[] | null)?.[0];
    return { wins: Number(row?.wins ?? 0), losses: Number(row?.losses ?? 0), draws: Number(row?.draws ?? 0) };
  }

  async claimGifts(): Promise<{ item: string; sticker: number; username: string; pet_name: string; sent_at: string }[]> {
    const { data, error } = await this.db.rpc('tamagotchi_claim_gifts');
    if (error) throw error;
    return (data ?? []) as { item: string; sticker: number; username: string; pet_name: string; sent_at: string }[];
  }
}

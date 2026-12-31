import type { Room } from "@colyseus/sdk";
import {
  FRIEND_NOTICE,
  FRIEND_REQUEST,
  FRIEND_RESULT,
  FRIEND_STATE,
  SOCIAL_READY,
  usernameKey,
  type FriendChange,
  type FriendEntry,
  type FriendNotice,
  type FriendRequest,
  type FriendResultEvent,
  type FriendState,
  type OnlinePlayer,
} from "@boba/shared";

/** An answer that never comes must not keep a button waiting. */
const ANSWER_MS = 12_000;
/** The lists could not be read: ask again after this long. */
const RETRY_MS = 6000;

export type FriendRelation = "none" | "friend" | "incoming" | "outgoing";

/**
 * Friends over the presence room (contract: shared/src/social.ts). It outlives connections: main.ts attaches every new
 * one. Nothing is sent before that connection's SOCIAL_READY, because an older server drops clients that send messages
 * it doesn't know.
 */
export class FriendsLink {
  /** This connection's server knows friends. */
  ready = false;
  /** Undefined until the first lists arrive. */
  state: FriendState | undefined;

  private room: Room | undefined;
  private me = "";
  private online: Set<string> | undefined;
  private relations = new Map<string, FriendRelation>();
  private readonly listeners = new Set<() => void>();
  private readonly waiting = new Map<number, (result: FriendResultEvent) => void>();
  private lastId = 0;
  private asked = false;
  private retry: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly onNotice: (notice: FriendNotice) => void,
    /** The first lists after signing in (not after a reconnection). */
    private readonly onFirstState: (state: FriendState) => void,
  ) {}

  /** Follow a fresh connection of the player `name`. Call it before sending Messages.ListOnline. */
  attach(room: Room, name: string) {
    if (usernameKey(name) !== this.me) this.reset();
    else this.disconnect();
    this.me = usernameKey(name);
    this.room = room;
    const on = <T>(type: string, handle: (payload: T) => void) =>
      room.onMessage(type, (payload: T) => {
        if (room === this.room) handle(payload);
      });
    on(SOCIAL_READY, () => {
      this.ready = true;
      if (!this.asked) this.askState();
      this.emit();
    });
    on<FriendState>(FRIEND_STATE, (state) => {
      const first = !this.state;
      this.state = state;
      this.relations = new Map([
        ...state.outgoing.map((p) => [usernameKey(p.name), "outgoing"] as const),
        ...state.incoming.map((p) => [usernameKey(p.name), "incoming"] as const),
        ...state.friends.map((p) => [usernameKey(p.name), "friend"] as const),
      ]);
      this.emit();
      if (first) this.onFirstState(state);
    });
    on<FriendResultEvent>(FRIEND_RESULT, (result) => {
      if (result.requestId !== undefined) this.waiting.get(result.requestId)?.(result);
    });
    on<FriendNotice>(FRIEND_NOTICE, (notice) => this.onNotice(notice));
  }

  /** The connection is gone: the lists stay readable, but nothing can be sent until the next SOCIAL_READY. */
  disconnect() {
    clearTimeout(this.retry);
    this.room = undefined;
    this.ready = this.asked = false;
    this.online = undefined;
    for (const answer of [...this.waiting.values()]) answer({ ok: false, error: "unavailable" });
    this.emit();
  }

  /** Signed out, or another name: nothing of the previous player may stay. */
  reset() {
    this.me = "";
    this.state = undefined;
    this.relations.clear();
    this.disconnect();
  }

  setOnline(players: OnlinePlayer[]) {
    this.online = new Set(players.map((p) => usernameKey(p.name)));
    this.emit();
  }

  /** Undefined = the online list isn't known (yet). */
  isOnline(name: string): boolean | undefined {
    return this.online?.has(usernameKey(name));
  }

  relation(name: string): FriendRelation {
    return this.relations.get(usernameKey(name)) ?? "none";
  }

  get incoming(): FriendEntry[] {
    return this.state?.incoming ?? [];
  }

  change(action: FriendChange, name: string): Promise<FriendResultEvent> {
    return this.request({ action, name });
  }

  /** Called after every change of the lists, the online players or the connection. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private askState() {
    const { room } = this;
    this.asked = true;
    void this.request({ action: "get" }).then((result) => {
      if (result.ok || room !== this.room) return;
      this.retry = setTimeout(() => this.askState(), RETRY_MS);
    });
  }

  private request(request: FriendRequest): Promise<FriendResultEvent> {
    const { room } = this;
    if (!room || !this.ready) return Promise.resolve({ ok: false, error: "unavailable" });
    const requestId = ++this.lastId;
    return new Promise((resolve) => {
      const done = (result: FriendResultEvent) => {
        clearTimeout(timer);
        this.waiting.delete(requestId);
        resolve(result);
      };
      const timer = setTimeout(() => done({ ok: false, error: "unavailable" }), ANSWER_MS);
      this.waiting.set(requestId, done);
      room.send(FRIEND_REQUEST, { ...request, requestId });
    });
  }

  private emit() {
    for (const listener of [...this.listeners]) listener();
  }
}

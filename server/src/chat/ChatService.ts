import {
  CHAT_CLOSED,
  CHAT_CONVERSATION,
  CHAT_HISTORY,
  CHAT_MESSAGE,
  CHAT_READ,
  CHAT_RESULT,
  CHAT_STATE,
  cleanChatText,
  normalizeUsername,
  usernameKey,
  type ChatClosedEvent,
  type ChatConversationEvent,
  type ChatError,
  type ChatMessage,
  type ChatMessageEvent,
  type ChatReadEvent,
  type ChatResultEvent,
  type ChatState,
} from "@boba/shared";
import { RateLimit } from "../minigame/RateLimit.js";
import type { ChatStore } from "./ChatStore.js";
import { nextMessage, unreadOf, type StoredMessage } from "./conversation.js";

export type ChatSend = (event: string, payload: unknown) => void;

export interface ChatWorld {
  /** Username keys of a player's friends. Rejects when storage can't be read. */
  friendsOf(key: string): Promise<string[]>;
  /** Wait until exists() and nameOf() can answer. Rejects when storage can't be read. */
  ready(): Promise<void>;
  exists(key: string): boolean;
  /** Undefined = no such player. */
  nameOf(key: string): string | undefined;
  /** To every connection of this player that knows the chat. */
  send(key: string, event: string, payload: unknown): void;
  /** To every connection that knows the chat. */
  broadcast(event: string, payload: unknown): void;
}

/** What each player may do: decided here from the name of the session, never from what the client says about itself. */
export class ChatService {
  private general: StoredMessage[] = [];
  /** Per player name, not per connection: joining again or another tab doesn't refill them. */
  private readonly writing = new RateLimit(5, 0.5);
  private readonly asking = new RateLimit(30, 2);
  /** The last request of each player still at work: their requests run one after the other, so messages keep their order. */
  private readonly tails = new Map<string, Promise<void>>();

  constructor(
    readonly store: ChatStore,
    private readonly world: ChatWorld,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** One untrusted CHAT_REQUEST of the player `me` (the key of the session's name). `reply` = to that connection. Never rejects. */
  async handle(me: string, payload: unknown, reply: ChatSend): Promise<void> {
    const request = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
    const base = typeof request.requestId === "number" ? { requestId: request.requestId } : {};
    const writes = request.action === "say" || request.action === "tell";
    let error: ChatError | undefined;
    if (!(writes ? this.writing : this.asking).take(me, this.now())) error = "rate";
    else {
      const run = (this.tails.get(me) ?? Promise.resolve()).then(() => this.carryOut(me, request, reply));
      const tail = run.then(
        () => {},
        () => {},
      );
      this.tails.set(me, tail);
      try {
        error = await run;
      } catch (err) {
        console.error("[chat] request failed", err);
        error = "unavailable";
      }
      if (this.tails.get(me) === tail) this.tails.delete(me);
    }
    reply(CHAT_RESULT, { ...base, ok: !error, ...(error ? { error } : {}) } satisfies ChatResultEvent);
  }

  /** Delete what two players wrote to each other. */
  close(a: string, b: string): void {
    this.store.forget(a, b);
    this.world.send(a, CHAT_CLOSED, { with: this.nameOf(b) } satisfies ChatClosedEvent);
    this.world.send(b, CHAT_CLOSED, { with: this.nameOf(a) } satisfies ChatClosedEvent);
  }

  /** The player is being deleted: so is everything they wrote. `friends` = who they could write to. */
  async forgetPlayer(key: string, friends: readonly string[]): Promise<void> {
    this.general = this.general.filter((message) => message.from !== key);
    for (const friend of friends) this.close(key, friend);
    await this.store.flush();
  }

  private async carryOut(me: string, request: Record<string, unknown>, reply: ChatSend): Promise<ChatError | undefined> {
    switch (request.action) {
      case "get": {
        const friends = await this.world.friendsOf(me);
        await this.world.ready();
        await this.store.load(me, friends);
        reply(CHAT_STATE, this.state(me, friends));
        return;
      }
      case "say": {
        const cleaned = cleanChatText(request.text);
        if ("error" in cleaned) return cleaned.error;
        await this.world.ready();
        if (!this.world.exists(me)) return "no_character";
        const message = nextMessage(this.general.at(-1), me, cleaned.text, this.now());
        this.general = [...this.general, message].slice(-CHAT_HISTORY);
        this.world.broadcast(CHAT_MESSAGE, { channel: "general", message: this.shown(message) } satisfies ChatMessageEvent);
        return;
      }
      case "tell": {
        const cleaned = cleanChatText(request.text);
        if ("error" in cleaned) return cleaned.error;
        const friend = await this.friend(me, request.to);
        if ("error" in friend) return friend.error;
        const { key } = friend;
        const message = this.shown(this.store.append(me, key, cleaned.text));
        for (const [to, other] of [[me, key], [key, me]]) {
          const unread = unreadOf(this.store.get(me, key), to);
          this.world.send(to, CHAT_MESSAGE, { channel: "private", with: this.nameOf(other), message, unread } satisfies ChatMessageEvent);
        }
        return;
      }
      case "open": {
        const friend = await this.friend(me, request.with);
        if ("error" in friend) return friend.error;
        const conversation = this.store.get(me, friend.key);
        reply(CHAT_CONVERSATION, {
          with: this.nameOf(friend.key),
          unread: unreadOf(conversation, me),
          messages: conversation.messages.map((m) => this.shown(m)),
        } satisfies ChatConversationEvent);
        return;
      }
      case "read": {
        const { id } = request;
        if (typeof id !== "number" || !Number.isFinite(id)) return "invalid";
        const friend = await this.friend(me, request.with);
        if ("error" in friend) return friend.error;
        if (!this.store.read(me, friend.key, id)) return;
        const unread = unreadOf(this.store.get(me, friend.key), me);
        this.world.send(me, CHAT_READ, { with: this.nameOf(friend.key), unread } satisfies ChatReadEvent);
        return;
      }
      default:
        return "invalid";
    }
  }

  /** The friend with this name, their conversation loaded. The friendship is checked last: it may end while storage answers. */
  private async friend(me: string, name: unknown): Promise<{ key: string } | { error: ChatError }> {
    const other = normalizeUsername(name);
    if (!other) return { error: "invalid" };
    const key = usernameKey(other);
    if (key === me) return { error: "self" };
    // Asked first too: nobody makes the server read conversations of strangers.
    if (!(await this.world.friendsOf(me)).includes(key)) return { error: "not_friends" };
    await this.world.ready();
    await this.store.load(me, [key]);
    return (await this.world.friendsOf(me)).includes(key) ? { key } : { error: "not_friends" };
  }

  private state(me: string, friends: readonly string[]): ChatState {
    const conversations = friends.flatMap((friend) => {
      const conversation = this.store.get(me, friend);
      const last = conversation.messages.at(-1);
      return last ? [{ with: this.nameOf(friend), unread: unreadOf(conversation, me), last: this.shown(last) }] : [];
    });
    return {
      general: this.general.map((m) => this.shown(m)),
      conversations: conversations.sort((a, b) => b.last.id - a.last.id),
    };
  }

  private shown({ id, from, at, text }: StoredMessage): ChatMessage {
    return { id, from: this.nameOf(from), at, text };
  }

  /** A key is a name too (in lower case), and compares equal to it. */
  private nameOf(key: string): string {
    return this.world.nameOf(key) ?? key;
  }
}

import type { Room } from "@colyseus/sdk";
import {
  CHAT_CLOSED,
  CHAT_CONVERSATION,
  CHAT_HISTORY,
  CHAT_MESSAGE,
  CHAT_READ,
  CHAT_READY,
  CHAT_REQUEST,
  CHAT_RESULT,
  CHAT_STATE,
  usernameKey,
  type ChatClosedEvent,
  type ChatConversationEvent,
  type ChatMessage,
  type ChatMessageEvent,
  type ChatReadEvent,
  type ChatRequest,
  type ChatResultEvent,
  type ChatState,
} from "@boba/shared";

/** An answer that never comes must not keep a message waiting. */
const ANSWER_MS = 12_000;
/** The messages could not be read: ask again after this long. */
const RETRY_MS = 6000;
/** A server that knows the chat says so right after the join: one that is silent this long doesn't know it. */
const READY_MS = 5000;

export interface Conversation {
  /** Name of the friend. */
  with: string;
  unread: number;
  last: ChatMessage | undefined;
  /** Oldest first. Complete only when `loaded`. */
  messages: ChatMessage[];
  loaded: boolean;
}

/**
 * The chat over the presence room (contract: shared/src/chat.ts). It outlives connections like FriendsLink: main.ts
 * attaches every new one, and nothing is sent before that connection's CHAT_READY.
 */
export class ChatLink {
  /** This connection's server knows the chat. */
  ready = false;
  /** False until a server that knows the chat has answered; stays as it is while the connection is lost for a while. */
  available = false;
  /** What was typed and not sent, by username key ("" = general channel). Replaced when the player changes. */
  drafts = new Map<string, string>();
  general: ChatMessage[] = [];

  private room: Room | undefined;
  private me = "";
  private readonly conversations = new Map<string, Conversation>();
  /** CHAT_STATE of this connection is here: from now on messages are added to what we have. */
  private synced = false;
  private asked = false;
  /** Last general message seen on this device: the server doesn't keep that. */
  private generalSeen = 0;
  private readonly loading = new Set<string>();
  /** Conversations whose "read" was refused a moment ago. */
  private readonly readLater = new Set<string>();
  private readonly listeners = new Set<() => void>();
  private readonly waiting = new Map<number, (result: ChatResultEvent) => void>();
  private lastId = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private silence: ReturnType<typeof setTimeout> | undefined;

  constructor(
    /** A message written just now, by anyone (ourselves included). */
    private readonly onMessage: (event: ChatMessageEvent) => void,
    private readonly storage: Pick<Storage, "getItem" | "setItem">,
  ) {}

  /** Follow a fresh connection of the player `name`. Call it before sending Messages.ListOnline. */
  attach(room: Room, name: string) {
    if (usernameKey(name) !== this.me) this.reset();
    else this.disconnect();
    this.me = usernameKey(name);
    this.room = room;
    this.silence = setTimeout(() => {
      this.available = false;
      this.emit();
    }, READY_MS);
    const on = <T>(type: string, handle: (payload: T) => void) =>
      room.onMessage(type, (payload: T) => {
        if (room === this.room) handle(payload);
      });
    on(CHAT_READY, () => {
      clearTimeout(this.silence);
      this.ready = this.available = true;
      if (!this.asked) this.askState();
      this.emit();
    });
    on<ChatState>(CHAT_STATE, (state) => this.applyState(state));
    on<ChatConversationEvent>(CHAT_CONVERSATION, ({ with: name, unread, messages }) => {
      this.conversations.set(usernameKey(name), { with: name, unread, messages, last: messages.at(-1), loaded: true });
      this.emit();
    });
    on<ChatMessageEvent>(CHAT_MESSAGE, (event) => {
      if (this.synced) this.add(event);
      this.emit();
      this.onMessage(event);
    });
    on<ChatReadEvent>(CHAT_READ, ({ with: name, unread }) => {
      const conversation = this.conversation(name);
      if (conversation) conversation.unread = unread;
      this.emit();
    });
    on<ChatClosedEvent>(CHAT_CLOSED, ({ with: name }) => {
      this.conversations.delete(usernameKey(name));
      this.emit();
    });
    on<ChatResultEvent>(CHAT_RESULT, (result) => {
      if (result.requestId !== undefined) this.waiting.get(result.requestId)?.(result);
    });
  }

  /** The connection is gone: the messages stay readable, but nothing can be sent until the next CHAT_READY. */
  disconnect() {
    clearTimeout(this.retry);
    clearTimeout(this.silence);
    this.room = undefined;
    this.ready = this.asked = this.synced = false;
    for (const answer of [...this.waiting.values()]) answer({ ok: false, error: "unavailable" });
    this.emit();
  }

  /** Signed out, or another name: nothing of the previous player may stay. */
  reset() {
    this.me = "";
    this.general = [];
    this.drafts = new Map();
    this.readLater.clear();
    this.conversations.clear();
    this.disconnect();
  }

  /** Undefined = nothing written yet. */
  conversation(name: string): Conversation | undefined {
    return this.conversations.get(usernameKey(name));
  }

  /** Friends with at least one message. */
  get talks(): Conversation[] {
    return [...this.conversations.values()];
  }

  get generalUnread(): number {
    return this.general.filter((m) => m.id > this.generalSeen && !this.isMe(m.from)).length;
  }

  get privateUnread(): number {
    return this.talks.reduce((sum, c) => sum + c.unread, 0);
  }

  isMe(name: string): boolean {
    return usernameKey(name) === this.me;
  }

  /** Write to a friend, or without a name in the general channel. The message itself comes back as CHAT_MESSAGE. */
  write(text: string, to?: string): Promise<ChatResultEvent> {
    return this.request(to === undefined ? { action: "say", text } : { action: "tell", to, text });
  }

  /** Get the messages of a conversation. False = that didn't work. */
  async load(name: string): Promise<boolean> {
    const key = usernameKey(name);
    if (this.loading.has(key)) return true;
    this.loading.add(key);
    const { ok } = await this.request({ action: "open", with: name });
    this.loading.delete(key);
    return ok;
  }

  /** Everything here is on the screen: with a friend, or without a name in the general channel. */
  markSeen(name?: string) {
    if (name === undefined) {
      const last = this.general.at(-1)?.id ?? 0;
      if (last <= this.generalSeen) return;
      this.setGeneralSeen(last);
    } else {
      const conversation = this.conversation(name);
      if (!conversation?.unread || !conversation.loaded || !conversation.last || !this.ready || this.readLater.has(usernameKey(name))) return;
      void this.sendRead(conversation, conversation.last.id);
    }
    this.emit();
  }

  /** Called after every change of the messages or the connection. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async sendRead(conversation: Conversation, id: number) {
    const { unread } = conversation;
    const key = usernameKey(conversation.with);
    conversation.unread = 0; // CHAT_READ confirms it
    const { ok } = await this.request({ action: "read", with: conversation.with, id });
    // Replaced meanwhile (a new message, a new state): that came with the server's number.
    if (ok || this.conversations.get(key) !== conversation) return;
    conversation.unread = unread;
    this.readLater.add(key);
    setTimeout(() => {
      this.readLater.delete(key);
      this.emit(); // an open window tries again
    }, RETRY_MS);
    this.emit();
  }

  private get seenKey() {
    return `boba.chatSeen.${this.me}`;
  }

  private setGeneralSeen(id: number) {
    this.generalSeen = id;
    this.storage.setItem(this.seenKey, String(id));
  }

  private applyState({ general, conversations }: ChatState) {
    this.general = general;
    const seen = this.storage.getItem(this.seenKey);
    // First time on this device: what was said before we came is not news.
    if (seen === null) this.setGeneralSeen(general.at(-1)?.id ?? 0);
    else this.generalSeen = Number(seen) || 0;
    const before = new Map(this.conversations);
    this.conversations.clear();
    for (const c of conversations) {
      const key = usernameKey(c.with);
      // Old messages stay on the screen until load() brings the ones we missed.
      this.conversations.set(key, { ...c, messages: before.get(key)?.messages ?? [], loaded: false });
    }
    this.synced = true;
    this.emit();
  }

  private add(event: ChatMessageEvent) {
    if (event.channel === "general") {
      this.general = [...this.general, event.message].slice(-CHAT_HISTORY);
      return;
    }
    const key = usernameKey(event.with);
    // Not in CHAT_STATE: this is the first message, so we have them all.
    const old = this.conversations.get(key) ?? { messages: [], loaded: true };
    this.conversations.set(key, {
      with: event.with,
      unread: event.unread,
      last: event.message,
      messages: old.loaded ? [...old.messages, event.message].slice(-CHAT_HISTORY) : old.messages,
      loaded: old.loaded,
    });
  }

  private askState() {
    const { room } = this;
    this.asked = true;
    void this.request({ action: "get" }).then((result) => {
      if (result.ok || room !== this.room) return;
      this.retry = setTimeout(() => this.askState(), RETRY_MS);
    });
  }

  private request(request: ChatRequest): Promise<ChatResultEvent> {
    const { room } = this;
    if (!room || !this.ready) return Promise.resolve({ ok: false, error: "unavailable" });
    const requestId = ++this.lastId;
    return new Promise((resolve) => {
      const done = (result: ChatResultEvent) => {
        clearTimeout(timer);
        this.waiting.delete(requestId);
        resolve(result);
      };
      const timer = setTimeout(() => done({ ok: false, error: "unavailable" }), ANSWER_MS);
      this.waiting.set(requestId, done);
      room.send(CHAT_REQUEST, { ...request, requestId });
    });
  }

  /** Something the listeners show has changed. */
  emit() {
    for (const listener of [...this.listeners]) listener();
  }
}

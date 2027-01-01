// Chat on the wire (server: server/src/chat/, PresenceRoom). It works in the lobby and in the game: everything goes
// through the presence room, and the name of that session is the one that speaks.
//
// 1. The client joins the presence room with ChatJoinOptions.chat = CHAT_PROTOCOL (older servers ignore it).
// 2. The server answers CHAT_READY, after the join and after every Messages.ListOnline. It may come more than once.
// 3. Only after CHAT_READY may the client send CHAT_REQUEST: an older server drops clients that send unknown messages.
//    Send { action: "get" } first: the answer is CHAT_STATE. Ask again after every new connection.
//
// Two places: the general channel (everyone online; the last CHAT_HISTORY messages, gone when the server restarts) and
// one private conversation per pair of friends (saved, also delivered to someone who was offline).
// Every tab of a player gets everything, also the messages that player sent: show a message when CHAT_MESSAGE brings it.
// Names are compared with usernameKey(name). Texts are plain text: only ever show them with textContent.
import type { PresenceJoinOptions } from "./social";

/** Raised when a change breaks playing with the version before. */
export const CHAT_PROTOCOL = 1;

/** Longest message, in characters as counted by chatLength. */
export const CHAT_TEXT_MAX = 200;
/** Messages kept in the general channel, and in each private conversation. */
export const CHAT_HISTORY = 50;

/** Options of joinOrCreate(PRESENCE_ROOM_NAME) for a client that knows the chat. */
export interface ChatJoinOptions extends PresenceJoinOptions {
  /** CHAT_PROTOCOL. The server never pushes the messages below to anyone else. */
  chat?: number;
}

/** Server -> client: ChatReadyEvent. */
export const CHAT_READY = "chat_ready";
export interface ChatReadyEvent {
  protocol: number;
}

/** Client -> server: ChatRequest, always answered with CHAT_RESULT. */
export const CHAT_REQUEST = "chat_request";
export type ChatRequest = (
  | /** The answer is CHAT_STATE. */ { action: "get" }
  | /** Write in the general channel. */ { action: "say"; text: string }
  | /** Write to a friend. */ { action: "tell"; to: string; text: string }
  | /** The answer is CHAT_CONVERSATION. Doesn't mark anything as read. */ { action: "open"; with: string }
  | /** Everything up to message `id` of this friend has been seen. */ { action: "read"; with: string; id: number }
) & {
  /** Sent back in the result, to tell answers apart. */
  requestId?: number;
};

export type ChatError = "invalid" | "empty" | "too_long" | "rate" | "self" | "not_friends" | "no_character" | "unavailable";

export const CHAT_ERROR_TEXT: Readonly<Record<ChatError, string>> = {
  invalid: "Thao tác không hợp lệ",
  empty: "Hãy nhập nội dung tin nhắn",
  too_long: `Tin nhắn dài quá (tối đa ${CHAT_TEXT_MAX} ký tự)`,
  rate: "Bạn nhắn nhanh quá, chờ một chút nhé",
  self: "Không thể nhắn cho chính mình",
  not_friends: "Chỉ nhắn riêng được với bạn bè",
  no_character: "Hãy tạo nhân vật trước khi trò chuyện",
  unavailable: "Chưa kết nối được dữ liệu, thử lại sau nhé",
};

/** Server -> the connection that sent CHAT_REQUEST. What the request led to comes right before it. */
export const CHAT_RESULT = "chat_result";
export interface ChatResultEvent {
  requestId?: number;
  ok: boolean;
  error?: ChatError;
}

export interface ChatMessage {
  /** Always growing inside one channel or conversation, also over server restarts. */
  id: number;
  /** Name of who wrote it. */
  from: string;
  /** Ms since epoch, server clock. */
  at: number;
  text: string;
}

export interface ChatConversation {
  /** Name of the friend. */
  with: string;
  /** Their messages we have not read. */
  unread: number;
  last: ChatMessage;
}

/** Server -> client, the answer to "get". It replaces what the client had. */
export const CHAT_STATE = "chat_state";
export interface ChatState {
  /** Oldest first. The server doesn't keep what was read here. */
  general: ChatMessage[];
  /** Friends with at least one message, latest message first. */
  conversations: ChatConversation[];
}

/** Server -> client, the answer to "open". */
export const CHAT_CONVERSATION = "chat_conversation";
export interface ChatConversationEvent {
  with: string;
  unread: number;
  /** Oldest first, all that is kept. */
  messages: ChatMessage[];
}

/** Server -> client: a message written just now (never an old one, so it may show as a bubble over `message.from`). */
export const CHAT_MESSAGE = "chat_message";
export type ChatMessageEvent =
  | { channel: "general"; message: ChatMessage }
  | {
      channel: "private";
      /** The friend, whoever of the two wrote it. */
      with: string;
      message: ChatMessage;
      /** As in ChatConversation, this message included. */
      unread: number;
    };

/** Server -> all tabs of a player who read something. */
export const CHAT_READ = "chat_read";
export interface ChatReadEvent {
  with: string;
  unread: number;
}

/** Server -> client: this conversation is empty now: the friendship ended, one of the two players was deleted, or a
 * new friendship began (which starts with nothing). On both sides, before the FRIEND_STATE of that change. */
export const CHAT_CLOSED = "chat_closed";
export interface ChatClosedEvent {
  with: string;
}

/** Length as limited by CHAT_TEXT_MAX: an emoji made of several code points counts as several. */
export const chatLength = (text: string): number => [...text].length;

/** Control characters, halves of surrogate pairs, and marks that turn the direction of the text around them. */
const UNWANTED = /[\p{Cc}\p{Cs}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
/** Marks on top of each other after the third one: enough of them ("Zalgo") cover the messages around. After NFC no
 * Vietnamese letter needs any and an emoji at most two (keycaps); invisible characters between marks don't end a pile. */
const PILED_MARKS = /((?:\p{M}\p{Cf}*){3})\p{M}[\p{M}\p{Cf}]*/gu;
/** Something one can see. */
const VISIBLE = /[^\p{Cc}\p{Cf}\p{Cs}\p{M}\p{Z}]/u;

/** A text as it is sent on: one line, trimmed. Or why it can't be sent. */
export function cleanChatText(raw: unknown): { text: string } | { error: ChatError } {
  if (typeof raw !== "string") return { error: "invalid" };
  if (raw.length > CHAT_TEXT_MAX * 8) return { error: "too_long" }; // not worth cleaning
  const text = raw.normalize("NFC").replace(/\s/g, " ").replace(UNWANTED, "").replace(PILED_MARKS, "$1").replace(/ +/g, " ").trim();
  if (!VISIBLE.test(text)) return { error: "empty" };
  return chatLength(text) > CHAT_TEXT_MAX ? { error: "too_long" } : { text };
}

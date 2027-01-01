import { Room, ServerError, type Client } from "colyseus";
import {
  CHAT_PROTOCOL,
  CHAT_READY,
  JoinError,
  FRIEND_NOTICE,
  FRIEND_RESULT,
  FRIEND_STATE,
  REPLACED_CLOSE_CODE,
  SOCIAL_PROTOCOL,
  SOCIAL_READY,
  ServerEvents,
  normalizeUsername,
  usernameKey,
  type ChatJoinOptions,
  type ChatReadyEvent,
  type InvitePayload,
  type JoinRequestResultEvent,
  type OnlinePlayer,
  type PinTokenOption,
  type RequestJoinMessage,
  type SocialReadyEvent,
} from "@boba/shared";
import { addChatClient, chat, removeChatClient } from "../chat/service.js";
import { friendState, handleFriendRequest } from "../social/service.js";
import { onSessionsEnd, requirePlayer, stillAllowed } from "./playerAccess.js";

/**
 * Lightweight room every named client joins (lobby or in-game) so the server knows who is online
 * and can push invites to the right player (see Messages.ListOnline / ServerEvents.Online / Invite).
 * It carries no state: everything is message-driven, and it never disposes when the last client leaves.
 */

/** Validated join request (returned by onAuth, available as client.auth). */
interface PresenceAuth {
  name: string;
  key: string;
  /** This client knows friends (PresenceJoinOptions.social): only then it gets their messages. */
  social: boolean;
  /** This client knows the chat (ChatJoinOptions.chat): only then it gets its messages. */
  chat: boolean;
  /** See stillAllowed. */
  pass: number;
  /** Put out, the connection is closing: nothing it still sends counts. */
  ended?: boolean;
}

/** Every connection, older tabs included. */
const connected = new Set<Client>();

/** Username key -> newest connection of that player (a new tab replaces an older one of the same name). */
const online = new Map<string, Client>();

onSessionsEnd((key) => {
  for (const client of connected) {
    const auth = client.auth as PresenceAuth;
    if (auth.key !== key) continue;
    client.auth = { ...auth, social: false, chat: false, ended: true } satisfies PresenceAuth;
    forget(key, client);
    client.leave(REPLACED_CLOSE_CODE);
  }
});

/** Nothing is pushed to this connection any more. */
function forget(key: string, client: Client): void {
  connected.delete(client);
  removeChatClient(key, client);
  // An older (replaced) tab leaving must not drop the newer connection's entry.
  if (online.get(key) === client) online.delete(key);
}

/**
 * Which game room each username key currently plays in. The seats map lives in BobaShopRoom's module,
 * which registers its lookup here — so this module must not import it back (that would be an import cycle).
 */
let seatRoomIdOf: (key: string) => string | undefined = () => undefined;

/** BobaShopRoom (owner of the seats map) registers its key -> room id lookup here. */
export function registerSeatLookup(lookup: (key: string) => string | undefined) {
  seatRoomIdOf = lookup;
}

/**
 * Route a lobby join request to the target game room. BobaShopRoom (owner of the live-rooms
 * registry) registers its handler here — same trick as registerSeatLookup, so this module never
 * imports it back. Returns the refusal reason, or undefined when the request reached the host.
 */
let joinRequestOf: (roomId: string, fromName: string, fromKey: string) => string | undefined = () =>
  "Không tìm thấy phòng";

/** BobaShopRoom registers its roomId -> join-request handler here. */
export function registerJoinRequestHandler(handler: (roomId: string, fromName: string, fromKey: string) => string | undefined) {
  joinRequestOf = handler;
}

/** Push an event to the online player with this username key. Returns false when they aren't online. */
export function sendToPlayer(targetKey: string, event: string, payload: unknown): boolean {
  const client = online.get(targetKey);
  if (!client) return false;
  client.send(event, payload);
  return true;
}

/** Push an invite to the online player with this username key. Returns false when they aren't online. */
export function sendInvite(targetKey: string, payload: InvitePayload): boolean {
  return sendToPlayer(targetKey, ServerEvents.Invite, payload);
}

export const isOnline = (key: string): boolean => online.has(key);

/** Send a friends message to a player's newest connection, unless they are offline or their client doesn't know it. */
function sendSocial(key: string, event: string, payload: unknown): void {
  const client = online.get(key);
  if (client && (client.auth as PresenceAuth).social) client.send(event, payload);
}

/** Send these players (username keys) their friends as they are now. Those offline get them when they come back. */
export function pushFriendStates(keys: string[]): void {
  for (const key of new Set(keys)) void pushFriendState(key);
}

/** `asker` = the connection that asked, which may be an older tab than the one in `online`. */
async function pushFriendState(key: string, asker?: Client): Promise<boolean> {
  const newest = online.get(key);
  const clients = new Set([asker, newest].filter((c): c is Client => !!c && (c.auth as PresenceAuth).social));
  if (!clients.size) return true;
  try {
    const state = await friendState(key);
    for (const client of clients) client.send(FRIEND_STATE, state);
    return true;
  } catch (err) {
    console.error("[social] can't read the friends of a player", err);
    return false;
  }
}

/** Everyone online right now, with the game room they play in when known. */
export function onlineNames(): OnlinePlayer[] {
  return [...online.entries()].map(([key, client]) => ({
    name: (client.auth as PresenceAuth).name,
    roomId: seatRoomIdOf(key),
  }));
}

export class PresenceRoom extends Room {
  /** One shared room for everyone: it outlives its clients and is never recreated empty. */
  autoDispose = false;
  maxClients = 1000;

  /** A valid username, and the token if it has a PIN. Several tabs of the same player may connect at once. */
  async onAuth(_client: Client, options: Partial<ChatJoinOptions & PinTokenOption> = {}): Promise<PresenceAuth> {
    const name = normalizeUsername(options.username);
    if (!name) throw new ServerError(JoinError.BAD_NAME, "Tên không hợp lệ");
    const key = usernameKey(name);
    const pass = await requirePlayer(name, key, options.pinToken);
    const knows = (protocol: unknown) => typeof protocol === "number" && protocol >= 1;
    return { name, key, social: knows(options.social), chat: knows(options.chat), pass };
  }

  onJoin(client: Client) {
    const { name, key, chat: knowsChat, pass } = client.auth as PresenceAuth;
    stillAllowed(name, key, pass);
    connected.add(client);
    if (knowsChat) addChatClient(key, client);
    online.set(key, client); // a newer tab of the same player replaces their older connection
    this.broadcastOnline();
    this.announce(client);
  }

  onLeave(client: Client) {
    forget((client.auth as PresenceAuth).key, client);
    this.broadcastOnline();
  }

  messages = {
    /** Ask for the current online list (it is also broadcast on every join / leave). */
    list_online: (client: Client) => {
      client.send(ServerEvents.Online, onlineNames());
      // Again: what is sent while joining can arrive before the client's handlers are there.
      this.announce(client);
    },
    /** One action on the sender's friends (FRIEND_REQUEST), always for the name of this connection. */
    friend_request: async (client: Client, payload: unknown) => {
      const { key, social } = client.auth as PresenceAuth;
      if (!social) return;
      const { result, refresh, notice, closeChatWith } = await handleFriendRequest(key, payload);
      if (closeChatWith) chat.close(key, closeChatWith);
      // The new lists come before the answer.
      const sent = !refresh.includes(key) || (await pushFriendState(key, client));
      client.send(FRIEND_RESULT, sent || result.outcome ? result : { ...result, ok: false, error: result.error ?? "unavailable" });
      pushFriendStates(refresh.filter((other) => other !== key));
      if (notice) sendSocial(notice.to, FRIEND_NOTICE, notice.notice);
    },
    /** One action in the chat (CHAT_REQUEST), always for the name of this connection. */
    chat_request: async (client: Client, payload: unknown) => {
      const { key, chat: knowsChat } = client.auth as PresenceAuth;
      if (knowsChat) await chat.handle(key, payload, (event, answer) => client.send(event, answer));
    },
    /** Lobby: the sender asks the host of `roomId` to let them in (routed to the game room). */
    request_join: (client: Client, payload: RequestJoinMessage) => {
      const { name, key, ended } = client.auth as PresenceAuth;
      if (ended) return;
      const roomId = typeof payload?.roomId === "string" ? payload.roomId : "";
      const error = joinRequestOf(roomId, name, key);
      if (error) {
        const event: JoinRequestResultEvent = { roomId, ok: false, reason: error };
        client.send(ServerEvents.JoinRequestResult, event);
      }
    },
  };

  /** Tell a client that knows friends, or the chat, that this server does too. */
  private announce(client: Client) {
    const { social, chat: knowsChat } = client.auth as PresenceAuth;
    if (social) client.send(SOCIAL_READY, { protocol: SOCIAL_PROTOCOL } satisfies SocialReadyEvent);
    if (knowsChat) client.send(CHAT_READY, { protocol: CHAT_PROTOCOL } satisfies ChatReadyEvent);
  }

  private broadcastOnline() {
    this.broadcast(ServerEvents.Online, onlineNames());
  }
}

import type { Client } from "colyseus";
import { deleteChat, readChats, writeChats } from "../persistence/ShopStore.js";
import { friendKeys, playerIndex } from "../social/service.js";
import { ChatService } from "./ChatService.js";
import { ChatStore } from "./ChatStore.js";

/** Username key -> all their connections that know the chat: every tab gets every message. */
const clients = new Map<string, Set<Client>>();

export function addChatClient(key: string, client: Client): void {
  const own = clients.get(key) ?? new Set();
  clients.set(key, own.add(client));
}

export function removeChatClient(key: string, client: Client): void {
  const own = clients.get(key);
  if (own?.delete(client) && !own.size) clients.delete(key);
}

export const chat = new ChatService(new ChatStore({ read: readChats, write: writeChats, delete: deleteChat }), {
  friendsOf: friendKeys,
  ready: () => playerIndex.ready(),
  exists: (key) => playerIndex.has(key),
  nameOf: (key) => playerIndex.card(key)?.name,
  send(key, event, payload) {
    for (const client of clients.get(key) ?? []) client.send(event, payload);
  },
  broadcast(event, payload) {
    for (const own of clients.values()) for (const client of own) client.send(event, payload);
  },
});

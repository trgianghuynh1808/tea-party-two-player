// Lobby side of a player's character: read it, create it, and get along with a server from before fashion.
import {
  PLAYER_CHARACTER_PATH,
  PLAYER_FASHION_PATH,
  defaultLegacyCharacter,
  defaultLook,
  getLegacyCharacter,
  type CreateCharacterResponse,
  type Look,
  type PlayerCharacterResponse,
  type PlayerFashionResponse,
} from "@boba/shared";
import { pinToken } from "../ui/pin";

const post = (body: unknown): RequestInit => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** `oldServer`: answered by a server from before fashion, so nobody knows yet whether they have a character. */
export type PlayerProfile = PlayerFashionResponse & { oldServer?: boolean };

/** Throws when the server can't be reached or can't read the player now. */
export async function loadPlayerFashion(endpoint: string, username: string): Promise<PlayerProfile> {
  const read = async (): Promise<PlayerFashionResponse | "unknown"> => {
    const url = new URL(PLAYER_FASHION_PATH, endpoint);
    url.searchParams.set("username", username);
    // An older server's 404 has no CORS header: from another origin that is a network error, not a status.
    const res = await fetch(url, { cache: "no-store" }).catch(() => undefined);
    if (!res || res.status === 404) return "unknown";
    if (!res.ok) throw new Error(`fashion profile: ${res.status}`);
    return res.json();
  };
  const first = await read();
  if (first !== "unknown") return first;
  const old = await loadOldCharacter(endpoint, username);
  // That answered, so the server is up: ask once more before taking it for an older one.
  const second = await read();
  if (second !== "unknown") return second;
  return { created: true, returning: false, oldServer: true, look: old ?? (await registerOldCharacter(endpoint, username)) };
}

/** `gift`: the outfit a returning player picked. false = refused, try again; "pin_required" = the name needs its PIN first. */
export async function createPlayerFashion(endpoint: string, username: string, look: Look, gift?: string): Promise<PlayerFashionResponse | false | "pin_required"> {
  const res = await fetch(new URL(PLAYER_FASHION_PATH, endpoint), post({ username, look, gift, pinToken: pinToken(username) }));
  if (res.status === 401) return "pin_required";
  if (!res.ok) return false;
  const body: CreateCharacterResponse = await res.json();
  return body.created && body; // also when another tab was first (error "created")
}

const plainLook = (characterId: string): Look => defaultLook(getLegacyCharacter(characterId)?.gender === "male" ? "khoa" : "mai");

async function loadOldCharacter(endpoint: string, username: string): Promise<Look | undefined> {
  const url = new URL(PLAYER_CHARACTER_PATH, endpoint);
  url.searchParams.set("username", username);
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`profile: ${res.status}`);
  const { characterId }: PlayerCharacterResponse = await res.json();
  return characterId === null ? undefined : plainLook(characterId);
}

/** An older server lets nobody in without an old character: take the first one. They create a real one once it is updated. */
async function registerOldCharacter(endpoint: string, username: string): Promise<Look> {
  const res = await fetch(new URL(PLAYER_CHARACTER_PATH, endpoint), post({ username, characterId: defaultLegacyCharacter("female").id, pinToken: pinToken(username) }));
  if (!res.ok) throw new Error(`profile: ${res.status}`);
  return plainLook(((await res.json()) as PlayerCharacterResponse).characterId ?? "");
}

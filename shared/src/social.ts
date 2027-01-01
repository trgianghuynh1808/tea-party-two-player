// Leaderboard, player list and friends on the wire (server: server/src/social/, PresenceRoom).
//
// Reading (HTTP, no session needed): GET PLAYERS_PATH and GET LEADERBOARD_PATH. An older server answers 404.
//
// Friends (presence room only, the session's own name is the one that acts):
// 1. The client joins the presence room with PresenceJoinOptions.social = SOCIAL_PROTOCOL (older servers ignore it).
// 2. The server answers SOCIAL_READY, after the join and after every Messages.ListOnline (so a client that sends
//    ListOnline once its handlers are registered never misses it). It may come more than once.
// 3. Only after SOCIAL_READY may the client send FRIEND_REQUEST: an older server drops clients that send unknown messages.
//    Send { action: "get" } first: the answer is FRIEND_STATE.
// Every change pushes a whole new FRIEND_STATE to both players (if online), so the client never patches its lists.
import type { Look } from "./fashion";
import type { JoinOptions } from "./lobby";

/** Raised when a change breaks playing with the version before. */
export const SOCIAL_PROTOCOL = 1;

/** Options of joinOrCreate(PRESENCE_ROOM_NAME). */
export interface PresenceJoinOptions extends Pick<JoinOptions, "username" | "deviceId"> {
  /** SOCIAL_PROTOCOL of a client that knows friends. The server never pushes the messages below to anyone else. */
  social?: number;
}

/** A player as shown in every list. Names are unique by usernameKey(name): use it to compare. */
export interface PlayerCard {
  /** As last typed by the player. */
  name: string;
  level: number;
  /** Saved look (the default character for someone who has not created one yet). */
  look: Look;
}

// ---------------------------------------------------------------- Leaderboard

/** What is ranked. "overall" combines all the others. */
export const LEADERBOARD_METRICS = ["level", "money", "earned", "shopShifts", "restaurantShifts", "fish", "harvests"] as const;
export type LeaderboardMetric = (typeof LEADERBOARD_METRICS)[number];
export const LEADERBOARD_IDS = ["overall", ...LEADERBOARD_METRICS] as const;
export type LeaderboardId = (typeof LEADERBOARD_IDS)[number];

/** Rows per board. */
export const LEADERBOARD_TOP = 50;

/** Tab names. */
export const LEADERBOARD_LABELS: Readonly<Record<LeaderboardId, string>> = {
  overall: "Tổng thể",
  level: "Cấp độ",
  money: "Tiền hiện có",
  earned: "Tổng tiền kiếm được",
  shopShifts: "Ca tiệm trà",
  restaurantShifts: "Ca nhà hàng",
  fish: "Câu cá",
  harvests: "Thu hoạch",
};

/** The overall score in one line, for the UI. */
export const LEADERBOARD_OVERALL_HINT = `Điểm trung bình của ${LEADERBOARD_METRICS.length} mục, mỗi mục chấm 0–100 theo thứ hạng (hạng nhất 100, chưa chơi 0).`;

export interface LeaderboardPlace {
  /** 1 = first. Equal values share a rank (1, 1, 3). */
  rank: number;
  /** overall: 0..100 with one decimal; level: total EXP (the level is in PlayerCard); money, earned: money; others: a count. */
  value: number;
}
export interface LeaderboardRow extends LeaderboardPlace {
  /** Index into LeaderboardResponse.players. */
  player: number;
}
export interface LeaderboardBoard {
  /** Best first, at most LEADERBOARD_TOP. */
  top: LeaderboardRow[];
  /** Where ?username= stands, also below the top; null = not ranked here (value 0, or no such player). */
  me: LeaderboardPlace | null;
  /** How many players are ranked here. */
  ranked: number;
}

/** GET ?username=<optional, whose own places to add> -> LeaderboardResponse; 503 = storage unavailable, try again. */
export const LEADERBOARD_PATH = "/leaderboard";
export interface LeaderboardResponse {
  boards: Record<LeaderboardId, LeaderboardBoard>;
  /** Everyone in any of the tops, once each. */
  players: PlayerCard[];
}

// ---------------------------------------------------------------- Player list

/**
 * GET ?q=<part of a name, accents and case ignored>&offset=&limit=&username=<optional, left out of the list>
 * -> PlayersResponse; 503 = storage unavailable, try again.
 * Online players first, then the latest seen. The order moves while people come and go: when appending pages, skip
 * names already shown.
 */
export const PLAYERS_PATH = "/players";
export const PLAYERS_PAGE = 30;
export const PLAYERS_PAGE_MAX = 60;
export interface PlayerListEntry extends PlayerCard {
  /** When the list was read; ServerEvents.Online keeps it live. */
  online: boolean;
  /** Last time they entered a room (ms since epoch, server clock). */
  lastSeenAt: number;
}
export interface PlayersResponse {
  players: PlayerListEntry[];
  /** Matches in all pages. */
  total: number;
  offset: number;
}

/** A name as compared by the search: no accents, no case ("Đậu Đỏ" -> "dau do"). */
export const foldName = (name: string): string =>
  name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/đ/g, "d");

// ---------------------------------------------------------------- Friends

export const FRIENDS_MAX = 100;
/** Requests one player may have waiting for an answer. */
export const FRIEND_REQUESTS_OUT_MAX = 30;
/** Requests that may wait for one player. */
export const FRIEND_REQUESTS_IN_MAX = 100;

/** Server -> client: SocialReadyEvent. */
export const SOCIAL_READY = "social_ready";
export interface SocialReadyEvent {
  protocol: number;
}

/** Client -> server: FriendRequest, always answered with FRIEND_RESULT. */
export const FRIEND_REQUEST = "friend_request";
export type FriendChange =
  /** Ask to be friends. If they already asked us, this accepts it. */
  | "send"
  /** Take back our own request. */
  | "cancel"
  | "accept"
  | "decline"
  /** End a friendship. */
  | "remove";
/** `requestId` is sent back in the result, to tell answers apart. `name` = the other player. */
export type FriendRequest = ({ action: "get" } | { action: FriendChange; name: string }) & { requestId?: number };

export type FriendError =
  | "invalid"
  | "self"
  | "no_character"
  | "unknown_player"
  | "already_friends"
  | "already_sent"
  | "no_request"
  | "not_friends"
  | "too_many_friends"
  | "too_many_requests"
  | "their_list_full"
  | "cooldown"
  | "rate"
  | "unavailable";

export const FRIEND_ERROR_TEXT: Readonly<Record<FriendError, string>> = {
  invalid: "Thao tác không hợp lệ",
  self: "Không thể kết bạn với chính mình",
  no_character: "Hãy tạo nhân vật trước khi kết bạn",
  unknown_player: "Không tìm thấy người chơi này",
  already_friends: "Hai bạn đã là bạn bè",
  already_sent: "Bạn đã gửi lời mời cho người này rồi",
  no_request: "Lời mời này không còn nữa",
  not_friends: "Hai bạn chưa là bạn bè",
  too_many_friends: `Danh sách bạn đã đầy (tối đa ${FRIENDS_MAX})`,
  too_many_requests: `Bạn có quá nhiều lời mời đang chờ (tối đa ${FRIEND_REQUESTS_OUT_MAX})`,
  their_list_full: "Danh sách của người này đã đầy",
  cooldown: "Bạn vừa mời người này, hãy thử lại sau ít phút",
  rate: "Bạn thao tác nhanh quá, chờ một chút nhé",
  unavailable: "Chưa kết nối được dữ liệu, thử lại sau nhé",
};

/** What a change led to. "send" gives "friends" when the other player had already asked. */
export type FriendOutcome = "sent" | "cancelled" | "friends" | "declined" | "removed";

/** Server -> the sender of FRIEND_REQUEST. On success the new FRIEND_STATE comes right before it. */
export const FRIEND_RESULT = "friend_result";
export interface FriendResultEvent {
  requestId?: number;
  ok: boolean;
  /** Not set for "get". */
  outcome?: FriendOutcome;
  error?: FriendError;
}

export interface FriendEntry extends PlayerCard {
  /** When the friendship or the request began (ms since epoch, server clock). */
  at: number;
  /** As in PlayerListEntry. Left out by servers from before this field. */
  lastSeenAt?: number;
}
/** Server -> client: everything about the player's friends. Who is online comes from ServerEvents.Online. */
export const FRIEND_STATE = "friend_state";
export interface FriendState {
  /** By name. */
  friends: FriendEntry[];
  /** Requests waiting for our answer, newest first. */
  incoming: FriendEntry[];
  /** Our requests waiting for theirs, newest first. */
  outgoing: FriendEntry[];
}

/** Server -> client, to show at once: someone asked us ("request") or became our friend ("accepted"). */
export const FRIEND_NOTICE = "friend_notice";
export interface FriendNotice {
  type: "request" | "accepted";
  from: PlayerCard;
}

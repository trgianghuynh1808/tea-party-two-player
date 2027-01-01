// Player PINs: 4 digits that keep a username to whoever set them first. Contract between server and client.
//
// - POST PIN_PATH.status tells whether a name has a PIN and whether this device's token still opens it.
// - POST PIN_PATH.set (a name without a PIN) and PIN_PATH.login (the right PIN) answer with a device token. The client
//   keeps it and sends it as `pinToken` (PinTokenOption) wherever it acts for that name.
// - A name without a PIN works without a token. Resetting a PIN (admin) ends every token given for it.
// - A server from before PINs answers 404 to all of them; this one never does, so 404 = go on without a PIN.
// - Names are compared like saves: usernameKey(normalizeUsername(name)).

export const PIN_LENGTH = 4;

/** All POST with a JSON body; every answer, errors included, is JSON. */
export const PIN_PATH = {
  /** PinStatusRequest -> PinStatusResponse */
  status: "/player-pin/status",
  /** PinRequest -> PinTokenResponse */
  set: "/player-pin/set",
  /** PinRequest -> PinTokenResponse */
  login: "/player-pin/login",
} as const;

/** The device token, in join options and in the JSON body of HTTP requests. Never in a URL. */
export interface PinTokenOption {
  pinToken?: string;
}

export interface PinStatusRequest extends PinTokenOption {
  username: string;
}

export interface PinStatusResponse {
  hasPin: boolean;
  /** May this device play under the name: it has no PIN, or the token sent is valid. */
  authorized: boolean;
}

export interface PinRequest {
  username: string;
  /** Exactly PIN_LENGTH digits, as text: "0042". */
  pin: string;
}

export interface PinTokenResponse {
  pinToken: string;
}

/** `error` of an answer that is not 200, with its HTTP status. */
export const PIN_ERROR_STATUS = {
  /** Unreadable body. */
  bad_request: 400,
  bad_name: 400,
  bad_pin: 400,
  /** login: not the PIN of this name. */
  wrong_pin: 401,
  /** Any request for a name: it has a PIN and the token is missing or no longer valid. Forget the token and ask for the PIN. */
  pin_required: 401,
  /** set: the name has a PIN already (someone was faster): ask for it instead. */
  already_set: 409,
  /** login: the name has no PIN (an admin reset it): offer to set one. */
  no_pin: 409,
  /** Too many tries for this name or from this network: wait `retryAfterMs`. */
  locked: 429,
  /** Storage can't be read right now: try again, and keep the token. */
  pin_unavailable: 503,
} as const;

export type PinErrorCode = keyof typeof PIN_ERROR_STATUS;

export interface PinErrorResponse {
  error: PinErrorCode;
  /** wrong_pin: wrong tries left before the name is locked for a while. */
  triesLeft?: number;
  /** locked, and a wrong_pin that locked the name: how long until the next try (ms). */
  retryAfterMs?: number;
}

/** Errors of rooms (next to JoinError), for a name with a PIN. */
export const PinJoinError = {
  /** Like pin_required. */
  PIN_REQUIRED: 4217,
  /** Like pin_unavailable. */
  PIN_UNAVAILABLE: 4218,
} as const;

/** Is this a well-formed PIN (not: the right one)? */
export const isPin = (raw: unknown): raw is string => typeof raw === "string" && raw.length === PIN_LENGTH && /^[0-9]+$/.test(raw);

import "./style.css";
import "./stacked.css";
import Phaser from "phaser";
import { Callbacks, Client, CloseCode, ErrorCode, type Room } from "@colyseus/sdk";
import {
  GamePhase,
  JOIN_REQUEST_EXPIRES_MS,
  JoinError,
  MINIGAME_PROTOCOL,
  Messages,
  PRESENCE_ROOM_NAME,
  PinJoinError,
  REPLACED_CLOSE_CODE,
  ROOMS_PATH,
  ROOMS_POLL_MS,
  ROOM_NAME,
  ROOM_TITLE_MAX,
  SERVER_PORT,
  SMALL_ROOM_PLAYERS,
  SOCIAL_PROTOCOL,
  ServerEvents,
  USERNAME_MAX,
  USERNAME_MIN,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  normalizeUsername,
  usernameKey,
  type InvitePayload,
  type JoinRequestEvent,
  type MapTravelResultEvent,
  type JoinRequestGoneEvent,
  type JoinRequestResultEvent,
  type JoinOptions,
  type OnlinePlayer,
  type PinTokenOption,
  CHAT_PROTOCOL,
  type Area,
  type ChatJoinOptions,
  type ChatMessageEvent,
  type RoomInfo,
  type RoomsResponse,
} from "@boba/shared";
import type { BobaShopState } from "@boba/shared/schema";
import { FORCE_TOUCH_PARAM, ignoreDomPresses, isTouchDevice } from "./input/TouchControls";
import { loadCustomCatalog } from "./customCatalog";
import { AREA_EVENT, BUILD_MODE_EVENT, BUILD_TOOL_EVENT, DECORATE_MODE_EVENT, LOAD_PROGRESS_EVENT, MINIGAME_GATE_EVENT, PLAYER_PROFILE_EVENT, SCENE_READY_EVENT, ShopScene, type ShopSceneData } from "./scenes/ShopScene";
import { forgetDrawnScene } from "./scenes/drawnScene";
import { MiniGamePanel } from "./ui/MiniGamePanel";
import { BuildPanel, BUILD_ROTATE } from "./ui/BuildPanel";
import { initForceLandscape, isFullscreen, isPageRotated, layoutRect, patchPhaserForRotation, toLayout } from "./forceLandscape";
import { DECOR_ROTATE, DecorPanel, PALETTE_DRAG_START } from "./ui/DecorPanel";
import { OrdersPanel } from "./ui/OrdersPanel";
import { buildRecipeGuide } from "./ui/RecipeGuide";
import { ShiftOverlay } from "./ui/ShiftOverlay";
import { TEST_MODE_PARAM, installTestHook, isTestMode } from "./testHook";
import { initUpdateChecker } from "./updateChecker";
import { initNoelLobby } from "./noel/NoelLobby";
import { initTetLobby } from "./tet/TetLobby";
import { isNoelThemeOn } from "./noel/noelRules";
import { isTetThemeOn } from "./tet/tetRules";
import { EventGift } from "./ui/EventGift";
import { FishingPanel } from "./ui/FishingPanel";
import { ActionMenu } from "./ui/ActionButton";
import { bindPopover } from "./ui/popover";
import { DanceButton } from "./ui/DanceButton";
import { TantrumButton } from "./ui/TantrumButton";
import { SleepButton } from "./ui/SleepButton";
import { CarryButton } from "./ui/CarryButton";
import { CradleButton } from "./ui/CradleButton";
import { HugButton } from "./ui/HugButton";
import { KissButton } from "./ui/KissButton";
import { buildGraphicsPanel, showSlowHint, watchFrameRate } from "./ui/GraphicsPanel";
import { FishGuide } from "./ui/FishGuide";
import { FarmPanel } from "./ui/FarmPanel";
import { LivestockPanel } from "./ui/LivestockPanel";
import { SERVER_NOW_KEY } from "./scenes/FarmView";
import { InvitePanel } from "./ui/InvitePanel";
import { InvitePopup } from "./ui/InvitePopup";
import { PinPanel } from "./ui/PinPanel";
import { pinStep, pinToken, sendPin } from "./ui/pin";
import { JoinRequestPopup } from "./ui/JoinRequestPopup";
import { OtherProfilePopup, ProfilePanel } from "./ui/ProfilePanel";
import { FriendsLink } from "./ui/friendsLink";
import { FriendsPanel, type FriendsTab } from "./ui/FriendsPanel";
import { LeaderboardPanel } from "./ui/LeaderboardPanel";
import { ChatLink } from "./ui/chatLink";
import { ChatPanel, countText } from "./ui/ChatPanel";
import { ChatBubbles, type Figure } from "./ui/ChatBubbles";
import { CHARACTER_BODY_PX, FEET_Y } from "./scenes/characterArt";
import { hideSocialToast, isSocialToastShown, showSocialToast } from "./ui/socialToast";
import { MapArt } from "./ui/map/mapArt";
import { MapPanel } from "./ui/map/MapPanel";
import { MiniMap } from "./ui/map/MiniMap";
import { WeatherHud } from "./ui/WeatherHud";
import { BASES, defaultLook, type Look } from "@boba/shared";
import { CharacterCreator } from "./ui/CharacterCreator";
import { LookPreview } from "./fashion/LookPreview";
import { createPlayerFashion, loadPlayerFashion } from "./fashion/playerProfile";
import { lookOf } from "./fashion/playerView";
import { setNpcHatSource } from "./fashion/npcLooks";
import { fashionComposer } from "./fashion/sceneFashion";
import { WardrobeLink } from "./fashion/wardrobeLink";

initUpdateChecker();
initNoelLobby();
initTetLobby();
// Customers, waiters and the chef wear the event's hat while its decorations are up (at Tet customers wear áo dài too).
setNpcHatSource(() => (isTetThemeOn() ? "khan_van" : isNoelThemeOn() ? "non_noel" : undefined));

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const lobby = $<HTMLElement>("lobby");
const gameScreen = $<HTMLElement>("game-screen");
const nameForm = $<HTMLFormElement>("name-form");
const usernameInput = $<HTMLInputElement>("username-input");
const lobbyMain = $<HTMLElement>("lobby-main");
const helloName = $<HTMLElement>("hello-name");
const lobbyCharPreview = $<HTMLElement>("lobby-char-preview");
const lobbyCharName = $<HTMLElement>("lobby-char-name");
const changeNameBtn = $<HTMLButtonElement>("change-name-btn");
const roomList = $<HTMLUListElement>("room-list");
const createForm = $<HTMLFormElement>("create-form");
const roomNameInput = $<HTMLInputElement>("room-name-input");
const createBtn = $<HTMLButtonElement>("create-btn");
const lobbyStatus = $<HTMLParagraphElement>("lobby-status");
const lobbyError = $<HTMLParagraphElement>("lobby-error");
const roomTitle = $<HTMLElement>("room-title");
const playerCountLabel = $<HTMLElement>("player-count");
const fashionBtn = $<HTMLButtonElement>("fashion-btn");
const inviteBtn = $<HTMLButtonElement>("invite-btn");
const invitePopupRoot = $<HTMLElement>("invite-popup");
const joinRequestPopupRoot = $<HTMLElement>("join-request-popup");
const leaveBtn = $<HTMLButtonElement>("leave-btn");
const fullscreenBtn = $<HTMLButtonElement>("fullscreen-btn");
const ordersRoot = $<HTMLElement>("orders-panel");
const decorRoot = $<HTMLElement>("decor-panel");
const buildBtn = $<HTMLButtonElement>("build-btn");
const buildRoot = $<HTMLElement>("build-panel");
const shiftOverlayRoot = $<HTMLElement>("shift-overlay");
const fishingPanelRoot = $<HTMLElement>("fishing-panel");
const hudRow = $<HTMLElement>("hud-row");
const menuBtn = $<HTMLButtonElement>("menu-btn");
const emoteBtn = $<HTMLButtonElement>("emote-btn");
const shiftBtn = $<HTMLButtonElement>("shift-btn");
const stopActionBtn = $<HTMLButtonElement>("stop-action-btn");
const danceBtn = $<HTMLButtonElement>("dance-btn");
const tantrumBtn = $<HTMLButtonElement>("tantrum-btn");
const sleepBtn = $<HTMLButtonElement>("sleep-btn");
const carryBtn = $<HTMLButtonElement>("carry-btn");
const cradleBtn = $<HTMLButtonElement>("cradle-btn");
const hugBtn = $<HTMLButtonElement>("hug-btn");
const kissBtn = $<HTMLButtonElement>("kiss-btn");
const fishGuideRoot = $<HTMLElement>("fish-guide");
const farmPanelRoot = $<HTMLElement>("farm-panel");
const gameWrap = $<HTMLElement>("game-wrap");
const gameLoading = $<HTMLElement>("game-loading");
const gameLoadingBar = $<HTMLElement>("game-loading-bar");
const modal = $<HTMLElement>("modal");
const modalCard = modal.querySelector<HTMLElement>(".modal-card")!;
const modalTitle = $<HTMLElement>("modal-title");
const modalBody = $<HTMLElement>("modal-body");
const modalClose = $<HTMLButtonElement>("modal-close");

// Game server address:
// - VITE_SERVER_URL if set (client hosted separately from the server);
// - dev (Vite on :5173): the Colyseus server on this host at SERVER_PORT;
// - production build: served by the game server itself, so use the same origin.
const endpoint: string =
  import.meta.env.VITE_SERVER_URL ||
  (import.meta.env.DEV ? `${location.protocol}//${location.hostname}:${SERVER_PORT}` : location.origin);
const client = new Client(endpoint);

let game: Phaser.Game | undefined;
let currentRoom: Room<BobaShopState> | undefined;
let ordersPanel: OrdersPanel | undefined;
let shiftOverlay: ShiftOverlay | undefined;
let stopFrameWatch: (() => void) | undefined;
let fishingPanel: FishingPanel | undefined;
/** The seven action buttons, plus the compact layout's grid toggle and stop button. */
let actionMenu: ActionMenu | undefined;
let fishGuide: FishGuide | undefined;
let farmPanel: FarmPanel | undefined;
let livestockPanel: LivestockPanel | undefined;
/** The mini game gate: list of games and invites. */
let miniGamePanel: MiniGamePanel | undefined;
let decorPanel: DecorPanel | undefined;
let decorating = false;
/** The single "Xây" button is on: the panel and controller follow the area (yard: Build, shop/restaurant/house: Decorate). */
let buildOn = false;
/** Area the local player is in (module level so the Xây button can follow it). */
let currentArea: Area = "shop";
/** Rooms with furniture: "Xây" decorates there. */
const isDecorArea = (area: Area) => area === "shop" || area === "restaurant" || area === "house";
/** Places without orders to look at: the side panel shows something else (or nothing) instead. */
const hidesOrders = (area: Area) => area === "pond" || area === "farm" || area === "house" || area === "livestock" || area === "minigame";
let buildPanel: BuildPanel | undefined;
let building = false;
/** Last build tool picked ("" = none; the panel is rebuilt for every room). */
let buildTool = "";
/** The host's invite panel while its modal is open. */
let invitePanel: InvitePanel | undefined;
/** The local player's profile HUD (corner button + popup), shown while in a room. */
let profilePanel: ProfilePanel | undefined;
let miniMap: MiniMap | undefined;
let mapPanel: MapPanel | undefined;
let weatherHud: WeatherHud | undefined;
/** The wardrobe ("👗 Thời trang"), while in a room. */
let wardrobe: WardrobeLink | undefined;
let eventGift: EventGift | undefined;
/** Another player's profile popup while its modal is open (T129), with the sessionId it shows. */
let otherProfile: { popup: OtherProfilePopup; sessionId: string } | undefined;
/** The leaderboard or friends panel while its modal is open. */
let socialPanel: LeaderboardPanel | FriendsPanel | undefined;
/** The chat window while it is open. */
let chatPanel: ChatPanel | undefined;
/** What the players of the room just said, over their heads. */
let chatBubbles: ChatBubbles | undefined;

// Presence room (who is online + invite push). Kept in step with the username: joined after picking
// a name (lobby or in-game), rejoined when the name changes or the connection drops.
let onlinePlayers: OnlinePlayer[] = [];
let presenceRoom: Room | undefined;
/** Username key the presence connection speaks for; undefined = signed out (name form open). */
let presenceKey: string | undefined;
let presenceRetry: ReturnType<typeof setTimeout> | undefined;


// Keep the ?touch=1 debug flag across URL rewrites so a refresh still forces touch controls.
const forceTouch = new URLSearchParams(location.search).get(FORCE_TOUCH_PARAM) === "1";
/** ?room=<roomId>: kept while playing so a refresh comes straight back (see tryRejoinFromUrl). */
const ROOM_PARAM = "room";
let invitedRoomId = new URLSearchParams(location.search).get(ROOM_PARAM) ?? undefined;

/** ?test=1 doesn't ask names without a PIN to set one, unless ?pin=1 is there too. Names with a PIN always need it. */
const PIN_PARAM = "pin";
const testsPin = isTestMode && new URLSearchParams(location.search).get(PIN_PARAM) === "1";

/** Rewrite the URL: ?room=<id> while in a room (a refresh lands back in it), plus ?touch=1 / ?test=1 if set. */
function setUrl(roomId?: string) {
  const params = new URLSearchParams();
  if (roomId) params.set(ROOM_PARAM, roomId);
  if (forceTouch) params.set(FORCE_TOUCH_PARAM, "1");
  if (isTestMode) params.set(TEST_MODE_PARAM, "1");
  if (testsPin) params.set(PIN_PARAM, "1");
  const query = params.toString();
  history.replaceState(null, "", location.pathname + (query ? `?${query}` : ""));
}

// ---------------------------------------------------------------- Username

const USERNAME_KEY = "boba.username";
const DEVICE_KEY = "boba.deviceId";

// Only a name with a server-confirmed character can activate lobby and presence.
let username: string | undefined;
/** Creating the character of a name that has none yet. */
let creator: { name: string; screen: CharacterCreator } | undefined;
/** Setting or entering the PIN of a name that is not signed in yet. */
let pinPanel: PinPanel | undefined;
/** When a room last asked for the PIN. */
let pinRefusedAt = 0;
const PIN_REFUSED_AGAIN_MS = 10_000;
/** The own character as shown in the lobby. */
let myLook: Look = defaultLook(BASES[0].id);
let lobbyPreview: LookPreview | undefined;
let profileVersion = 0;
/** The name was looked up on a server from before fashion: ask again before playing, it may be updated by now. */
let askProfileAgain = false;
const lookupBtn = $<HTMLButtonElement>("lookup-name-btn");

/** Random id for this browser: lets the same name from the same browser replace a stale tab. */
const deviceId: string = (() => {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    // crypto.randomUUID needs a secure context (not plain-http LAN): fall back to Math.random.
    id = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
})();

usernameInput.maxLength = USERNAME_MAX;
roomNameInput.maxLength = ROOM_TITLE_MAX;

nameForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const name = normalizeUsername(usernameInput.value);
  if (!name) {
    lobbyError.textContent = `Tên dài ${USERNAME_MIN}–${USERNAME_MAX} ký tự, chỉ gồm chữ, số, khoảng trắng và _ . -`;
    return;
  }
  if (!lookupBtn.disabled && !nameForm.hidden) void requestProfile(name);
});

function resetName(error = "") {
  profileVersion++;
  usernameInput.value = username ?? creator?.name ?? usernameInput.value;
  username = undefined;
  closeCreator();
  closePin();
  localStorage.removeItem(USERNAME_KEY);
  lookupBtn.disabled = false;
  lookupBtn.textContent = "Tiếp tục";
  showLobby(error);
  usernameInput.focus();
}
changeNameBtn.addEventListener("click", () => resetName());
usernameInput.addEventListener("input", () => {
  if (lookupBtn.disabled) resetName();
});

/**
 * Look the name up: on to the lobby, or first its PIN (`pinDone`: that is settled), then a character (new names, and
 * players from before fashion).
 */
async function requestProfile(name: string, pinDone = false) {
  const version = ++profileVersion;
  lookupBtn.disabled = true;
  lookupBtn.textContent = "Đang tra cứu…";
  lobbyError.textContent = "";
  try {
    const step = pinDone ? "ok" : await pinStep(endpoint, name);
    if (version !== profileVersion) return;
    if (step === "login" || (step === "set" && (!isTestMode || testsPin))) return openPin(name, step);
    const profile = await loadPlayerFashion(endpoint, name);
    if (version !== profileVersion) return;
    askProfileAgain = !!profile.oldServer;
    if (profile.created) signIn(name, profile.look);
    else openCreator(name, profile.returning);
  } catch {
    if (version !== profileVersion) return;
    closePin();
    showLobby("Không tải được hồ sơ. Bấm Tiếp tục để thử lại.");
  } finally {
    if (version === profileVersion) {
      lookupBtn.disabled = false;
      lookupBtn.textContent = "Tiếp tục";
    }
  }
}

function openPin(name: string, step: "set" | "login") {
  closePin();
  usernameInput.value = name; // for the way back
  pinPanel = new PinPanel({
    username: name,
    step,
    submit: (pin) => sendPin(endpoint, step, name, pin),
    onDone: () => void requestProfile(name, true),
    onChanged: () => void requestProfile(name),
    onSkip: () => void requestProfile(name, true),
    onBack: () => resetName(),
  });
  showLobby();
  lobbyError.before(pinPanel.el);
  pinPanel.focus();
}

function closePin() {
  pinPanel?.destroy();
  pinPanel = undefined;
}

/** The server no longer takes this device's token (or it has none): sign out and ask for the PIN. */
function pinRefused(name: string) {
  // Right after we asked: old and new servers are taking turns (a deploy). Leave the next try to the player.
  const again = Date.now() - pinRefusedAt < PIN_REFUSED_AGAIN_MS;
  pinRefusedAt = Date.now();
  resetName(again ? "Chưa kiểm tra được mã PIN. Bấm Tiếp tục để thử lại nhé." : "");
  localStorage.setItem(USERNAME_KEY, name); // still who plays here
  if (!again) void requestProfile(name);
}

function signIn(name: string, look: Look = myLook) {
  closeCreator();
  closePin();
  myLook = look;
  username = name;
  localStorage.setItem(USERNAME_KEY, name);
  showLobby();
}

function openCreator(name: string, returning: boolean) {
  closeCreator();
  closePin();
  const version = profileVersion;
  const screen = new CharacterCreator(fashionComposer(), {
    username: name,
    returning,
    onCreate: async ({ look, gift }) => {
      const made = await createPlayerFashion(endpoint, name, look, gift);
      if (made === "pin_required" && version === profileVersion) pinRefused(name);
      if (!made || made === "pin_required") return { ok: false, error: "failed" };
      if (version === profileVersion) signIn(name, made.look);
      return { ok: true };
    },
    // Not created: the next visit asks again.
    onBack: () => resetName(),
  });
  creator = { name, screen };
  showLobby();
  screen.mount();
}

function closeCreator() {
  creator?.screen.destroy();
  creator = undefined;
}

// ---------------------------------------------------------------- Lobby (room list)

let busy = false;
/** undefined = not loaded yet / server unreachable. */
let rooms: RoomInfo[] | undefined;
/** Server clock minus ours (ms), from the last room list: room ages use the server's time. */
let clockOffset = 0;
/** The server's clock now (ms): garden deadlines are absolute server times. */
const serverNow = () => Date.now() + clockOffset;
let lobbyPollTimer: ReturnType<typeof setTimeout> | undefined;
/** What the room list currently shows: it is only rebuilt when this changes, so a click isn't lost mid-refresh. */
let renderedRoomsKey = "";
/** Room we've asked to join (waiting for the host's answer): its "Xin vào" button stays disabled. */
let pendingJoinRoomId: string | undefined;
/** Gives up on that request by ourselves if the server's answer never arrives. */
let pendingJoinTimer: ReturnType<typeof setTimeout> | undefined;
/** The server answers an expired request itself: only give up this long after it should have. */
const PENDING_JOIN_SLACK_MS = 3000;
/** Sticky lobby message (e.g. a declined join request) — shown until the player acts again. */
let lobbyNotice = "";

const timeFormat = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" });

/** "14:32 · 5 phút trước" (server clock). */
function describeCreated(createdAt: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() + clockOffset - createdAt) / 60_000));
  const ago =
    minutes < 1 ? "vừa tạo" : minutes < 60 ? `${minutes} phút trước` : `${Math.floor(minutes / 60)} giờ ${minutes % 60} phút trước`;
  return `${timeFormat.format(createdAt)} · ${ago}`;
}

function setBusy(on: boolean) {
  busy = on;
  changeNameBtn.disabled = on;
  renderRooms();
}

const isMyName = (name: string) => !!username && usernameKey(name) === usernameKey(username);
/** We still have a seat in that room. */
const isSeated = (room: RoomInfo) => room.players.some((p) => isMyName(p.name));
/** Rooms we may walk into without asking: our seat is there, or we opened it (and left while a guest stayed). */
const isMine = (room: RoomInfo) => isSeated(room) || isMyName(room.hostName ?? "");

function renderRooms() {
  createBtn.disabled = busy;
  roomNameInput.placeholder = username ? `Phòng của ${username}` : "Tên phòng";
  if (!rooms) {
    lobbyStatus.textContent = "Đang kết nối server… (lần đầu có thể mất ~1 phút)";
    roomList.replaceChildren();
    renderedRoomsKey = "";
    return;
  }
  lobbyStatus.textContent =
    lobbyNotice ||
    (pendingJoinRoomId ? "Đã gửi lời xin vào…" : rooms.length ? "" : "Chưa có phòng nào, tạo phòng mới nhé!");
  const key = JSON.stringify([
    busy,
    username,
    !!presenceRoom,
    pendingJoinRoomId,
    rooms.map((r) => [r.id, r.name, r.players, describeCreated(r.createdAt)]),
  ]);
  if (key === renderedRoomsKey) return;
  renderedRoomsKey = key;
  roomList.replaceChildren(
    ...rooms.map((room) => {
      const li = document.createElement("li");
      li.className = "room-item";
      const mine = isMine(room);
      const full = room.players.length >= room.maxPlayers;

      const info = document.createElement("div");
      info.className = "room-info";
      const title = document.createElement("strong");
      title.textContent = room.name;
      const who = document.createElement("span");
      who.className = "room-players";
      who.textContent = room.players.length
        ? room.players.map((p) => `${p.online ? "🟢" : "💤"} ${p.name}`).join("  ")
        : "Trống";
      const created = document.createElement("span");
      created.className = "room-created";
      created.textContent = `🕒 ${describeCreated(room.createdAt)}`;
      info.append(title, who, created);

      const count = document.createElement("span");
      count.className = "room-count";
      count.textContent = `${room.players.length}/${room.maxPlayers}`;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn small" + (mine ? " primary" : "");
      if (mine) {
        btn.textContent = "Vào lại";
        const noSeat = full && !isSeated(room);
        btn.disabled = busy || noSeat;
        btn.title = noSeat ? "Phòng đã đủ người" : "Vào lại phòng của bạn";
        btn.addEventListener("click", () => void enter(() => client.joinById<BobaShopState>(room.id, joinOptions())));
      } else {
        // Someone else's private room: ask its host to let us in (the request travels via presence).
        const pending = pendingJoinRoomId === room.id;
        btn.textContent = "Xin vào";
        btn.disabled = busy || full || pending || !presenceRoom;
        btn.title = full ? "Phòng đã đủ người" : pending ? "Đang chờ chủ phòng duyệt" : "Gửi lời xin vào phòng";
        btn.addEventListener("click", () => requestJoin(room.id));
      }

      li.classList.toggle("mine", mine);
      li.append(info, count, btn);
      return li;
    }),
  );
}

/** Ask the host of that room to let us in: the request and the answer travel via the presence room. */
function requestJoin(roomId: string) {
  const presence = presenceRoom;
  if (!presence || busy) return;
  lobbyNotice = "";
  setPendingJoin(roomId);
  presence.send(Messages.RequestJoin, { roomId });
  renderRooms();
}

/** Remember (or forget) the room whose host we are waiting for. */
function setPendingJoin(roomId?: string) {
  clearTimeout(pendingJoinTimer);
  pendingJoinRoomId = roomId;
  if (!roomId) return;
  pendingJoinTimer = setTimeout(
    () => endPendingJoin("Chủ phòng chưa trả lời, xin lại sau nhé"),
    JOIN_REQUEST_EXPIRES_MS + PENDING_JOIN_SLACK_MS,
  );
}

/** The request came to nothing: say why and open the "Xin vào" buttons again. */
function endPendingJoin(reason: string) {
  setPendingJoin();
  lobbyNotice = reason;
  renderRooms();
}

/** Poll the room list while the lobby is visible (also wakes a sleeping free-tier server). */
async function pollLobby() {
  clearTimeout(lobbyPollTimer);
  if (lobby.hidden || !username) return;
  const version = profileVersion;
  try {
    const res = await fetch(`${endpoint}${ROOMS_PATH}`, { cache: "no-store" });
    if (res.ok) {
      const body = (await res.json()) as RoomsResponse;
      if (version !== profileVersion) return;
      rooms = body.rooms;
      if (Number.isFinite(body.now)) clockOffset = body.now - Date.now();
    }
  } catch {
    if (version !== profileVersion) return;
    rooms = undefined; // server asleep or unreachable: keep trying
  }
  if (lobby.hidden || !username) return;
  renderRooms();
  tryRejoinFromUrl();
  lobbyPollTimer = setTimeout(() => void pollLobby(), ROOMS_POLL_MS);
}

/** Show the lobby: the name form first if we don't have a username yet. */
function showLobby(error = "") {
  // Back at the lobby: any join request we sent is moot now.
  setPendingJoin();
  lobbyNotice = "";
  document.body.classList.remove("in-game");
  closeModal();
  gameScreen.hidden = true;
  lobby.hidden = false;
  lobbyError.textContent = error;
  nameForm.hidden = !!username || !!creator || !!pinPanel;
  lobbyMain.hidden = !username;
  if (username) {
    helloName.textContent = username;
    if (!lobbyPreview) lobbyCharPreview.append((lobbyPreview = new LookPreview(fashionComposer(), myLook)).el);
    else lobbyPreview.setLook(myLook);
    lobbyCharName.textContent = BASES.find((b) => b.id === myLook.base)?.name ?? "";
  } else closeLobbyPreview();
  setBusy(false);
  setUrl(invitedRoomId);
  void syncPresence();
  if (!username) {
    clearTimeout(lobbyPollTimer);
    return;
  }
  void pollLobby();
}

/** It turns all the time: only kept while the lobby is on screen. */
function closeLobbyPreview() {
  lobbyPreview?.destroy();
  lobbyPreview = undefined;
}

/**
 * Refreshed while in a room (?room=): once the room list is in, rejoin if we still have a seat there or it is our own room.
 * Anyone else opening the link just stays in the lobby — rooms are invite-only now. E2e (?test=1,
 * server runs DEBUG_WARP=1) joins any room id straight away so the old specs keep working.
 */
function tryRejoinFromUrl() {
  if (!invitedRoomId || !username || busy) return;
  const roomId = invitedRoomId;
  if (isTestMode) {
    invitedRoomId = undefined;
    return void enter(() => client.joinById<BobaShopState>(roomId, joinOptions()));
  }
  if (!rooms) return;
  const room = rooms.find((r) => r.id === roomId);
  if (!room) return; // not in the list (yet): decide on a later poll
  invitedRoomId = undefined;
  if (isMine(room)) void enter(() => client.joinById<BobaShopState>(roomId, joinOptions()));
  else setUrl(); // someone else's room (or our seat is gone): drop the stale link param
}

function joinOptions(roomName?: string): JoinOptions {
  return { username: username!, deviceId, pinToken: pinToken(username!), roomName, eventGifts: true, livestock: true, minigame: MINIGAME_PROTOCOL, houses: true, houseWalls: true, tet: true, bigRoom: true };
}

function describeError(err: unknown): string {
  const e = err as { code?: number; message?: string };
  switch (e?.code) {
    case JoinError.BAD_NAME:
    case JoinError.NAME_TAKEN:
    case JoinError.ROOM_FULL:
    case JoinError.SHOP_UNAVAILABLE:
    case JoinError.NOT_INVITED:
    case JoinError.CHARACTER_REQUIRED:
      return e.message ?? "Không vào được phòng.";
    case PinJoinError.PIN_REQUIRED:
      return "Cần nhập lại mã PIN. Bạn về sảnh rồi nhập mã nhé.";
    case PinJoinError.PIN_UNAVAILABLE:
      return "Chưa kiểm tra được mã PIN, thử lại sau giây lát nhé.";
    case ErrorCode.MATCHMAKE_INVALID_ROOM_ID:
      return "Phòng này không còn nữa.";
  }
  if (err instanceof TypeError || e?.message?.toLowerCase().includes("fetch")) {
    return `Không kết nối được server (${endpoint}). Server đã chạy chưa?`;
  }
  return e?.message || "Có lỗi xảy ra, thử lại nhé.";
}

/** Custom furniture catalog, fetched once before the first join (panels and textures are built after it). */
let customCatalogLoaded: Promise<void> | undefined;

async function enter(action: () => Promise<Room<BobaShopState>>, onFail?: (err: unknown) => void) {
  if (busy || !username) return;
  const name = username;
  setBusy(true);
  lobbyError.textContent = "";
  try {
    // Portal-added furniture must be in the catalog before the panels and the scene preload are built.
    customCatalogLoaded ??= loadCustomCatalog(endpoint);
    await customCatalogLoaded;
    if (askProfileAgain) {
      const profile = await loadPlayerFashion(endpoint, name);
      askProfileAgain = !!profile.oldServer;
      if (!profile.created) {
        username = undefined; // the creator signs in again
        return openCreator(name, profile.returning);
      }
    }
    startGame(await action());
  } catch (err) {
    console.error(err);
    lobbyError.textContent = describeError(err);
    const code = (err as { code?: number })?.code;
    if (code === JoinError.CHARACTER_REQUIRED) {
      resetName();
      void requestProfile(name);
      return;
    }
    if (code === PinJoinError.PIN_REQUIRED) {
      if (username === name) pinRefused(name);
      return;
    }
    if (code === JoinError.NAME_TAKEN) {
      // Pick another name.
      resetName(lobbyError.textContent);
      return;
    }
    setUrl();
    setBusy(false);
    void pollLobby();
    onFail?.(err);
  }
}

createForm.addEventListener("submit", (e) => {
  e.preventDefault();
  void enter(() => client.create<BobaShopState>(ROOM_NAME, joinOptions(roomNameInput.value)));
});

// ---------------------------------------------------------------- Game

function startGame(room: Room<BobaShopState>) {
  currentRoom = room;
  // The closure reads `game` lazily: at call time the game has booted and the scene exists.
  const slowHint = () => showSlowHint(gameWrap, openGraphics);
  installTestHook(room, () => game?.scene.getScene("ShopScene") as ShopScene | undefined, slowHint);
  if (!isTestMode) stopFrameWatch = watchFrameRate(() => !gameLoading.hidden, slowHint);
  clearTimeout(lobbyPollTimer);
  setUrl(room.roomId); // a refresh comes straight back into this room
  roomNameInput.value = "";
  lobby.hidden = true;
  closeLobbyPreview();
  closeChat();
  gameScreen.hidden = false;
  document.body.classList.add("in-game");

  const data: ShopSceneData = { room };
  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: "game",
    width: WORLD_WIDTH,
    height: WORLD_HEIGHT,
    backgroundColor: "#f6efe6",
    // Scale the fixed 960×600 world to fit the available area (phones, small windows), letterboxed.
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      max: { width: WORLD_WIDTH * 1.5, height: WORLD_HEIGHT * 1.5 },
    },
    // Ask for the discrete GPU where there is one (laptops with two GPUs); no effect on the canvas size.
    render: { powerPreference: "high-performance" },
    // The built-in effects (glow, blur...) are not used, and their buffers alone take over 50 MB of GPU memory.
    disablePreFX: true,
    disablePostFX: true,
    // Target 60 fps without a hard limit: Phaser's `limit` drops frames on 60 Hz displays
    // (the smoothed delta is compared with 16.67 ms and often falls just under it), which makes walking stutter.
    fps: { target: 60 },
  });
  game.registry.set(SERVER_NOW_KEY, serverNow);
  patchPhaserForRotation(game);
  ignoreDomPresses(game);
  game.scale.on(Phaser.Scale.Events.RESIZE, placeHud);
  chatBubbles = new ChatBubbles(gameWrap, game.canvas, () => drawnFigures(room));
  game.events.on(Phaser.Core.Events.POST_RENDER, () => chatBubbles?.update());
  // T146: the loading overlay covers the canvas until the scene has built its first frame (reset on every start).
  gameLoadingBar.style.width = "0%";
  gameLoading.hidden = false;
  game.events.on(LOAD_PROGRESS_EVENT, (p: number) => {
    gameLoadingBar.style.width = `${Math.round(Math.min(1, Math.max(0, p)) * 100)}%`;
  });
  game.events.once(SCENE_READY_EVENT, () => {
    placeHud();
    gameLoadingBar.style.width = "100%";
    gameLoading.hidden = true;
    eventGift?.ready();
  });
  game.scene.add("ShopScene", ShopScene, true, data);
  // "?" on an order: how to make that drink / dish.
  ordersPanel = new OrdersPanel(ordersRoot, room, (id) => {
    const guide = buildRecipeGuide(id);
    if (guide) openModal("📖 Cách làm", guide);
  });
  shiftOverlay = new ShiftOverlay(shiftOverlayRoot, room, shiftBtn);
  // The pond's own overlay: clock, start button, reel bar, summary (shown while at the pond).
  fishingPanel = new FishingPanel(fishingPanelRoot, room);
  // Things the characters do (dance, sleep, carry each other...).
  const actions = [
    new DanceButton(danceBtn, room),
    new TantrumButton(tantrumBtn, room),
    new SleepButton(sleepBtn, room),
    new CarryButton(carryBtn, room),
    new CradleButton(cradleBtn, room),
    new HugButton(hugBtn, room),
    new KissButton(kissBtn, room),
  ];
  actionMenu = new ActionMenu(actions, emoteBtn, stopActionBtn, closeEmotes);
  // The pond's fish & rod guide in the sidebar (replaces the orders list there).
  fishGuide = new FishGuide(fishGuideRoot, room);
  // The garden's own panel: plots, shop and warehouse (shown while in the garden).
  farmPanel = new FarmPanel(farmPanelRoot, room, serverNow);
  livestockPanel = new LivestockPanel(farmPanelRoot, room, serverNow);
  miniGamePanel = new MiniGamePanel(room, (busy) => {
    shiftOverlay?.setCovered(busy);
    eventGift?.setCovered(busy);
  });
  // The local player's profile HUD: corner button (avatar, level, EXP bar) + popup in the modal.
  profilePanel = new ProfilePanel(room);
  hudRow.prepend(profilePanel.button);
  profilePanel.button.addEventListener("click", () => {
    openModal("👤 Hồ sơ nhân vật", profilePanel!.popup);
    profilePanel!.render();
    profilePanel!.button.blur();
  });
  // Weather widget (T139): season, day/night and a countdown, top centre.
  weatherHud = new WeatherHud(room);
  wardrobe = new WardrobeLink(room);
  hudRow.append(weatherHud.node);
  // The little map under the buttons of the side panel, and the big one it opens.
  const mapArt = new MapArt(() => room.state);
  const drawnAt = (sessionId: string) => (game?.scene.getScene("ShopScene") as ShopScene | undefined)?.playerRenderInfo(sessionId) ?? undefined;
  miniMap = new MiniMap(room, mapArt, drawnAt, () => {
    closeMap();
    closeMenu();
    closeEmotes();
    mapPanel = new MapPanel(room, mapArt, drawnAt, closeMap);
    gameScreen.append(mapPanel.node);
    mapPanel.start();
  });
  $("menu-btn").closest(".panel-header")!.after(miniMap.node);
  room.onMessage(ServerEvents.MapTravelResult, (e: MapTravelResultEvent) => mapPanel?.arrived(e));
  // Gift card of a running event (Noel, Tet); waits for the loading overlay to go.
  eventGift = new EventGift(gameWrap, room);
  decorPanel = new DecorPanel(
    decorRoot,
    room,
    (e) => game?.events.emit(PALETTE_DRAG_START, e),
    () => game?.events.emit(DECOR_ROTATE),
  );

  const $state = Callbacks.get(room);
  $state.listen("roomName", (name) => (roomTitle.textContent = name || "Tiệm Trà Bé Ngọc Giang"));
  const renderPlayerCount = () => (playerCountLabel.textContent = `${room.state.players.size}/${room.state.maxPlayers || SMALL_ROOM_PLAYERS}`);
  $state.onAdd("players", renderPlayerCount);
  $state.onRemove("players", renderPlayerCount);
  $state.listen("maxPlayers", renderPlayerCount);

  buildPanel = new BuildPanel(
    buildRoot,
    room,
    (tool) => {
      buildTool = tool;
      game?.events.emit(BUILD_TOOL_EVENT, tool);
    },
    () => game?.events.emit(BUILD_ROTATE),
  );

  // Decorating happens between shifts, inside a building: the host manages all furniture, guests may only
  // add new pieces (paid from their own wallet). Building is on the host's land outside the shop: anyone
  // (paying from their own wallet), any time.
  let amHost = false;
  /** Private rooms: only the host can invite, so the button stays disabled for guests. */
  const updateInviteBtn = () => {
    inviteBtn.disabled = !amHost;
    inviteBtn.title = amHost
      ? "Mời bạn bè đang online vào phòng"
      : `Chỉ chủ phòng (${room.state.hostName || "chủ phòng"}) mới mời được`;
  };
  updateInviteBtn();
  const updateDecorateBtn = () => {
    const playing = room.state.phase === GamePhase.Playing;
    const host = room.state.hostName || "chủ phòng";
    const area = currentArea;
    const inYard = area === "yard" || area === "farm";
    const inBuilding = isDecorArea(area);
    // Yard and garden: any time (Build). Tea shop / restaurant / house: only between shifts. Pond: nothing to build or decorate.
    buildBtn.disabled = !(inYard || (inBuilding && !playing));
    buildBtn.title = amHost
      ? inYard
        ? area === "farm"
          ? "Xây trên đất trống trong vườn (không xây lên đất trồng)"
          : "Xây nhà trên đất trống"
        : inBuilding
          ? playing
            ? "Trang trí chỉ làm được ngoài giờ ca"
            : area === "restaurant"
              ? "Trang trí nhà hàng (ngoài giờ ca)"
              : area === "house"
                ? "Trang trí nhà của bạn (ngoài giờ ca)"
                : "Trang trí quán (ngoài giờ ca)"
          : "Khu này không có gì để xây hay trang trí"
      : inYard
        ? area === "farm"
          ? `Xây giúp ${host} trong vườn (không xây lên đất trồng), trả bằng ví của bạn`
          : `Xây giúp ${host} trên đất trống, trả bằng ví của bạn`
        : inBuilding
          ? playing
            ? "Trang trí chỉ làm được ngoài giờ ca"
            : `Trang trí giúp ${host} (ngoài giờ ca), tiền trừ ví của bạn, chỉ thêm đồ mới`
          : "Khu này không có gì để xây hay trang trí";
    if (buildBtn.disabled && buildOn) setBuildMode(false);
    else syncBuildSub(true);
  };
  game.events.on(AREA_EVENT, (next: Area) => {
    currentArea = next;
    updateDecorateBtn();
    shiftOverlay?.setArea(next);
    fishingPanel?.setArea(next);
    fishGuide?.setArea(next);
    farmPanel?.setArea(next);
    livestockPanel?.setArea(next);
    miniGamePanel?.setArea(next);
    placeChatButton();
    // On a small screen it would cover the climb that starts now. What was typed stays (ChatLink.drafts).
    if (next === "minigame" && window.matchMedia("(max-height: 560px), (max-width: 820px)").matches) closeChat();
    buildBtn.hidden = next === "minigame";
    profilePanel?.setArea(next);
    weatherHud?.setArea(next);
    buildPanel?.setArea(next);
    decorPanel?.setArea(next);
    // At the pond the fish & rod guide replaces the orders; in the garden the farm panel does.
    ordersRoot.hidden = hidesOrders(next) || buildOn;
  });
  game.events.on(MINIGAME_GATE_EVENT, (atGate: boolean) => miniGamePanel?.setAtGate(atGate));
  // Clicking another player's character opens their profile; it closes if they leave the room.
  game.events.on(PLAYER_PROFILE_EVENT, (sessionId: string) => {
    const other = room.state.players.get(sessionId);
    if (!other || sessionId === room.sessionId) return;
    closeModal();
    const popup = new OtherProfilePopup(room, sessionId);
    otherProfile = { popup, sessionId };
    openModal(`👤 Hồ sơ của ${other.name}`, popup.popup);
    popup.refresh();
  });
  $state.onRemove("players", (_player, sessionId) => {
    if (otherProfile?.sessionId === sessionId) closeModal();
  });
  $state.listen("phase", updateDecorateBtn);
  $state.listen("hostName", updateDecorateBtn);
  $state.onAdd("players", (player, sessionId) => {
    if (sessionId !== room.sessionId) return;
    fashionBtn.hidden = !wardrobe?.supported;
    $state.listen(player, "host", (host) => {
      amHost = host;
      updateDecorateBtn();
      updateInviteBtn();
    });
  });

  // A lobby player asked to join: the host answers with Đồng ý / Từ chối (join-request popup).
  room.onMessage(ServerEvents.JoinRequest, (payload: JoinRequestEvent) => joinRequestPopup.show(payload));
  room.onMessage(ServerEvents.JoinRequestGone, ({ from }: JoinRequestGoneEvent) => joinRequestPopup.remove(from));
  room.onLeave((code) => {
    if (room !== currentRoom) return; // already left via the "Rời" button
    // The room we are moving to has our seat already: switchRoom takes over as soon as its join settles.
    if (switching?.from === room && code === REPLACED_CLOSE_CODE) {
      switching.released = true;
      return;
    }
    stopGame();
    setUrl();
    // CONSENTED = we clicked "Rời"; REPLACED = our name joined again from another tab / device.
    if (code === REPLACED_CLOSE_CODE) return showLobby("Bạn đã vào lại từ tab hoặc thiết bị khác.");
    showLobby(code === CloseCode.CONSENTED || code === CloseCode.NORMAL_CLOSURE ? "" : "Mất kết nối với phòng.");
  });
}

/** Where the letterboxed canvas sits in #game-wrap, as CSS variables: the compact HUD lines up with what it draws. */
function placeHud() {
  if (!game?.canvas) return;
  const wrap = layoutRect(gameWrap);
  const canvas = layoutRect(game.canvas);
  gameWrap.style.setProperty("--canvas-x", `${canvas.left - wrap.left}px`);
  gameWrap.style.setProperty("--canvas-y", `${canvas.top - wrap.top}px`);
  gameWrap.style.setProperty("--world-px", `${canvas.width / WORLD_WIDTH}px`);
}

/** Half a name's height (world px). */
const NAME_HALF_HEIGHT = 9;

/** Everyone of the room as drawn right now, for the speech bubbles. */
function drawnFigures(room: Room<BobaShopState>): Map<string, Figure> {
  const figures = new Map<string, Figure>();
  const scene = game?.scene.getScene("ShopScene") as ShopScene | undefined;
  for (const [sessionId, player] of room.state?.players ?? []) {
    const head = scene?.headPoint(sessionId);
    const at = scene?.playerRenderInfo(sessionId);
    if (!scene || !head || !at) continue;
    const onPage = (y: number) => {
      const p = scene.worldScreenPoint(at.x, y);
      return toLayout(p.x, p.y).y;
    };
    const feet = onPage(at.y + FEET_Y);
    const body = feet - onPage(at.y + FEET_Y - CHARACTER_BODY_PX);
    const name = onPage(at.y + at.nameY + NAME_HALF_HEIGHT); // under the feet where people stand close
    // The name is about 6px a letter on every screen; a climber only has a number.
    const half = Math.max(body * 0.4, currentArea === "minigame" ? 0 : player.name.length * 3.2);
    figures.set(sessionId, { x: head.x, left: head.x - half, right: head.x + half, top: head.y, bottom: Math.max(feet, head.y + body / 2, name) });
  }
  return figures;
}

/** The big map goes away; the little one keeps the sheet it shows. */
function closeMap() {
  mapPanel?.destroy();
  mapPanel = undefined;
}

function stopGame() {
  closeMap();
  miniMap?.destroy();
  miniMap = undefined;
  chatBubbles?.destroy();
  chatBubbles = undefined;
  otherProfile?.popup.destroy();
  otherProfile = undefined;
  stopFrameWatch?.();
  stopFrameWatch = undefined;
  gameWrap.querySelector(".graphics-hint")?.remove();
  joinRequestPopup.hide(); // a pending join request can't be answered once we leave the room
  // destroy() alone only tells DESTROY, and the scene cleans up (window listeners...) on SHUTDOWN.
  game?.scene.stop("ShopScene");
  game?.destroy(true);
  forgetDrawnScene();
  game = undefined;
  ordersPanel?.destroy();
  delete window.__GAME__;
  shiftOverlay?.destroy();
  decorPanel?.destroy();
  decorPanel = undefined;
  if (decorating) setDecorating(false);
  buildPanel?.destroy();
  buildPanel = undefined;
  if (building) setBuilding(false);
  setBuildMode(false);
  currentArea = "shop";
  placeChatButton();
  shiftOverlay = undefined;
  fishingPanel?.destroy();
  fishingPanel = undefined;
  actionMenu?.destroy();
  actionMenu = undefined;
  closeMenu();
  fishGuide?.destroy();
  fishGuide = undefined;
  farmPanel?.destroy();
  farmPanel = undefined;
  livestockPanel?.destroy();
  livestockPanel = undefined;
  miniGamePanel?.destroy();
  miniGamePanel = undefined;
  buildBtn.hidden = false;
  profilePanel?.destroy();
  profilePanel = undefined;
  // The lobby shows the clothes we left in.
  const me = currentRoom?.state?.players?.get(currentRoom.sessionId);
  if (me?.look) myLook = lookOf(me);
  wardrobe?.destroy();
  wardrobe = undefined;
  fashionBtn.hidden = true;
  weatherHud?.destroy();
  weatherHud = undefined;
  eventGift?.destroy();
  eventGift = undefined;
  ordersPanel = undefined;
  currentRoom = undefined;
}

// Compact layout: the ☰ menu (room, invite, fullscreen, leave) and the 💃 action grid open from the panel header.
const closeMenu = bindPopover(menuBtn, $("game-menu"));
const closeEmotes = bindPopover(emoteBtn, $("action-bar"));

leaveBtn.addEventListener("click", () => {
  const room = currentRoom;
  // Back to the lobby right away: the server's close handshake can take seconds behind a proxy
  // (e.g. Render), so don't make the player wait for it. The leave finishes in the background.
  stopGame();
  setUrl();
  showLobby();
  void room?.leave().catch(() => {});
});

fashionBtn.addEventListener("click", async () => {
  fashionBtn.blur(); // keep Space / WASD for the game
  if (fashionBtn.disabled) return;
  fashionBtn.disabled = true;
  const ok = await wardrobe?.open();
  fashionBtn.disabled = false;
  if (ok === false) openModal("👗 Thời trang", Object.assign(document.createElement("p"), { textContent: "Chưa mở được tủ đồ, thử lại nhé." }));
});

inviteBtn.addEventListener("click", () => {
  if (!currentRoom || inviteBtn.disabled) return;
  // Ask for the freshest list; presence broadcasts keep the panel up to date while it is open.
  presenceRoom?.send(Messages.ListOnline);
  invitePanel = new InvitePanel(currentRoom, username!, onlinePlayers);
  openModal("🤝 Mời bạn vào phòng", invitePanel.root);
  inviteBtn.blur(); // keep Space / WASD for the game
});

/** Graphics levels: from the lobby, the room's menu (any time, also during a shift) and the slow-device line. */
function openGraphics() {
  openModal("🎨 Đồ hoạ", buildGraphicsPanel());
}
for (const id of ["graphics-btn", "lobby-graphics-btn"]) {
  const btn = $<HTMLButtonElement>(id);
  btn.addEventListener("click", () => {
    openGraphics();
    btn.blur(); // keep Space / WASD for the game
  });
}

// ---------------------------------------------------------------- Leaderboard and friends (lobby and game)

/** Friends of the signed-in player; follows the presence connection (syncPresence). */
const friends = new FriendsLink(
  ({ type, from }) => {
    if (socialPanel instanceof FriendsPanel) return; // the open lists show it
    const asked = type === "request";
    showSocialToast(asked ? `👋 ${from.name} muốn kết bạn với bạn` : `🎉 ${from.name} đã là bạn của bạn`, () => openFriends(asked ? "requests" : "friends"));
  },
  ({ incoming }) => {
    if (!incoming.length || socialPanel instanceof FriendsPanel || isSocialToastShown()) return;
    showSocialToast(`👋 Bạn có ${incoming.length} lời mời kết bạn`, () => openFriends("requests"));
  },
);

/** The chat of the signed-in player; follows the presence connection like `friends`. */
const chat = new ChatLink(onChatMessage, localStorage);

function setBadge(id: string, count: number) {
  if (count) $(id).dataset.badge = countText(count);
  else delete $(id).dataset.badge;
}

/** Friend requests and unread messages. ☰ stands for the buttons in it, but only for what is meant for this player. */
function renderBadges() {
  const waiting = friends.incoming.length;
  for (const id of ["friends-btn", "lobby-friends-btn"]) setBadge(id, waiting);
  const unread = chat.privateUnread + chat.generalUnread;
  for (const id of ["chat-btn", "chat-hud-btn", "lobby-chat-btn"]) setBadge(id, unread);
  setBadge("menu-btn", waiting + (document.body.classList.contains("chat-in-menu") ? chat.privateUnread : 0));
}
friends.subscribe(renderBadges);
chat.subscribe(renderBadges);

/** No chat with a server that doesn't know it (an older one, for minutes during a deploy). */
function showChat() {
  document.body.classList.toggle("chat-off", !chat.available);
  if (!chat.available) closeChat();
}
chat.subscribe(showChat);
showChat();

/**
 * Small screens: the chat button stands in the HUD row over the game, except where it would cover something: names on
 * the dock, the climb, and windows too narrow for the row. There it is in ☰.
 */
function placeChatButton() {
  const narrow = window.innerWidth < 600 && !isPageRotated();
  document.body.classList.toggle("chat-in-menu", narrow || currentArea === "pond" || currentArea === "minigame");
  renderBadges();
}
window.addEventListener("resize", placeChatButton);
window.addEventListener("page-rotation", placeChatButton);
placeChatButton();

/** Someone wrote just now: over their head if they are in this room, else a notice for a private message. */
function onChatMessage(event: ChatMessageEvent) {
  const { message } = event;
  const room = currentRoom;
  /** Session of a player in this room. */
  const here = (name: string) => [...(room?.state?.players ?? [])].find(([, p]) => usernameKey(p.name) === usernameKey(name))?.[0];
  const secret = event.channel === "private";
  const speaker = here(message.from);
  // What we write to a friend elsewhere is nothing the other player here could answer.
  if (speaker && (!secret || here(event.with))) return chatBubbles?.say(speaker, message.text, secret);
  if (!secret || chat.isMe(message.from) || chatPanel || isSocialToastShown()) return;
  // No notices over a shift, the pond or a climb: the number on the button waits.
  if (room && (room.state?.phase === GamePhase.Playing || currentArea === "pond" || currentArea === "minigame")) return;
  const start = [...message.text].slice(0, 40).join("");
  showSocialToast(`💬 ${message.from}: ${start}${start === message.text ? "" : "…"}`, () => openChat(message.from));
}

function openChat(friend?: string) {
  if (!username || !chat.available) return;
  closeModal();
  hideSocialToast();
  if (chatPanel) return chatPanel.show(friend);
  // Straight to who is waiting for an answer.
  const waiting = chat.talks.filter((c) => c.unread).sort((a, b) => (b.last?.at ?? 0) - (a.last?.at ?? 0))[0];
  chatPanel = new ChatPanel(chat, friends, { close: closeChat, findFriends: () => openFriends("players") }, friend ?? waiting?.with);
  chatPanel.mount();
}

function closeChat() {
  const panel = chatPanel;
  chatPanel = undefined;
  panel?.destroy();
}

/** Enter opens the chat and Esc closes it while nothing else has the keys (inside the chat ChatPanel does that). */
window.addEventListener(
  "keydown",
  (e) => {
    if (e.target !== document.body || e.repeat || !username || !chat.available) return;
    if (document.querySelector(".modal:not([hidden]), .invite-popup:not([hidden]), .fw-wardrobe, #update-modal")) return;
    if (e.key === "Enter") {
      e.preventDefault();
      if (chatPanel) chatPanel.focus();
      else openChat();
    } else if (e.key === "Escape" && chatPanel) {
      e.stopPropagation();
      closeChat();
    }
  },
  true,
);

function openFriends(tab?: FriendsTab) {
  if (!username) return;
  closeModal();
  hideSocialToast();
  if (isTouchDevice()) closeChat(); // it covers most of a phone
  const panel = (socialPanel = new FriendsPanel(endpoint, username, friends, serverNow, { link: chat, open: openChat }, tab));
  openModal("👥 Bạn bè", panel.root);
}

function openLeaderboard() {
  if (!username) return;
  closeModal();
  const panel = (socialPanel = new LeaderboardPanel(endpoint, username));
  openModal("🏆 Bảng xếp hạng", panel.root);
}

for (const [ids, open] of [
  [["leaderboard-btn", "lobby-leaderboard-btn"], openLeaderboard],
  [["friends-btn", "lobby-friends-btn"], () => openFriends()],
  [["chat-btn", "chat-hud-btn", "lobby-chat-btn"], () => (chatPanel ? closeChat() : openChat())],
] as const) {
  for (const id of ids) {
    const btn = $<HTMLButtonElement>(id);
    btn.addEventListener("click", () => {
      open();
      btn.blur(); // keep Space / WASD for the game
    });
  }
}

// ---------------------------------------------------------------- Modal (menu on phones, decoration shop)

function openModal(title: string, content: HTMLElement) {
  modalTitle.textContent = title;
  modalBody.replaceChildren(content);
  // Leaderboard and friends set the card's size (social.css).
  if (content.dataset.panel) modalCard.dataset.panel = content.dataset.panel;
  else delete modalCard.dataset.panel;
  modal.hidden = false;
}

function closeModal() {
  modal.hidden = true;
  modalBody.replaceChildren();
  invitePanel?.destroy();
  invitePanel = undefined;
  otherProfile?.popup.destroy();
  otherProfile = undefined;
  socialPanel?.destroy();
  socialPanel = undefined;
}

modalClose.addEventListener("click", closeModal);
modal.addEventListener("click", (e) => {
  if (e.target === modal) closeModal(); // tap on the backdrop
});
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !modal.hidden) closeModal();
});

// ---------------------------------------------------------------- Presence room (online list + invites)

/** Popup for an invite pushed through presence: fixed overlay over both the lobby and the game. */
const invitePopup = new InvitePopup(invitePopupRoot, acceptInvite, () => {});

/** Popup (host side) for a lobby player asking to join this room: answer with Đồng ý / Từ chối. */
const joinRequestPopup = new JoinRequestPopup(joinRequestPopupRoot, (target, accept) => {
  currentRoom?.send(Messages.RespondJoin, { target, accept });
});

/** Moving out of the room `from` to another; `released` = the old room already let us go (the new one took our seat). */
let switching: { from: Room<BobaShopState>; released: boolean } | undefined;

/** The invited player agreed: join with the one-time token, leaving the room they're in only once they got in. */
function acceptInvite(payload: InvitePayload) {
  if (!username) return;
  if (currentRoom?.roomId === payload.roomId) return; // in already
  // Another join is still under way: keep the invite on screen instead of dropping it.
  if (switching || (busy && !currentRoom)) return invitePopup.show(payload);
  const join = () => client.joinById<BobaShopState>(payload.roomId, { ...joinOptions(), inviteToken: payload.token });
  if (currentRoom) void switchRoom(currentRoom, payload, join);
  else void enter(join, (err) => {
    // The lobby shows the reason too, but only the popup can use the invite again.
    if (isRoomFull(err)) showInviteFailure(payload, err);
  });
}

const isRoomFull = (err: unknown) => (err as { code?: number })?.code === JoinError.ROOM_FULL;

/** Only a full room leaves the invite usable for another try (the server hands the token back). */
function showInviteFailure(payload: InvitePayload, err: unknown) {
  if (!invitePopupRoot.hidden) return; // another invite came in meanwhile: it stays answerable
  invitePopup.showFailure(payload, describeError(err), isRoomFull(err));
}

/** Move to another room: the current one (and its running shift) stays ours until the new join succeeds. */
async function switchRoom(old: Room<BobaShopState>, payload: InvitePayload, join: () => Promise<Room<BobaShopState>>) {
  const name = username;
  const move = (switching = { from: old, released: false });
  try {
    const next = await join();
    switching = undefined;
    // Meanwhile we left the old room ourselves, and went on to something else: that choice wins.
    if (currentRoom !== old && (currentRoom || busy || username !== name)) return void next.leave().catch(() => {});
    if (currentRoom === old) {
      stopGame();
      if (!move.released) void old.leave().catch(() => {});
    }
    closeModal();
    startGame(next);
  } catch (err) {
    switching = undefined;
    console.error(err);
    if (move.released && currentRoom === old) {
      // The new room took our seat, then the connection broke: neither room is ours to show.
      stopGame();
      setUrl();
      return showLobby(describeError(err));
    }
    showInviteFailure(payload, err);
  }
}

/**
 * Keep the presence room in step with the username: every named client joins it (lobby or in-game)
 * so the server knows who is online and can push invites to the right player. Rejoined when the name
 * changes or the connection drops; left entirely while the name form is open.
 */
async function syncPresence() {
  clearTimeout(presenceRetry);
  const nameKey = username ? usernameKey(username) : undefined;
  if (!nameKey) {
    invitePopup.hide();
    friends.reset();
    chat.reset();
    closeChat();
    hideSocialToast();
    presenceKey = undefined;
    const old = presenceRoom;
    presenceRoom = undefined;
    void old?.leave().catch(() => {});
    return;
  }
  if (presenceRoom && nameKey === presenceKey) return; // already connected as this name
  const stale = presenceRoom; // renamed: the old connection speaks for the old name
  presenceRoom = undefined;
  void stale?.leave().catch(() => {});
  try {
    const room = await client.joinOrCreate(PRESENCE_ROOM_NAME, {
      username: username!,
      deviceId,
      social: SOCIAL_PROTOCOL,
      chat: CHAT_PROTOCOL,
      pinToken: pinToken(username!),
    } satisfies ChatJoinOptions & PinTokenOption);
    // Renamed (or signed out) while joining: this connection is nobody's now, drop it.
    if (!username || usernameKey(username) !== nameKey) return void room.leave().catch(() => {});
    presenceRoom = room;
    presenceKey = nameKey;
    renderRooms(); // the "Xin vào" buttons wait for this connection
    room.onMessage(ServerEvents.Online, (players: OnlinePlayer[]) => {
      onlinePlayers = players;
      invitePanel?.update(players);
      if (room === presenceRoom) friends.setOnline(players);
    });
    room.onMessage(ServerEvents.Invite, (payload: InvitePayload) => {
      if (room !== presenceRoom) return;
      // auto = the host accepted our own join request: join straight away if we still wait for that room
      // in the lobby. An answer that comes after we moved on asks first.
      const waiting = !currentRoom && !busy && pendingJoinRoomId === payload.roomId;
      if (payload.auto && pendingJoinRoomId === payload.roomId) setPendingJoin();
      if (payload.auto && waiting) acceptInvite(payload);
      else invitePopup.show(payload);
    });
    room.onMessage(ServerEvents.JoinRequestResult, (payload: JoinRequestResultEvent) => {
      // Only refusals arrive here (accepts come back as an auto invite).
      if (payload.ok || !pendingJoinRoomId) return;
      // About a request we no longer wait for. A server older than this client doesn't say which room: take it as ours.
      if (payload.roomId && payload.roomId !== pendingJoinRoomId) return;
      endPendingJoin(payload.reason || "Không xin được vào phòng, thử lại sau nhé.");
    });
    friends.attach(room, username);
    chat.attach(room, username);
    room.onLeave(() => {
      if (presenceRoom !== room) return; // replaced by a newer connection of ours
      friends.disconnect();
      chat.disconnect();
      presenceRoom = undefined;
      presenceKey = undefined;
      // Dropped (network, server restart): try again while we still have a name.
      presenceRetry = setTimeout(() => void syncPresence(), 5000);
    });
    // Our own join broadcast may have arrived before the handlers above were registered: ask for the list.
    room.send(Messages.ListOnline);
  } catch (err) {
    if ((err as { code?: number })?.code === PinJoinError.PIN_REQUIRED) {
      if (currentRoom) return; // don't break off the game: the lobby connects again, and asks then
      if (!busy && username && usernameKey(username) === nameKey) return pinRefused(username);
    }
    // Server asleep or unreachable: keep trying while we have a name.
    presenceRetry = setTimeout(() => void syncPresence(), 5000);
  }
}


// ---------------------------------------------------------------- Decorate mode (between shifts only)

/** `areaChanged`: the player walked to another kind of area with the button on (see syncBuildSub). */
function setDecorating(on: boolean, areaChanged = false) {
  if (on && building) setBuilding(false, areaChanged);
  decorating = on;
  decorRoot.hidden = !on;
  ordersRoot.hidden = on;
  if (on) shiftOverlay?.collapse(); // the shift card would cover the shop
  game?.events.emit(DECORATE_MODE_EVENT, on, areaChanged);
}

// ---------------------------------------------------------------- Build mode (in the yard; guests pay from their own wallet)

function setBuilding(on: boolean, areaChanged = false) {
  if (on && decorating) setDecorating(false, areaChanged);
  building = on;
  buildRoot.hidden = !on;
  ordersRoot.hidden = on;
  if (on) {
    shiftOverlay?.collapse();
    game?.events.emit(BUILD_TOOL_EVENT, buildTool);
  }
  game?.events.emit(BUILD_MODE_EVENT, on, areaChanged);
}

/**
 * The one "Xây" button. While it is on, the active controller and panel follow the area: the yard and the garden use Build,
 * the tea shop, the restaurant and the player's house use Decorate. Walking to another kind of area while on simply switches over
 * (the old one is turned off first); the garden uses Build like the yard; the pond turns it off (see updateDecorateBtn).
 */
function setBuildMode(on: boolean) {
  buildOn = on;
  if (miniMap) miniMap.building = on;
  buildBtn.classList.toggle("active", on);
  buildBtn.querySelector("span")!.textContent = on ? "Xong" : "Xây";
  syncBuildSub();
}

function syncBuildSub(areaChanged = false) {
  const wantBuild = buildOn && (currentArea === "yard" || currentArea === "farm");
  const wantDecor = buildOn && isDecorArea(currentArea);
  if (building && !wantBuild) setBuilding(false, areaChanged);
  if (decorating && !wantDecor) setDecorating(false, areaChanged);
  if (wantBuild && !building) setBuilding(true, areaChanged);
  if (wantDecor && !decorating) setDecorating(true, areaChanged);
  if (!buildOn) ordersRoot.hidden = hidesOrders(currentArea);
}

buildBtn.addEventListener("click", () => {
  if (!currentRoom || buildBtn.disabled) return;
  setBuildMode(!buildOn);
  buildBtn.blur(); // keep Space / WASD for the game
});

// ---------------------------------------------------------------- Fullscreen (Android; iPhone Safari has no Fullscreen API)

// The installed app on Android starts in fullscreen by itself: nothing to switch.
if (isTouchDevice() && document.documentElement.requestFullscreen && !isFullscreen()) {
  fullscreenBtn.hidden = false;
  fullscreenBtn.addEventListener("click", async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
      // Orientation lock only works in fullscreen and isn't supported everywhere.
      const orientation = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      await orientation.lock?.("landscape");
    } catch {
      /* not supported on this device — ignore */
    }
  });
}

// ---------------------------------------------------------------- Boot

// Phones always play in landscape (lock where possible, else the page is turned with CSS).
initForceLandscape();


showLobby();
const rememberedName = normalizeUsername(localStorage.getItem(USERNAME_KEY));
nameForm.onsubmit = null; // index.html's stand-in; the listener above has taken over
const pressedEarly = "early" in nameForm.dataset;
delete nameForm.dataset.early;
if (pressedEarly) lookupBtn.textContent = "Tiếp tục";
if (pressedEarly && (usernameInput.value.trim() || !rememberedName)) {
  // "Tiếp tục" was pressed while this script was loading: do it now, with the name as typed.
  nameForm.dispatchEvent(new Event("submit", { cancelable: true }));
} else if (rememberedName) {
  usernameInput.value = rememberedName;
  void requestProfile(rememberedName);
}

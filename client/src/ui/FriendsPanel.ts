import {
  FRIEND_ERROR_TEXT,
  PLAYERS_PATH,
  USERNAME_MAX,
  usernameKey,
  type FriendChange,
  type FriendOutcome,
  type PlayerCard,
  type PlayerListEntry,
  type PlayersResponse,
} from "@boba/shared";
import { drawUntilComplete } from "../fashion/redraw";
import { fashionComposer } from "../fashion/sceneFashion";
import type { ChatLink } from "./chatLink";
import type { FriendRelation, FriendsLink } from "./friendsLink";
import "./social.css";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

export type FriendsTab = "players" | "friends" | "requests";
const TABS: readonly (readonly [FriendsTab, string])[] = [
  ["players", "Người chơi"],
  ["friends", "Bạn bè"],
  ["requests", "Lời mời"],
];

/** Writing to a friend from their row. */
export interface FriendChat {
  link: ChatLink;
  open(name: string): void;
}

const SEARCH_WAIT_MS = 300;
/** Load the next page this far (px) before the end of the list. */
const NEAR_END = 240;
/** "Xoá" asks once more for this long. */
const CONFIRM_MS = 3500;

const DONE_TEXT: Readonly<Record<FriendOutcome, (name: string) => string>> = {
  sent: (name) => `Đã gửi lời mời tới ${name}`,
  cancelled: (name) => `Đã huỷ lời mời tới ${name}`,
  friends: (name) => `Bạn và ${name} đã là bạn bè 🎉`,
  declined: (name) => `Đã từ chối ${name}`,
  removed: (name) => `Đã xoá ${name} khỏi danh sách bạn`,
};

/** "5 phút trước" (both times on the server's clock). */
function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return "vừa xong";
  if (minutes < 60) return `${minutes} phút trước`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} giờ trước`;
  return `${Math.floor(minutes / (24 * 60))} ngày trước`;
}

/** One player in any of the lists. Updated in place, so a refresh never swallows a click. */
class PlayerRow {
  readonly root = el("li", "friend-row");
  private readonly canvas = el("canvas", "friend-avatar");
  private readonly name = el("strong", "friend-name");
  private readonly info = el("small", "friend-info");
  private readonly actions = el("div", "friend-actions");
  private shownActions = "";
  private shownLook = "";
  private wantedLook = "";
  private inView = false;
  private gone = false;
  private busy = false;
  private relation: FriendRelation = "none";
  private confirming: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private player: PlayerCard,
    private readonly link: FriendsLink,
    private readonly serverNow: () => number,
    private readonly run: (action: FriendChange, name: string) => Promise<void>,
    private readonly chat: FriendChat,
  ) {
    this.canvas.width = 44;
    this.canvas.height = 44;
    const text = el("div", "friend-text");
    text.append(this.name, this.info);
    this.root.append(this.canvas, text, this.actions);
    this.update(player);
  }

  update(player: PlayerCard = this.player) {
    this.player = player;
    const { link } = this;
    const listed: PlayerCard & Partial<PlayerListEntry> = player;
    const online = link.isOnline(player.name) ?? listed.online ?? false;
    this.root.dataset.name = player.name;
    this.root.classList.toggle("online", online);
    this.name.textContent = this.name.title = player.name;
    const seen = online ? "Đang online" : listed.lastSeenAt ? ago(listed.lastSeenAt, this.serverNow()) : "Offline";
    this.info.textContent = `Cấp ${player.level} · ${seen}`;
    this.wantedLook = JSON.stringify(player.look);
    this.relation = link.relation(player.name);
    this.draw();
    this.renderActions();
  }

  /** Pictures are only drawn for rows that have been on screen: the full list can be long. */
  seen() {
    this.inView = true;
    this.draw();
  }

  destroy() {
    this.gone = true;
    clearTimeout(this.confirming);
    this.root.remove();
  }

  private draw() {
    if (!this.inView || this.wantedLook === this.shownLook) return;
    const key = (this.shownLook = this.wantedLook);
    const stale = () => this.gone || key !== this.shownLook;
    const { look } = this.player;
    // Head and shoulders.
    void drawUntilComplete(() => fashionComposer().snapshot(look, this.canvas, { x: 22, y: 70, scale: 1, stale }), stale);
  }

  private renderActions() {
    const { relation, link, chat } = this;
    const unread = relation === "friend" ? chat.link.conversation(this.player.name)?.unread ?? 0 : 0;
    const key = [relation, this.busy, link.ready && !!link.state, !!this.confirming, unread].join();
    if (key === this.shownActions) return;
    this.shownActions = key;
    const button = (text: string, action: FriendChange, className = "") => {
      const node = el("button", `btn small ${className}`, text);
      node.type = "button";
      node.dataset.action = action;
      node.disabled = this.busy || !link.ready || !link.state;
      node.addEventListener("click", () => void this.act(action));
      return node;
    };
    const write = () => {
      const node = el("button", "btn small friend-chat", "💬");
      node.type = "button";
      node.title = `Nhắn tin cho ${this.player.name}`;
      node.setAttribute("aria-label", node.title);
      if (unread) node.dataset.badge = unread > 99 ? "99+" : String(unread);
      node.addEventListener("click", () => chat.open(this.player.name));
      return node;
    };
    const buttons: Record<FriendRelation, () => HTMLElement[]> = {
      none: () => [button("Kết bạn", "send", "primary")],
      outgoing: () => [button("Huỷ lời mời", "cancel")],
      incoming: () => [button("Đồng ý", "accept", "primary"), button("Từ chối", "decline")],
      friend: () => [
        el("span", "friend-badge", "✓ Bạn bè"),
        write(),
        this.confirming ? button("Xoá thật?", "remove", "danger") : button("Xoá", "remove"),
      ],
    };
    this.actions.replaceChildren(...buttons[relation]());
  }

  private async act(action: FriendChange) {
    if (action === "remove" && !this.confirming) {
      this.confirming = setTimeout(() => this.stopConfirming(), CONFIRM_MS);
      return this.renderActions();
    }
    this.stopConfirming();
    this.busy = true;
    this.renderActions();
    await this.run(action, this.player.name);
    this.busy = false;
    this.renderActions();
  }

  private stopConfirming() {
    clearTimeout(this.confirming);
    this.confirming = undefined;
    this.renderActions();
  }
}

/** Every player, the friends and the requests (in the modal). Lists come from FriendsLink, all players over HTTP. */
export class FriendsPanel {
  readonly root = el("div", "friends-panel");
  private readonly tabs = new Map<FriendsTab, HTMLButtonElement>();
  private readonly search = el("input", "friend-search");
  private readonly list = el("ul", "friend-list");
  private readonly more = el("button", "btn small friend-more", "Xem thêm");
  private readonly message = el("p", "friend-message");
  private rows = new Map<string, PlayerRow>();
  private readonly observer: IntersectionObserver;
  private readonly unsubscribe: (() => void)[];
  private tab: FriendsTab;

  /** All players: the pages loaded so far. */
  private players: PlayerListEntry[] = [];
  private nextOffset = 0;
  private finished = false;
  private failed = false;
  private loading: AbortController | undefined;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly endpoint: string,
    private readonly me: string,
    private readonly link: FriendsLink,
    private readonly serverNow: () => number,
    private readonly chat: FriendChat,
    tab: FriendsTab = link.incoming.length ? "requests" : link.state?.friends.length ? "friends" : "players",
  ) {
    this.tab = tab;
    this.root.dataset.panel = "friends";
    const tabs = el("div", "friend-tabs");
    tabs.setAttribute("role", "tablist");
    for (const [id] of TABS) {
      const button = el("button", "social-tab");
      button.type = "button";
      button.dataset.tab = id;
      button.setAttribute("role", "tab");
      button.addEventListener("click", () => this.show(id));
      this.tabs.set(id, button);
      tabs.append(button);
    }
    this.search.type = "search";
    this.search.placeholder = "Tìm theo tên…";
    this.search.maxLength = USERNAME_MAX;
    this.search.autocomplete = "off";
    this.search.spellcheck = false;
    this.search.setAttribute("aria-label", "Tìm người chơi theo tên");
    this.search.addEventListener("input", () => {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(() => this.restart(), SEARCH_WAIT_MS);
    });
    // Typing must not walk the character or trigger shortcuts; Esc still closes the panel.
    this.search.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") e.stopPropagation();
    });
    this.more.type = "button";
    this.more.addEventListener("click", () => void this.loadMore());
    this.list.addEventListener("scroll", () => this.fill());
    this.message.setAttribute("role", "status");
    this.root.append(tabs, this.search, this.list, this.message);

    this.observer = new IntersectionObserver(
      (entries) => {
        for (const { isIntersecting, target } of entries) {
          if (!isIntersecting) continue;
          this.observer.unobserve(target);
          this.rows.get(usernameKey((target as HTMLElement).dataset.name!))?.seen();
        }
      },
      { root: this.list, rootMargin: "120px" },
    );
    this.unsubscribe = [link.subscribe(() => this.render()), chat.link.subscribe(() => this.render())];
    this.render();
    void this.loadMore();
  }

  destroy() {
    for (const off of this.unsubscribe) off();
    this.observer.disconnect();
    this.loading?.abort();
    clearTimeout(this.searchTimer);
    for (const row of this.rows.values()) row.destroy();
    this.rows.clear();
  }

  show(tab: FriendsTab) {
    if (tab === this.tab) return;
    this.tab = tab;
    this.message.textContent = "";
    this.render();
    this.list.scrollTop = 0;
    this.fill();
  }

  // ---------------------------------------------------------------- All players (pages)

  /** A new search: from the first page. The old results stay until the new ones are here. */
  private restart() {
    this.loading?.abort();
    this.loading = undefined;
    this.nextOffset = 0;
    this.finished = false;
    void this.loadMore();
  }

  private async loadMore() {
    if (this.loading || this.finished) return;
    const loading = (this.loading = new AbortController());
    const offset = this.nextOffset;
    this.failed = false;
    this.render();
    try {
      const query = new URLSearchParams({ q: this.search.value.trim(), offset: String(offset), username: this.me });
      const res = await fetch(`${this.endpoint}${PLAYERS_PATH}?${query}`, { cache: "no-store", signal: loading.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const page = (await res.json()) as PlayersResponse;
      if (loading.signal.aborted) return;
      if (!offset) {
        this.players = [];
        if (this.tab === "players") this.list.scrollTop = 0;
      }
      // The order moves while people come and go: a name can come again on the next page.
      const known = new Set(this.players.map((p) => usernameKey(p.name)));
      this.players.push(...page.players.filter((p) => !known.has(usernameKey(p.name))));
      this.nextOffset = offset + page.players.length;
      this.finished = !page.players.length || this.nextOffset >= page.total;
    } catch {
      if (loading.signal.aborted) return;
      this.failed = true; // storage or network trouble, or a server from before this list
    }
    this.loading = undefined;
    this.render();
    this.fill();
  }

  /** Near the end of the list: the next page. After a failure only the button asks again. */
  private fill() {
    const { list } = this;
    if (this.tab !== "players" || this.failed || !list.clientHeight) return;
    if (list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_END) void this.loadMore();
  }

  // ---------------------------------------------------------------- Drawing

  private render() {
    const { link, tab } = this;
    const counts: Record<FriendsTab, number> = { players: 0, friends: link.state?.friends.length ?? 0, requests: link.incoming.length };
    for (const [id, label] of TABS) {
      const button = this.tabs.get(id)!;
      const text = counts[id] ? `${label} (${counts[id]})` : label;
      if (button.textContent !== text) button.textContent = text;
      button.setAttribute("aria-selected", String(id === tab));
      button.classList.toggle("news", id === "requests" && counts.requests > 0);
    }
    this.list.dataset.tab = tab;
    this.search.hidden = tab !== "players";

    const rows = new Map<string, PlayerRow>();
    const nodes: HTMLElement[] = [];
    const add = (players: readonly PlayerCard[]) => {
      for (const player of players) {
        const key = usernameKey(player.name);
        const old = this.rows.get(key);
        const row = old ?? new PlayerRow(player, link, this.serverNow, this.run, this.chat);
        if (old) old.update(player);
        else this.observer.observe(row.root);
        rows.set(key, row);
        nodes.push(row.root);
      }
    };
    const note = (text: string) => nodes.push(el("li", "social-empty", text));

    if (tab === "players") {
      add(this.players);
      if (this.failed) note("Chưa tải được danh sách người chơi.");
      else if (!this.players.length) note(this.finished ? "Không tìm thấy ai." : "Đang tải danh sách…");
      if (!this.finished && (this.failed || this.players.length)) {
        this.more.textContent = this.failed ? "Thử lại" : this.loading ? "Đang tải…" : "Xem thêm";
        this.more.disabled = !!this.loading;
        const item = el("li", "friend-more-row");
        item.append(this.more);
        nodes.push(item);
      }
    } else if (!link.state) note("Chưa mở được danh sách bạn bè. Nếu chờ lâu, bạn quay lại sau ít phút nhé.");
    else if (tab === "friends") {
      // Online friends first; the server sorts by name.
      const online = (p: PlayerCard) => Number(link.isOnline(p.name) ?? false);
      add([...link.state.friends].sort((a, b) => online(b) - online(a)));
      if (!nodes.length) note("Chưa có bạn bè. Mở “Người chơi” để kết bạn nhé!");
    } else {
      const { incoming, outgoing } = link.state;
      if (incoming.length) nodes.push(el("li", "friend-heading", "Muốn kết bạn với bạn"));
      add(incoming);
      if (outgoing.length) nodes.push(el("li", "friend-heading", "Bạn đã gửi"));
      add(outgoing);
      if (!nodes.length) note("Không có lời mời nào.");
    }

    for (const [key, row] of this.rows) if (rows.get(key) !== row) row.destroy();
    this.rows = rows;
    this.place(nodes);
  }

  /** Put `nodes` in the list, touching only what differs: moving a row would drop its focus and the scroll position. */
  private place(nodes: HTMLElement[]) {
    const keep = new Set<Element>(nodes);
    for (const child of [...this.list.children]) if (!keep.has(child)) child.remove();
    nodes.forEach((node, i) => {
      if (this.list.children[i] !== node) this.list.insertBefore(node, this.list.children[i] ?? null);
    });
  }

  private readonly run = async (action: FriendChange, name: string) => {
    this.message.textContent = "";
    const result = await this.link.change(action, name);
    this.message.classList.toggle("bad", !result.ok);
    this.message.textContent = result.ok
      ? result.outcome ? DONE_TEXT[result.outcome](name) : ""
      : FRIEND_ERROR_TEXT[result.error ?? "unavailable"] ?? FRIEND_ERROR_TEXT.unavailable;
  };
}

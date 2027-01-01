import {
  LEADERBOARD_IDS,
  LEADERBOARD_LABELS,
  LEADERBOARD_OVERALL_HINT,
  LEADERBOARD_PATH,
  usernameKey,
  type LeaderboardId,
  type LeaderboardPlace,
  type LeaderboardResponse,
  type LeaderboardRow,
  type PlayerCard,
} from "@boba/shared";
import { LookPreview } from "../fashion/LookPreview";
import { drawUntilComplete } from "../fashion/redraw";
import { fashionComposer } from "../fashion/sceneFashion";
import { setMoney } from "./money";
import "./social.css";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

const ICONS: Readonly<Record<LeaderboardId, string>> = {
  overall: "🏆",
  level: "⭐",
  money: "💰",
  earned: "🪙",
  shopShifts: "🧋",
  restaurantShifts: "🍽️",
  fish: "🎣",
  harvests: "🧺",
};
const UNITS: Readonly<Partial<Record<LeaderboardId, string>>> = {
  overall: "điểm",
  level: "EXP",
  shopShifts: "ca",
  restaurantShifts: "ca",
  fish: "con",
  harvests: "lần",
};
const MEDALS = ["🥇", "🥈", "🥉"];
/** Grouped like the amounts of money ($9,999). */
const numbers = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

function valueEl(id: LeaderboardId, value: number): HTMLElement {
  const node = el("span", "lb-value");
  if (id === "money" || id === "earned") setMoney(node, value);
  else node.textContent = `${numbers.format(value)} ${UNITS[id]}`;
  return node;
}

/** The leaderboard (in the modal): criteria, the top players, and the chosen one's character beside them. */
export class LeaderboardPanel {
  readonly root = el("div", "leaderboard");
  private readonly tabs = new Map<LeaderboardId, HTMLButtonElement>();
  private readonly hint = el("p", "lb-hint", LEADERBOARD_OVERALL_HINT);
  private readonly list = el("ol", "lb-list");
  private readonly mine = el("div", "lb-me");
  private readonly stage = el("div", "lb-stage");
  private readonly figure = el("div", "lb-figure");
  private readonly caption = el("div", "lb-caption");
  private readonly abort = new AbortController();
  /** Draws the small pictures once their rows come into view: the list can be long. */
  private readonly observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        this.observer.unobserve(target);
        this.avatars.get(target)?.();
      }
    },
    { root: this.list, rootMargin: "120px" },
  );
  private readonly avatars = new WeakMap<Element, () => void>();
  private preview: { look: string; view: LookPreview } | undefined;
  private data: LeaderboardResponse | undefined;
  private tab: LeaderboardId = "overall";

  constructor(
    private readonly endpoint: string,
    private readonly me: string,
  ) {
    this.root.dataset.panel = "leaderboard";
    const tabs = el("div", "lb-tabs");
    tabs.setAttribute("role", "tablist");
    for (const id of LEADERBOARD_IDS) {
      const tab = el("button", "social-tab");
      tab.type = "button";
      tab.dataset.board = id;
      tab.setAttribute("role", "tab");
      tab.append(el("span", "lb-tab-icon", ICONS[id]), el("span", "", LEADERBOARD_LABELS[id]));
      tab.addEventListener("click", () => {
        this.tab = id;
        this.render();
        // Only the tab row may move, never the page behind (scrollIntoView would).
        tabs.scrollLeft = tab.offsetLeft - (tabs.clientWidth - tab.offsetWidth) / 2;
      });
      this.tabs.set(id, tab);
      tabs.append(tab);
    }
    const board = el("div", "lb-board");
    board.append(this.hint, this.list, this.mine);
    this.stage.append(this.figure, this.caption);
    this.root.append(tabs, board, this.stage);
    void this.load();
  }

  destroy() {
    this.abort.abort();
    this.observer.disconnect();
    this.clearStage();
  }

  private async load() {
    this.render();
    try {
      const url = `${this.endpoint}${LEADERBOARD_PATH}?username=${encodeURIComponent(this.me)}`;
      const res = await fetch(url, { cache: "no-store", signal: this.abort.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as LeaderboardResponse;
      if (this.abort.signal.aborted) return;
      this.data = data;
      this.render();
    } catch {
      // Storage or network trouble, or a server from before the leaderboard.
      if (!this.abort.signal.aborted) this.renderFailure();
    }
  }

  private renderFailure() {
    const again = el("button", "btn small", "Thử lại");
    again.type = "button";
    again.addEventListener("click", () => void this.load());
    const note = el("li", "social-empty", "Chưa tải được bảng xếp hạng.");
    note.append(again);
    this.list.replaceChildren(note);
  }

  private render() {
    for (const [id, tab] of this.tabs) tab.setAttribute("aria-selected", String(id === this.tab));
    this.hint.hidden = this.tab !== "overall";
    this.list.scrollTop = 0;
    this.observer.disconnect(); // the rows are made anew
    const board = this.data?.boards[this.tab];
    this.mine.hidden = !board;
    if (!board) {
      this.clearStage();
      return this.list.replaceChildren(el("li", "social-empty", "Đang tải bảng xếp hạng…"));
    }
    const buttons = board.top.map((row) => this.rowButton(row));
    this.list.replaceChildren(
      ...buttons.map((button) => {
        const item = el("li");
        item.append(button);
        return item;
      }),
    );
    this.renderMine(board.me, board.ranked);
    if (buttons.length) this.select(board.top[0], buttons[0]);
    else {
      this.clearStage();
      this.list.append(el("li", "social-empty", "Chưa ai có hạng ở mục này."));
    }
  }

  private rowButton(row: LeaderboardRow): HTMLButtonElement {
    const player = this.data!.players[row.player];
    const button = el("button", "lb-row");
    button.type = "button";
    if (MEDALS[row.rank - 1]) button.dataset.place = String(row.rank);
    button.classList.toggle("mine", usernameKey(player.name) === usernameKey(this.me));
    const who = el("span", "lb-who");
    who.append(el("strong", "", player.name), el("small", "", `Cấp ${player.level}`));
    button.append(el("span", MEDALS[row.rank - 1] ? "lb-rank medal" : "lb-rank", MEDALS[row.rank - 1] ?? String(row.rank)), this.avatar(player), who, valueEl(this.tab, row.value));
    button.addEventListener("click", () => this.select(row, button));
    return button;
  }

  /** Head and shoulders, like in the friends list. */
  private avatar(player: PlayerCard): HTMLElement {
    const canvas = el("canvas", "friend-avatar");
    canvas.width = canvas.height = 44;
    const stale = () => !canvas.isConnected;
    this.avatars.set(canvas, () => void drawUntilComplete(() => fashionComposer().snapshot(player.look, canvas, { x: 22, y: 70, scale: 1, stale }), stale));
    this.observer.observe(canvas);
    return canvas;
  }

  private select(row: LeaderboardRow, button: HTMLElement) {
    for (const other of this.list.querySelectorAll("[aria-current]")) other.removeAttribute("aria-current");
    button.setAttribute("aria-current", "true");
    const player = this.data!.players[row.player];
    const look = JSON.stringify(player.look);
    if (this.preview?.look !== look) {
      // A new view instead of setLook: it would keep showing the previous player until the new clothes are loaded.
      this.preview?.view.destroy();
      this.preview = { look, view: new LookPreview(fashionComposer(), player.look) };
      this.preview.view.show("down"); // facing us, instead of spinning by itself; a drag still turns it
      this.figure.append(this.preview.view.el);
    }
    const medal = MEDALS[row.rank - 1];
    if (medal) this.stage.dataset.place = String(row.rank);
    else delete this.stage.dataset.place;
    const name = el("strong", "lb-name", player.name);
    name.title = player.name;
    const place = el("span", "lb-place", medal ? `${medal} Hạng ${row.rank}` : `Hạng ${row.rank}`);
    const facts = el("span", "lb-facts");
    facts.append(el("span", "lb-level", `Cấp ${player.level}`), valueEl(this.tab, row.value));
    this.caption.replaceChildren(place, name, facts);
  }

  private renderMine(me: LeaderboardPlace | null, ranked: number) {
    if (!me) return this.mine.replaceChildren(el("span", "lb-who", "Bạn chưa có hạng ở mục này"));
    const who = el("span", "lb-who");
    who.append(el("strong", "", "Bạn"), el("small", "", `trong ${numbers.format(ranked)} người`));
    this.mine.replaceChildren(el("span", "lb-rank", `#${me.rank}`), who, valueEl(this.tab, me.value));
  }

  private clearStage() {
    this.preview?.view.destroy();
    this.preview = undefined;
    delete this.stage.dataset.place;
    this.caption.replaceChildren();
  }
}

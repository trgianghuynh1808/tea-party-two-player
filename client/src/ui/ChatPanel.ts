import { CHAT_ERROR_TEXT, CHAT_TEXT_MAX, chatLength, cleanChatText, usernameKey, type ChatMessage } from "@boba/shared";
import { isPageRotated } from "../forceLandscape";
import { isTouchDevice } from "../input/TouchControls";
import type { ChatLink } from "./chatLink";
import type { FriendsLink } from "./friendsLink";
import "./chat.css";

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") =>
  Object.assign(document.createElement(tag), { className, textContent: text });

/** The general channel among the names of friends (no name is empty). */
const GENERAL = "";
/** This close (px) to the last message, new ones scroll into view. */
const NEAR_END = 60;
/** Up to this size (px) the window is laid out as .narrow / .low (chat.css). */
const NARROW = 420;
const LOW = 240;
/** The counter shows from this length on. */
const COUNT_FROM = CHAT_TEXT_MAX - 40;

const time = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit" });
const dayAndTime = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const when = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? time : dayAndTime).format(at);

export const countText = (count: number) => (count > 99 ? "99+" : String(count));

/**
 * The chat window: general channel and friends on the left, messages and the input on the right. Not a modal: the game
 * goes on around it. While something in here has the focus, no key reaches the game; a press outside gives the keys back.
 */
export class ChatPanel {
  readonly root = el("section", "chat-panel");
  private readonly title = el("h2");
  private readonly rail = el("div", "chat-rail");
  private readonly list = el("div", "chat-messages");
  private readonly newer = el("button", "chat-newer", "↓ Tin mới");
  private readonly privacy = el("p", "chat-privacy", "Ai vào cùng tên đều đọc được, đừng gửi mật khẩu.");
  private readonly error = el("p", "chat-error");
  private readonly form = el("form", "chat-form");
  private readonly input = el("input", "chat-input");
  private readonly count = el("span", "chat-length");
  private readonly send = el("button", "btn small primary chat-send", "Gửi");
  private readonly off: (() => void)[] = [];
  /** The last message was in view when the list was last scrolled. */
  private following = true;
  private shownRail = "";
  private shownList = "";
  /** Whose messages are in the list; undefined at first. */
  private shownPlace: string | undefined;
  private failed = false;

  constructor(
    private readonly link: ChatLink,
    private readonly friends: FriendsLink,
    private readonly actions: { close(): void; findFriends(): void },
    /** Name of the friend, "" = general channel. */
    private place: string = GENERAL,
  ) {
    this.root.id = "chat-panel";
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-label", "Trò chuyện");
    const header = el("header");
    const close = el("button", "tool chat-close", "✕");
    close.type = "button";
    close.setAttribute("aria-label", "Đóng trò chuyện");
    close.addEventListener("click", () => this.actions.close());
    header.append(this.title, close);

    this.rail.setAttribute("role", "tablist");
    this.list.setAttribute("role", "log");
    this.list.tabIndex = 0;
    this.list.addEventListener("scroll", () => {
      this.following = this.atEnd();
      if (this.following) this.newer.hidden = true;
    });
    this.newer.type = "button";
    this.newer.hidden = true;
    this.newer.addEventListener("click", () => this.toEnd());
    this.error.setAttribute("role", "alert");

    this.input.type = "text";
    this.input.autocomplete = "off";
    this.input.enterKeyHint = "send";
    this.input.setAttribute("aria-label", "Tin nhắn");
    this.input.addEventListener("input", () => {
      this.link.drafts.set(usernameKey(this.place), this.input.value);
      this.error.textContent = "";
      this.showLength();
    });
    this.send.type = "submit";
    // Pressing it must not close the phone's keyboard.
    this.send.addEventListener("pointerdown", (e) => e.preventDefault());
    this.send.addEventListener("mousedown", (e) => e.preventDefault());
    this.form.noValidate = true;
    this.form.append(this.input, this.count, this.send);
    this.form.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.submit();
    });

    const talk = el("div", "chat-talk");
    talk.append(this.privacy, this.list, this.newer, this.error, this.form);
    const body = el("div", "chat-body");
    body.append(this.rail, talk);
    const inner = el("div", "chat-inner");
    inner.append(header, body);
    this.root.append(inner);

    // The game listens for keys on the window. Releases go through: a key held while the chat opened is let go.
    this.root.addEventListener("keydown", (e) => {
      e.stopPropagation();
      // Esc also ends the composing of an input method: that one is not for us.
      if (e.key === "Escape" && !e.isComposing) this.actions.close();
    });
    const listen = (target: EventTarget | null | undefined, type: string, run: (e: Event) => void, capture = false) => {
      target?.addEventListener(type, run, capture);
      this.off.push(() => target?.removeEventListener(type, run, capture));
    };
    // Phaser cancels presses on its canvas, so the browser doesn't take the focus away by itself.
    listen(
      window,
      "pointerdown",
      (e) => {
        const focused = document.activeElement;
        if (!this.root.contains(e.target as Node) && focused instanceof HTMLElement && this.root.contains(focused)) focused.blur();
      },
      true,
    );
    // The window changes its size with the keyboard and in a mini game.
    const sizes = new ResizeObserver(() => {
      if (this.following) this.toEnd();
    });
    sizes.observe(this.list);
    this.off.push(() => sizes.disconnect());
    listen(document, "visibilitychange", () => this.render());
    const fit = () => this.fit();
    listen(window, "resize", fit);
    listen(window, "page-rotation", fit);
    listen(window.visualViewport, "resize", fit);
    listen(window.visualViewport, "scroll", fit);
    this.off.push(link.subscribe(() => this.render()), friends.subscribe(() => this.render()));
  }

  mount() {
    document.body.append(this.root);
    this.fit();
    this.render();
    if (!isTouchDevice()) this.focus(); // on phones that opens the keyboard: only when asked for
  }

  destroy() {
    for (const off of this.off) off();
    this.root.remove();
  }

  focus() {
    this.input.focus({ preventScroll: true });
  }

  show(place: string = GENERAL) {
    this.goTo(place);
    if (!isTouchDevice()) this.focus();
  }

  private goTo(place: string) {
    if (usernameKey(place) === usernameKey(this.place)) return;
    this.place = place;
    this.error.textContent = "";
    this.failed = false;
    this.render();
  }

  /** The part of the page the phone's keyboard leaves free, for chat.css (small screens). */
  private fit() {
    const v = window.visualViewport;
    const [x, y, width, height] = v ? [v.offsetLeft, v.offsetTop, v.width, v.height] : [0, 0, window.innerWidth, window.innerHeight];
    // Turned page: see toLayout in forceLandscape.ts.
    const box = isPageRotated() ? { x: y, y: window.innerWidth - x - width, w: height, h: width } : { x, y, w: width, h: height };
    for (const [name, px] of Object.entries(box)) this.root.style.setProperty(`--free-${name}`, `${px}px`);
    this.root.classList.toggle("narrow", this.root.offsetWidth <= NARROW);
    this.root.classList.toggle("low", this.root.offsetHeight <= LOW);
  }

  private render() {
    const { link, friends } = this;
    // The friendship ended: nothing can be written there.
    if (this.place && friends.state && friends.relation(this.place) !== "friend") return this.goTo(GENERAL);
    const conversation = this.place ? link.conversation(this.place) : undefined;
    if (conversation && !conversation.loaded && link.ready && !this.failed) void this.load(this.place);
    this.title.textContent = this.place ? `💬 ${this.place}` : "💬 Chung";
    this.privacy.hidden = !this.place;
    const draft = link.drafts.get(usernameKey(this.place)) ?? "";
    if (this.input.value !== draft) this.input.value = draft;
    this.renderRail();
    this.renderMessages(this.place ? conversation?.messages ?? [] : link.general);
    this.input.placeholder = !link.ready ? "Đang kết nối…" : this.place ? `Nhắn cho ${this.place}…` : "Nhắn cho mọi người…";
    this.showLength();
    // Last: this renders again.
    if (document.visibilityState === "visible") link.markSeen(this.place || undefined);
  }

  private async load(name: string) {
    if (await this.link.load(name)) return;
    if (name !== this.place) return;
    this.failed = true;
    this.shownList = "";
    this.render();
  }

  private renderRail() {
    const { link, friends } = this;
    const names = new Map(link.talks.map((c) => [usernameKey(c.with), c.with]));
    for (const friend of friends.state?.friends ?? []) names.set(usernameKey(friend.name), friend.name);
    const people = [...names.values()]
      .map((name) => ({ name, online: friends.isOnline(name) ?? false, unread: link.conversation(name)?.unread ?? 0, at: link.conversation(name)?.last?.at ?? 0 }))
      .sort((a, b) => b.at - a.at || Number(b.online) - Number(a.online) || a.name.localeCompare(b.name, "vi"));
    const places = [{ name: GENERAL, online: false, unread: link.generalUnread, at: 0 }, ...people];
    const key = JSON.stringify([this.place, places]);
    if (key === this.shownRail) return;
    this.shownRail = key;
    const focused = this.rail.contains(document.activeElement);
    const nodes: HTMLElement[] = places.map(({ name, online, unread }) => {
      const tab = el("button", "social-tab chat-tab");
      tab.type = "button";
      tab.dataset.place = name;
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(usernameKey(name) === usernameKey(this.place)));
      if (name) tab.append(el("i", online ? "chat-dot online" : "chat-dot"));
      const label = el("span", "chat-name", name || "🌏 Chung");
      label.title = name;
      tab.append(label);
      if (unread) tab.append(el("b", "chat-count", countText(unread)));
      tab.addEventListener("click", () => this.show(name));
      return tab;
    });
    if (friends.state && !people.length) {
      const find = el("button", "btn small chat-find", "👥 Tìm bạn để nhắn riêng");
      find.type = "button";
      find.addEventListener("click", () => this.actions.findFriends());
      nodes.push(find);
    }
    this.rail.replaceChildren(...nodes);
    if (focused) this.rail.querySelector<HTMLElement>("[aria-selected=true]")?.focus({ preventScroll: true });
  }

  private renderMessages(messages: ChatMessage[]) {
    const { link } = this;
    const last = messages.at(-1);
    const key = JSON.stringify([this.place, messages.length, messages[0]?.id, last?.id, link.ready, this.failed]);
    if (key === this.shownList) return;
    const follow = this.shownPlace !== this.place || this.atEnd() || (!!last && link.isMe(last.from));
    this.shownList = key;
    this.shownPlace = this.place;
    const nodes: HTMLElement[] = messages.map((message) => {
      const mine = link.isMe(message.from);
      const item = el("div", mine ? "chat-message mine" : "chat-message");
      item.dataset.id = String(message.id);
      const head = el("small", "chat-head");
      if (!mine && !this.place) head.append(el("strong", "", message.from), " · ");
      head.append(when(message.at));
      item.append(head, el("p", "", message.text));
      return item;
    });
    if (this.failed) {
      const again = el("button", "btn small", "Thử lại");
      again.type = "button";
      again.addEventListener("click", () => {
        this.failed = false;
        this.render();
      });
      const note = el("div", "social-empty", "Chưa tải được tin nhắn.");
      note.append(again);
      nodes.push(note);
    } else if (!messages.length) {
      const loading = !link.ready || (!!this.place && link.conversation(this.place)?.loaded === false);
      nodes.push(el("div", "social-empty", loading ? "Đang tải tin nhắn…" : this.place ? `Hãy gửi lời chào tới ${this.place}!` : "Chưa có tin nào. Chào mọi người nhé!"));
    }
    this.list.replaceChildren(...nodes);
    if (follow) this.toEnd();
    else this.newer.hidden = false;
  }

  private atEnd() {
    const { list } = this;
    return list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_END;
  }

  private toEnd() {
    this.list.scrollTop = this.list.scrollHeight;
    this.newer.hidden = true;
    this.following = true;
  }

  private showLength() {
    const length = chatLength(this.input.value.trim());
    this.count.textContent = length > COUNT_FROM ? `${length}/${CHAT_TEXT_MAX}` : "";
    this.count.classList.toggle("bad", length > CHAT_TEXT_MAX);
    this.send.disabled = !this.link.ready;
  }

  private async submit() {
    const { place, link } = this;
    const typed = this.input.value;
    if (!typed.trim() || !link.ready) return;
    const cleaned = cleanChatText(typed);
    if ("error" in cleaned) {
      this.error.textContent = CHAT_ERROR_TEXT[cleaned.error];
      return;
    }
    const { drafts } = link; // of this player, whoever is signed in when the answer comes
    const key = usernameKey(place);
    drafts.delete(key);
    this.input.value = "";
    this.error.textContent = "";
    this.showLength();
    const result = await link.write(cleaned.text, place || undefined);
    if (result.ok) return;
    // Nothing typed may get lost, also what was typed since, or when this window is closed by now.
    const since = drafts.get(key);
    drafts.set(key, since ? `${typed} ${since}` : typed);
    if (place === this.place) this.error.textContent = CHAT_ERROR_TEXT[result.error ?? "unavailable"] ?? CHAT_ERROR_TEXT.unavailable;
    link.emit();
  }
}

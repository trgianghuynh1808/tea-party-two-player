// The PIN step of the lobby, between the name and the character: set the first PIN of a name (typed twice), or enter it
// on a new device. Phones get a keypad of our own: the system keyboard would cover half of the screen, and stand
// sideways while the page is turned (body.force-landscape).
import { PIN_LENGTH, isPin } from "@boba/shared";
import { isTouchDevice } from "../input/TouchControls";
import { button, el } from "./WardrobePanel";
import type { PinAnswer } from "./pin";
import "./pin.css";

export interface PinPanelOptions {
  username: string;
  step: "set" | "login";
  submit(pin: string): Promise<PinAnswer>;
  /** In: the device has its token. */
  onDone(): void;
  /** The name got a PIN meanwhile, or lost it: look again what it needs. */
  onChanged(): void;
  /** Setting one fails: play without for now, as names without a PIN may. */
  onSkip(): void;
  /** Type another name. */
  onBack(): void;
}

const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

export class PinPanel {
  readonly el = el("form", "pin-form");
  private readonly title = el("h2", "pin-title");
  private readonly text = el("p", "pin-text");
  private readonly input = el("input", "pin-input");
  private readonly boxes = Array.from({ length: PIN_LENGTH }, () => el("span", "pin-box"));
  private readonly row = el("div", "pin-row");
  private readonly message = el("p", "pin-message");
  private readonly next = el("button", "btn primary pin-next");
  private readonly show: HTMLButtonElement;
  private readonly skip: HTMLButtonElement;
  private readonly keys: HTMLButtonElement[] = [];

  /** The PIN chosen first, while it is typed again. */
  private chosen: string | undefined;
  private shown: boolean;
  private busy = false;
  private lockedUntil = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private closed = false;

  constructor(private readonly opts: PinPanelOptions) {
    const touch = isTouchDevice();
    this.shown = opts.step === "set";
    this.el.noValidate = true;
    this.el.classList.toggle("touch", touch);

    Object.assign(this.input, { type: "text", inputMode: touch ? "none" : "numeric", autocomplete: "off", maxLength: PIN_LENGTH });
    this.input.setAttribute("aria-label", "Mã PIN 4 số");
    this.input.addEventListener("input", () => this.type(this.input.value));
    for (const event of ["focus", "blur"]) this.input.addEventListener(event, () => this.render());
    this.row.append(...this.boxes, this.input);

    this.message.setAttribute("role", "alert");
    this.next.type = "submit";
    this.show = button("link-btn", "", () => {
      this.shown = !this.shown;
      this.render();
    });
    this.skip = button("link-btn pin-skip", "Để sau, vào chơi trước", () => opts.onSkip());
    this.skip.hidden = true;
    const back = button("link-btn pin-back", "Đổi tên khác", () => opts.onBack());
    const links = el("p", "pin-links");
    links.append(this.show, back, this.skip);

    const main = el("div", "pin-main");
    main.append(this.title, this.text, this.row, this.message, this.next, links);
    this.el.append(main);
    if (touch) this.el.append(this.keypad());
    this.el.addEventListener("submit", (e) => {
      e.preventDefault();
      void this.submit();
    });
    this.render();
  }

  focus() {
    if (!isTouchDevice()) this.input.focus();
  }

  destroy() {
    this.closed = true;
    clearInterval(this.timer);
    this.el.remove();
  }

  private keypad(): HTMLElement {
    const pad = el("div", "pin-pad");
    for (const key of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "⌫"]) {
      const erase = key === "⌫";
      const btn = button("pin-key", key, () => this.type(erase ? this.input.value.slice(0, -1) : this.input.value + key));
      if (erase) btn.setAttribute("aria-label", "Xoá số cuối");
      this.keys.push(btn);
      pad.append(btn);
    }
    return pad;
  }

  private get locked() {
    return this.lockedUntil > Date.now();
  }

  private type(text: string) {
    if (!this.busy && !this.locked) {
      this.input.value = text.replace(/\D/g, "").slice(0, PIN_LENGTH);
      this.message.textContent = "";
    }
    this.render();
  }

  private render() {
    const { username, step } = this.opts;
    const again = this.chosen !== undefined;
    this.title.textContent = step === "login" ? `Nhập mã PIN của ${username}` : again ? "Nhập lại mã PIN" : `Đặt mã PIN cho ${username}`;
    this.text.textContent =
      step === "login"
        ? "Tên này đã có mã PIN. Nhập đúng 4 số để chơi trên máy này. Quên mã thì nhờ admin đặt lại nhé."
        : again
          ? "Gõ lại 4 số vừa chọn cho chắc."
          : "Chọn 4 số để không ai khác vào được tên của bạn. Nhớ kỹ nhé, game chỉ hỏi lại khi bạn vào từ máy khác.";
    const pin = this.input.value;
    const stopped = this.busy || this.locked;
    this.input.readOnly = stopped;
    this.boxes.forEach((box, i) => {
      box.textContent = pin[i] === undefined ? "" : this.shown ? pin[i] : "●";
      const at = Math.min(pin.length, PIN_LENGTH - 1);
      box.classList.toggle("next", i === at && !stopped && (isTouchDevice() || document.activeElement === this.input));
    });
    for (const key of this.keys) key.disabled = stopped;
    this.show.textContent = this.shown ? "Ẩn số" : "Hiện số";
    this.next.disabled = stopped || !isPin(pin);
    this.next.textContent = this.busy ? "Đang kiểm tra…" : step === "login" ? "Vào chơi" : again ? "Đặt mã PIN" : "Tiếp tục";
  }

  private async submit() {
    const pin = this.input.value;
    if (this.busy || this.locked || !isPin(pin)) return;
    this.message.textContent = "";
    if (this.opts.step === "set" && this.chosen !== pin) {
      const mismatch = this.chosen !== undefined;
      this.chosen = mismatch ? undefined : pin;
      this.clear();
      if (mismatch) this.fail("Hai lần nhập chưa giống nhau, chọn lại nhé.");
      return;
    }
    this.busy = true;
    this.render();
    const answer = await this.opts.submit(pin);
    if (this.closed) return;
    // Stays busy: whoever opened this goes on and closes it.
    if (answer.ok) return this.opts.onDone();
    if (answer.error === "already_set" || answer.error === "no_pin") return this.opts.onChanged();
    this.busy = false;
    const setting = this.opts.step === "set";
    this.skip.hidden = !setting;
    if (answer.retryAfterMs) {
      this.clear();
      this.lock(answer.retryAfterMs, setting ? "Mạng này vừa đặt nhiều mã PIN quá." : "Nhập sai nhiều lần quá.");
    } else if (answer.error === "wrong_pin") {
      this.clear();
      this.fail(`Mã PIN chưa đúng.${answer.triesLeft === undefined ? "" : ` Còn ${answer.triesLeft} lần thử.`}`);
    } else {
      // The digits stay, for another press.
      this.fail(answer.error === "offline" ? "Không kết nối được server, bấm thử lại nhé." : "Server đang bận, bấm thử lại sau giây lát nhé.");
    }
  }

  private clear() {
    this.input.value = "";
    this.render();
    this.focus();
  }

  private fail(text: string) {
    this.message.textContent = text;
    this.row.classList.remove("shake");
    void this.row.offsetWidth; // starts the animation over
    this.row.classList.add("shake");
    this.render();
  }

  private lock(ms: number, reason: string) {
    this.lockedUntil = Date.now() + ms;
    const tick = () => {
      const left = this.lockedUntil - Date.now();
      if (left > 0) this.message.textContent = `${reason} Thử lại sau ${clock(left)}.`;
      else {
        clearInterval(this.timer);
        this.message.textContent = "Nhập lại được rồi.";
        this.render();
        this.focus();
      }
    };
    clearInterval(this.timer);
    this.timer = setInterval(tick, 1000);
    tick();
    this.render();
  }
}

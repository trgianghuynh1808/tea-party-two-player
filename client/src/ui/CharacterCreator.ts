// First visit: pick a character, one of the free hairstyles and the hair and eye colours. Players from before fashion
// existed (`returning`) also pick one whole outfit as a gift. The server checks everything again (createCharacter).
import {
  BASES,
  EYE_COLORS,
  FASHION_ITEMS,
  GIFT_OUTFITS,
  HAIR_COLORS,
  defaultLook,
  equip,
  type BaseId,
  type ColorDef,
  type Look,
} from "../../../shared/src/fashion";
import type { FashionComposer } from "../fashion/composer";
import { LookPreview } from "../fashion/LookPreview";
import { drawUntilComplete } from "../fashion/redraw";
import { LazyPictures, button, el, type FashionResult } from "./WardrobePanel";
import "./fashion.css";

export interface CreatorOptions {
  username: string;
  /** Had a shop before fashion existed: picks a gift outfit too. */
  returning: boolean;
  /** `look` never contains the gift; the server puts it on. */
  onCreate(choice: { look: Look; gift?: string }): Promise<FashionResult>;
  /** Shows a back button (e.g. to type another name). */
  onBack?(): void;
}

export class CharacterCreator {
  /** Full-screen layer: append it to the body. */
  readonly el: HTMLElement;

  private readonly preview: LookPreview;
  private readonly name = el("strong", "fw-char-name");
  private readonly options = el("section", "fw-options");
  private readonly submit: HTMLButtonElement;
  private readonly error = el("p", "fw-error");
  private readonly pictures: LazyPictures;
  /** Redraw or re-mark every choice after a change. */
  private readonly updates: (() => void)[] = [];

  private look: Look = defaultLook(BASES[0].id);
  /** Choices the player made: they survive switching to another character. */
  private readonly touched = { hair: false, hairColor: false, eyeColor: false };
  private gift: string | undefined;
  private giftList: HTMLElement | null = null;
  private busy = false;
  private closed = false;

  constructor(
    private readonly composer: FashionComposer,
    private readonly opts: CreatorOptions,
  ) {
    this.el = el("div", "fashion-layer");
    this.el.tabIndex = -1;
    this.el.setAttribute("role", "dialog");
    this.el.setAttribute("aria-modal", "true");
    this.el.setAttribute("aria-label", "Tạo nhân vật");
    // Keys pressed in here must not reach the game behind.
    this.el.addEventListener("keydown", (e) => e.stopPropagation());

    const card = el("div", "fw-card fw-creator");
    const head = el("header", "fw-head");
    head.append(el("h2", "", opts.returning ? "Tạo lại nhân vật" : "Tạo nhân vật"), el("span", "fw-user", opts.username));
    if (opts.onBack) {
      const back = button("fw-close", "✕", () => opts.onBack!());
      back.setAttribute("aria-label", "Quay lại");
      head.append(back);
    }

    const stage = el("section", "fw-stage");
    this.preview = new LookPreview(composer, this.look);
    stage.append(this.preview.el, this.name, el("p", "fw-tip", "Kéo để xoay"));

    this.pictures = new LazyPictures(this.options);
    if (opts.returning) {
      this.options.append(el("p", "fw-note", "Game có nhân vật mới! Hãy tạo lại nhân vật và chọn 1 bộ đồ làm quà. Tiền, cấp độ và quán của bạn vẫn giữ nguyên."));
    }
    this.addBases();
    this.addHair();
    this.addColors("Màu tóc", HAIR_COLORS, "hairColor");
    this.addColors("Màu mắt", EYE_COLORS, "eyeColor");
    if (opts.returning) this.addGifts();

    this.submit = button("fw-btn primary", "", () => void this.create());
    const foot = el("footer", "fw-foot");
    foot.append(this.error, this.submit);
    card.append(head, stage, this.options, foot);
    this.el.append(card);
    this.error.hidden = true;
    this.change();
  }

  mount(parent: HTMLElement = document.body) {
    parent.append(this.el);
    this.el.focus({ preventScroll: true });
  }

  destroy() {
    this.closed = true;
    this.pictures.clear();
    this.preview.destroy();
    this.el.remove();
  }

  // ---------------------------------------------------------------- Choices

  private group(title: string, className: string): HTMLElement {
    const list = el("div", className);
    list.setAttribute("role", "radiogroup");
    list.setAttribute("aria-label", title);
    this.options.append(el("h3", "", title), list);
    return list;
  }

  private option(list: HTMLElement, className: string, name: string, chosen: () => boolean, onPick: () => void): HTMLButtonElement {
    const b = button(className, "", () => {
      if (this.busy) return;
      onPick();
      this.change();
    });
    b.setAttribute("role", "radio");
    b.append(el("span", "fw-name", name));
    this.updates.push(() => {
      b.classList.toggle("selected", chosen());
      b.setAttribute("aria-checked", String(chosen()));
    });
    list.append(b);
    return b;
  }

  /** A card picture of a whole look, redrawn when `look()` changes and while its art could not be loaded. */
  private portrait(card: HTMLElement, look: () => Look, crop: "body" | "head") {
    const canvas = el("canvas", "fw-pic");
    // Head: only the hair and face, twice as large.
    canvas.width = crop === "body" ? 72 : 88;
    canvas.height = 88;
    const at = crop === "body" ? { x: 36, y: 84, scale: 1 } : { x: 44, y: 152, scale: 2 };
    card.prepend(canvas);
    let shown = "";
    let serial = 0;
    let visible = false;
    const draw = async () => {
      const next = look();
      const key = JSON.stringify(next);
      if (key === shown) return;
      shown = key;
      const mine = ++serial;
      const stale = () => mine !== serial || this.closed;
      await drawUntilComplete(() => this.composer.snapshot(next, canvas, { ...at, stale }), stale);
    };
    this.pictures.add(canvas, () => {
      visible = true;
      return draw();
    });
    this.updates.push(() => void (visible && draw()));
  }

  private addBases() {
    const list = this.group("Nhân vật", "fw-choices");
    for (const base of BASES) {
      const card = this.option(list, "fw-item", `${base.name} (${base.female ? "nữ" : "nam"})`, () => this.look.base === base.id, () => this.setBase(base.id));
      this.portrait(card, () => defaultLook(base.id), "body");
    }
  }

  private addHair() {
    const list = this.group("Kiểu tóc", "fw-choices");
    for (const { hair } of BASES) {
      const card = this.option(list, "fw-item", FASHION_ITEMS[hair].name, () => this.look.items.toc === hair, () => {
        this.touched.hair = true;
        this.look = equip(this.look, hair);
      });
      this.portrait(card, () => equip(this.look, hair), "head");
    }
  }

  private addColors(title: string, colors: readonly ColorDef[], key: "hairColor" | "eyeColor") {
    const list = this.group(title, "fw-swatches");
    for (const c of colors) {
      const b = this.option(list, "fw-swatch", c.name, () => this.look[key] === c.id, () => {
        this.touched[key] = true;
        this.look = { ...this.look, [key]: c.id };
        if (key === "eyeColor") this.preview.show("down");
      });
      const dot = el("span", "fw-dot");
      dot.style.background = c.swatch;
      b.prepend(dot);
    }
  }

  private addGifts() {
    const list = this.group("Quà cho bạn: chọn 1 bộ", "fw-choices gifts");
    this.giftList = list;
    for (const id of GIFT_OUTFITS) {
      const card = this.option(list, "fw-item", FASHION_ITEMS[id].name, () => this.gift === id, () => (this.gift = id));
      this.portrait(card, () => equip(this.look, id), "body");
    }
  }

  private setBase(id: BaseId) {
    const next = defaultLook(id);
    if (this.touched.hair) next.items.toc = this.look.items.toc;
    if (this.touched.hairColor) next.hairColor = this.look.hairColor;
    if (this.touched.eyeColor) next.eyeColor = this.look.eyeColor;
    this.look = next;
  }

  private change() {
    this.preview.setLook(this.gift ? equip(this.look, this.gift) : this.look);
    this.name.textContent = BASES.find((b) => b.id === this.look.base)!.name;
    for (const update of this.updates) update();
    this.error.hidden = true;
    this.renderSubmit();
  }

  private renderSubmit() {
    const needsGift = this.opts.returning && !this.gift;
    this.submit.disabled = this.busy;
    this.submit.textContent = this.busy ? "Đang tạo..." : needsGift ? "Chọn 1 bộ quà" : "Xong, vào chơi";
  }

  private async create() {
    if (this.busy) return;
    if (this.opts.returning && !this.gift) {
      // The gifts are at the end of the list: go there instead of leaving a dead button.
      this.options.scrollTo({ top: this.giftList!.offsetTop - this.options.offsetTop - 34, behavior: "smooth" });
      return;
    }
    this.busy = true;
    this.renderSubmit();
    const result = await this.opts.onCreate({ look: this.look, gift: this.gift }).catch((): FashionResult => ({ ok: false, error: "failed" }));
    this.busy = false;
    if (this.closed) return;
    this.renderSubmit();
    if (result.ok) return;
    this.error.textContent = "Chưa tạo được nhân vật, thử lại nhé.";
    this.error.hidden = false;
  }
}

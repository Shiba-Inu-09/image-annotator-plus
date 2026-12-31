import { getLanguage, Menu, Modal, App, setIcon } from "obsidian";
import { hitTest, Item } from "./model";

export function tr(zh: string, en: string): string { return getLanguage().toLowerCase().startsWith("zh") ? zh : en; }
export function iconButton(parent: HTMLElement, icon: string, title: string, action: () => void): HTMLButtonElement {
  const button = parent.createEl("button", { cls: "vf-ia-icon-button", attr: { type: "button", title, "aria-label": title } });
  setIcon(button, icon);
  button.addEventListener("click", action);
  return button;
}

// Lets a dialog be dragged by its title, so it can be moved off the part of the image it covers.
export function makeDraggable(modal: Modal): void {
  const handle = modal.titleEl, box = modal.modalEl;
  let x = 0, y = 0;
  box.addClass("vf-ia-draggable");
  handle.addClass("vf-ia-drag-handle");
  handle.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    event.preventDefault();
    const startX = event.clientX - x, startY = event.clientY - y;
    const move = (moved: PointerEvent): void => {
      x = moved.clientX - startX; y = moved.clientY - startY;
      box.style.setProperty("--vf-ia-dx", `${x}px`); box.style.setProperty("--vf-ia-dy", `${y}px`);
    };
    const end = (): void => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", end); handle.removeEventListener("pointercancel", end); };
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", end); handle.addEventListener("pointercancel", end);
  });
}

export interface Size { width: number; height: number }
export function size(value: unknown): Size | null {
  const v = value as Partial<Size> | null;
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 200 && n <= 20000;
  return v && ok(v.width) && ok(v.height) ? { width: Math.round(v.width), height: Math.round(v.height) } : null;
}

// Lets a dialog be resized by dragging any side or corner. The dialog stays centred, so the opposite side moves
// the same distance the other way. Double-clicking a side or corner goes back to the default size.
export function makeResizable(modal: Modal, initial: Size | null, changed: (value: Size | null) => void): void {
  const box = modal.modalEl;
  const apply = (value: Size | null): void => {
    if (value) { box.style.setProperty("--vf-ia-width", `${value.width}px`); box.style.setProperty("--vf-ia-height", `${value.height}px`); }
    else { box.style.removeProperty("--vf-ia-width"); box.style.removeProperty("--vf-ia-height"); }
  };
  apply(initial);
  box.addClass("vf-ia-resizable");
  const sides: [string, number, number][] = [["e", 1, 0], ["w", -1, 0], ["s", 0, 1], ["n", 0, -1], ["se", 1, 1], ["sw", -1, 1], ["ne", 1, -1], ["nw", -1, -1]];
  for (const [name, h, v] of sides) {
    const handle = box.createDiv({ cls: `vf-ia-resize vf-ia-resize-${name}` });
    handle.addEventListener("dblclick", () => { apply(null); changed(null); });
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      const rect = box.getBoundingClientRect(), view = box.ownerDocument.defaultView!;
      let value: Size | null = null;
      const fit = (wanted: number, limit: number): number => Math.round(Math.max(Math.min(280, limit), Math.min(limit, wanted)));
      const move = (moved: PointerEvent): void => {
        value = {
          width: fit(rect.width + 2 * h * (moved.clientX - event.clientX), view.innerWidth),
          height: fit(rect.height + 2 * v * (moved.clientY - event.clientY), view.innerHeight)
        };
        apply(value);
      };
      const end = (): void => {
        handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", end); handle.removeEventListener("pointercancel", end);
        if (value) changed(value);
      };
      handle.setPointerCapture(event.pointerId);
      handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", end); handle.addEventListener("pointercancel", end);
    });
  }
}

export class ConfirmModal extends Modal {
  private settled = false;
  constructor(app: App, private titleText: string, private acceptText: string, private resolve: (result: boolean) => void) { super(app); }
  onOpen(): void {
    this.setTitle(this.titleText);
    const actions = this.contentEl.createDiv({ cls: "vf-ia-dialog-actions" });
    const cancel = actions.createEl("button", { text: tr("继续编辑", "Keep editing") });
    cancel.addEventListener("click", () => this.finish(false));
    actions.createEl("button", { text: this.acceptText, cls: "mod-warning" }).addEventListener("click", () => this.finish(true));
    cancel.focus();
  }
  onClose(): void { if (!this.settled) { this.settled = true; this.resolve(false); } this.contentEl.empty(); }
  private finish(value: boolean): void { this.settled = true; this.resolve(value); this.close(); }
}

export function confirmDiscard(app: App): Promise<boolean> {
  return new Promise(resolve => new ConfirmModal(app, tr("放弃未保存的标注？", "Discard unsaved annotations?"), tr("放弃更改", "Discard changes"), resolve).open());
}

type ValueMode = "text" | "number" | "title";
class ValueModal extends Modal {
  private settled = false;
  constructor(app: App, private initial: string, private mode: ValueMode, private resolve: (value: string | null) => void) { super(app); }
  onOpen(): void {
    const numeric = this.mode === "number";
    const label = numeric ? tr("编号", "Number") : this.mode === "title" ? tr("图片标题（可留空）", "Picture title (optional)") : tr("标注文字", "Annotation text");
    this.setTitle(label);
    makeDraggable(this);
    const input = this.mode === "text" ? this.contentEl.createEl("textarea") : this.contentEl.createEl("input", { type: numeric ? "number" : "text" });
    input.addClass("vf-ia-text-input");
    input.value = this.initial;
    input.setAttribute("aria-label", label);
    if (input instanceof HTMLInputElement) { if (numeric) { input.min = "1"; input.max = "9999"; input.step = "1"; } else input.maxLength = 200; }
    const actions = this.contentEl.createDiv({ cls: "vf-ia-dialog-actions" });
    actions.createEl("button", { text: tr("取消", "Cancel") }).addEventListener("click", () => this.finish(null));
    const submit = actions.createEl("button", { text: tr("确定", "Apply"), cls: "mod-cta" });
    const valid = (): boolean => numeric ? /^\d+$/.test(input.value) && Number(input.value) > 0 && Number(input.value) <= 9999
      : this.mode === "title" ? input.value.length <= 200 : !!input.value.trim() && input.value.length <= 10000;
    const update = (): void => { submit.disabled = !valid(); };
    input.addEventListener("input", update);
    input.addEventListener("keydown", rawEvent => {
      const event = rawEvent as KeyboardEvent;
      if (event.key === "Enter" && (this.mode !== "text" || event.ctrlKey || event.metaKey) && valid()) { event.preventDefault(); this.finish(input.value.trim()); }
    });
    submit.addEventListener("click", () => { if (valid()) this.finish(input.value.trim()); });
    update();
    input.focus();
    input.select();
  }
  onClose(): void { if (!this.settled) { this.settled = true; this.resolve(null); } this.contentEl.empty(); }
  private finish(value: string | null): void { this.settled = true; this.resolve(value); this.close(); }
}
export function promptValue(app: App, initial = "", mode: ValueMode = "text"): Promise<string | null> {
  return new Promise(resolve => new ValueModal(app, initial, mode, resolve).open());
}

// Where the pictures behind badges are found: the picture itself and, if it was annotated, what was put on it.
// annotate opens the editor on the badge at that place among the items of the annotated picture with the id parent.
// link copies a link to the badge with that title, where the picture can be linked to (it is saved in the vault).
export interface PictureSource { asset(id: string): string | undefined; items(id: string): Item[] | undefined; annotate?: (parent: string, index: number) => void; link?: (title: string) => void }
// Given a place on a picture (in its own pixels), the badge there, if any: how to view and to annotate its picture.
export interface FoundBadge { title: string; open(): void; annotate?: () => void; copyLink?: () => void }
export function copyLinkLabel(title: string): string { return tr(`复制贴图${title ? `「${title}」` : ""}的链接`, `Copy link to pasted picture ${title}`.trim()); }
export type BadgeFinder = (x: number, y: number, tolerance: number) => FoundBadge | null;

// Finds the badges pasted inside the picture with this id; a click on one shows its picture, and so on inwards.
// Annotating one of them first closes every viewer on the way to it (closeOuter closes the ones outside this one).
export function innerBadges(app: App, id: string, source: PictureSource, closeOuter: () => void): BadgeFinder | undefined {
  const badges = (source.items(id) ?? []).map((item, index) => ({ item, index })).filter(({ item }) => item.type === "image" && !!source.asset(item.image ?? ""));
  if (!badges.length) return undefined;
  const measure = createEl("canvas").getContext("2d")!;
  return (x, y, tolerance) => {
    const found = [...badges].reverse().find(({ item }) => hitTest(item, { x, y }, measure, tolerance));
    if (!found) return null;
    const inner = found.item.image ?? "", title = found.item.text ?? "", annotate = source.annotate && ((): void => { closeOuter(); source.annotate?.(id, found.index); });
    const copyLink = source.link && ((): void => source.link?.(title));
    return {
      title, annotate, copyLink,
      open: () => {
        const viewer: PictureModal = new PictureModal(app, title, source.asset(inner)!, () => undefined, annotate, innerBadges(app, inner, source, () => { viewer.close(); closeOuter(); }), copyLink);
        viewer.open();
      }
    };
  };
}

// Shows a pasted picture at a readable size; clicking it switches between fitting the window and its real size,
// and clicking a badge pasted inside it shows that badge's picture.
export class PictureModal extends Modal {
  constructor(app: App, private titleText: string, private src: string, private closed: () => void, private annotate?: () => void, private badges?: BadgeFinder, private copyLink?: () => void) { super(app); }
  onOpen(): void {
    this.modalEl.addClass("vf-ia-viewer");
    // A badge opens on one click; the second click of a habitual double-click must not close or zoom the viewer.
    const opened = Date.now();
    for (const name of ["pointerdown", "mousedown", "click"]) this.containerEl.addEventListener(name, event => {
      if (Date.now() - opened < 400 && !(event.target as Element | null)?.closest?.("button")) { event.stopImmediatePropagation(); event.preventDefault(); }
    }, true);
    this.setTitle(this.titleText || tr("贴图", "Pasted picture"));
    makeDraggable(this);
    const frame = this.contentEl.createDiv({ cls: "vf-ia-viewer-frame" });
    const picture = frame.createEl("img", { attr: { src: this.src, alt: this.titleText } });
    const badgeAt = (event: MouseEvent): FoundBadge | null => {
      const box = picture.getBoundingClientRect(), scale = picture.naturalWidth / Math.max(1, box.width);
      return this.badges?.((event.clientX - box.left) * scale, (event.clientY - box.top) * picture.naturalHeight / Math.max(1, box.height), 4 * scale) ?? null;
    };
    picture.addEventListener("mousemove", event => picture.toggleClass("vf-ia-on-badge", !!badgeAt(event)));
    picture.addEventListener("click", event => {
      const badge = badgeAt(event);
      if (badge) badge.open(); else frame.toggleClass("is-actual", !frame.classList.contains("is-actual"));
    });
    const annotate = this.annotate, copyLink = this.copyLink;
    // Right-click offers what the buttons below do, and the same for a badge under the pointer.
    this.contentEl.addEventListener("contextmenu", event => {
      const badge = event.target === picture ? badgeAt(event) : null, menu = new Menu(), name = badge?.title ? `「${badge.title}」` : "";
      if (badge) menu.addItem(item => item.setTitle(tr(`查看贴图${name}`, `View pasted picture ${badge.title}`.trim())).setIcon("image").onClick(() => badge.open()));
      const inner = badge?.annotate;
      if (inner) menu.addItem(item => item.setTitle(tr(`标注贴图${name}`, `Annotate pasted picture ${badge.title}`.trim())).setIcon("square-dashed").onClick(inner));
      const link = badge?.copyLink;
      if (badge && link) menu.addItem(item => item.setTitle(copyLinkLabel(badge.title)).setIcon("link").onClick(link));
      if (annotate) menu.addItem(item => item.setTitle(tr("标注这张图片", "Annotate this picture")).setIcon("square-dashed").onClick(() => { this.close(); annotate(); }));
      if (copyLink) menu.addItem(item => item.setTitle(tr("复制这张图片的链接", "Copy link to this picture")).setIcon("link").onClick(copyLink));
      if (!badge && !annotate && !copyLink) return;
      event.preventDefault();
      menu.showAtPosition({ x: event.clientX, y: event.clientY });
    });
    if (!annotate && !copyLink) return;
    const actions = this.contentEl.createDiv({ cls: "vf-ia-dialog-actions" });
    if (copyLink) actions.createEl("button", { text: tr("复制链接", "Copy link") }).addEventListener("click", copyLink);
    if (annotate) actions.createEl("button", { text: tr("标注这张图片", "Annotate this picture"), cls: "mod-cta" }).addEventListener("click", () => { this.close(); annotate(); });
  }
  onClose(): void { this.contentEl.empty(); this.closed(); }
}

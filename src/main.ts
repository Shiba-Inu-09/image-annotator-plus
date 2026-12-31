import { editorLivePreviewField, Menu, MenuItem, Notice, Plugin, TFile, normalizePath } from "obsidian";
import { syntaxTree } from "@codemirror/language";
import { ImageAnnotatorModal } from "./editor";
import { pictureLinkTitles, showPictureTitles } from "./links";
import { EmbedContext } from "./embeds";
import { defaults, DrawTool, drawTool, hitTest, Item, linkTitle, Point, preferences, Preferences } from "./model";
import { AnnotationDocument, findBadge, parseDocument, Place, replacePicture, SIDECAR } from "./storage";
import { copyLinkLabel, innerBadges, PictureModal, size, Size, tr } from "./ui";

interface ImageConverterMenuOwner { addAnnotateImageMenuItem: (...args: unknown[]) => unknown }
const IMAGE_EXTENSIONS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp"]);
function isImageFile(file: TFile): boolean { return IMAGE_EXTENSIONS.has(file.extension.toLowerCase()); }
// Menus opened from the file list and tab headers keep their usual order; the command goes first only on images in notes.
const LIST_MENUS = new Set(["file-explorer-context-menu", "more-options", "tab-header", "sidebar-context-menu"]);
interface Badge { index: number; item: Item }
interface Spot { file: TFile; p: Point; tolerance: number }
// Presses on a badge are kept from whatever else listens on the image (zoom on click, cursor placement).
const GUARDED = ["pointerover", "pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"] as const;

export default class ImageAnnotatorPlugin extends Plugin {
  preferences: Preferences = { ...defaults };
  tool: DrawTool = "rect";
  windowSize: Size | null = null;
  savingPaths = new Set<string>();
  private preferenceWrite: Promise<void> = Promise.resolve();
  private imageConverterMenuOwner: ImageConverterMenuOwner | null = null;
  private originalImageConverterMenuMethod: ((...args: unknown[]) => unknown) | null = null;
  private patchedImageConverterMenuMethod: ((...args: unknown[]) => unknown) | null = null;
  // Where the button went down on an image in a note; that position is the one that counts for the click, because
  // the editor may move the image when the press puts the cursor on it.
  private press: (Spot & { time: number }) | null = null;
  // The last right-click on an image in a note. Obsidian fills its own menu for the image without the event, so what
  // was under the pointer is kept here. own is the menu shown from here, for when Obsidian has none; native says
  // that Obsidian built one, and then the one from here must not be there as well.
  private rightClick: { time: number; path: string; image: HTMLImageElement; spot: Spot | null; native: boolean; own: Menu | null } | null = null;
  private opening = false;
  // The image in a note that shows a hand because the pointer is over one of its badges.
  private hovered: HTMLElement | null = null;
  private opened = 0;
  private measure: CanvasRenderingContext2D | null = null;
  // Badge positions per annotation file, read when the pointer first reaches the image so a press can be judged at once.
  private badges = new Map<string, { mtime: number; list: Badge[] }>();
  private loading = new Map<string, Promise<Badge[]>>();

  async onload(): Promise<void> {
    const data: unknown = await this.loadData();
    const stored = data as { preferences?: unknown; tool?: unknown; windowSize?: unknown } | null;
    this.windowSize = size(stored?.windowSize);
    this.preferences = preferences(stored?.preferences);
    this.tool = drawTool(stored?.tool);
    this.registerEvent(this.app.workspace.on("file-menu", (menu, file, source) => {
      if (!(file instanceof TFile) || !isImageFile(file)) return;
      const inNote = !LIST_MENUS.has(source), click = inNote ? this.clickOn(file) : null;
      // Obsidian's menu may be built before or after the one from here is shown; either way only Obsidian's stays.
      if (click) { click.native = true; click.own?.hide(); click.own = null; }
      menu.addItem(item => {
        item.setTitle(tr("标注图片", "Annotate image")).setIcon("square-dashed").onClick(() => this.openAnnotator(file, click?.image));
        if (inNote) this.putFirst(menu, item);
      });
      if (inNote) this.addCopyLink(menu, file, true);
    }));
    this.registerDomEvent(window, "contextmenu", event => {
      const image = this.resolveImageElement(event.target), file = image && this.resolveImageFile(image);
      this.rightClick = image && file ? { time: Date.now(), path: file.path, image, spot: this.spot(event), native: false, own: null } : null;
    }, true);
    // A picture badge on an annotated image opens from the note itself, on a click.
    for (const name of GUARDED) this.registerDomEvent(window, name, event => this.guardBadge(event), true);
    this.registerDomEvent(window, "pointermove", event => this.hoverBadge(event), true);
    this.register(() => this.hovered?.toggleClass("vf-ia-on-badge", false));
    this.registerDomEvent(document, "contextmenu", event => {
      const image = this.resolveImageElement(event.target);
      if (!image) return;
      const file = this.resolveImageFile(image);
      if (!file) return;
      // Image Converter owns its own menu; its hook below appends our command.
      if (this.imageConverterMenuOwner) return;
      // Where Obsidian has a menu of its own for the image, the commands are in it already.
      const click = this.clickOn(file);
      if (click?.native) return;
      event.preventDefault();
      const menu = new Menu();
      menu.addItem(item => item.setTitle(tr("标注图片", "Annotate image")).setIcon("square-dashed").onClick(() => this.openAnnotator(file, image)));
      this.addCopyLink(menu, file);
      menu.showAtPosition({ x: event.clientX, y: event.clientY });
      if (click) click.own = menu;
    });
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => {
      if (!(file instanceof TFile) || !isImageFile(file)) return;
      const sidecar = this.app.vault.getAbstractFileByPath(oldPath + SIDECAR);
      if (!(sidecar instanceof TFile)) return;
      const destination = file.path + SIDECAR;
      if (this.app.vault.getAbstractFileByPath(destination)) { new Notice(tr("标注数据未移动：目标位置已有同名文件。", "Annotation data was not moved: destination already exists.")); return; }
      void this.app.vault.rename(sidecar, destination).catch(error => {
        console.error("Image Annotator: could not move annotation data", error);
        new Notice(tr("图片已移动，但标注数据移动失败。", "Image moved, but annotation data could not be moved."));
      });
    }));
    this.patchLinks();
    // A link to a pasted picture shows the picture's title only, in a rendered note and in the editor.
    this.registerMarkdownPostProcessor(el => showPictureTitles(el));
    this.registerEditorExtension(pictureLinkTitles({
      live: state => state.field(editorLivePreviewField, false) === true,
      // Obsidian names each piece of the text after the classes it gives it; where that cannot be read, nothing is taken for code.
      code: (state, pos) => { try { return /code|comment|math|frontmatter/i.test(syntaxTree(state).resolveInner(pos, 1).type.name); } catch { return false; } }
    }));
    this.ensureImageConverterMenuIntegration();
    this.registerInterval(window.setInterval(() => this.ensureImageConverterMenuIntegration(), 2000));
    this.addCommand({
      id: "annotate-active-image", name: tr("标注当前图片", "Annotate active image"),
      checkCallback: checking => {
        const file = this.app.workspace.getActiveFile();
        if (!file || !isImageFile(file)) return false;
        if (!checking) this.openAnnotator(file);
        return true;
      }
    });
  }

  remember(value: Preferences): void {
    this.preferences = preferences(value);
    this.persist();
  }

  rememberTool(value: DrawTool): void {
    if (value === this.tool) return;
    this.tool = value;
    this.persist();
  }

  rememberWindowSize(value: Size | null): void {
    this.windowSize = size(value);
    this.persist();
  }

  /** Flattened PNGs staged for "Copy file" live in the plugin's own folder, inside the vault. */
  get clipboardDir(): string {
    return normalizePath(`${this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`}/clipboard`);
  }

  private persist(): void {
    const snapshot = { preferences: { ...this.preferences }, tool: this.tool, windowSize: this.windowSize };
    this.preferenceWrite = this.preferenceWrite.then(() => this.saveData(snapshot)).catch(error => {
      console.error("Image Annotator: could not save preferences", error);
      new Notice(tr("常用样式保存失败", "Could not save style preferences"));
    });
  }

  onunload(): void { this.restoreImageConverterMenuIntegration(); }

  private openAnnotator(file: TFile, image?: HTMLImageElement): ImageAnnotatorModal {
    const note = this.app.workspace.getActiveFile();
    const context: EmbedContext | null = note?.extension === "md" ? { note } : null;
    if (context && image) {
      const container = image.closest(".markdown-preview-view, .markdown-source-view");
      const images = container ? Array.from(container.querySelectorAll<HTMLImageElement>("img")).filter(candidate => this.resolveImageFile(candidate)?.path === file.path) : [];
      const embeds = (this.app.metadataCache.getFileCache(context.note)?.embeds ?? []).filter(embed => this.app.metadataCache.getFirstLinkpathDest(embed.link, context.note.path)?.path === file.path);
      const index = images.indexOf(image);
      if (index >= 0 && embeds.length === images.length) context.preferredIndex = index;
    }
    const modal = new ImageAnnotatorModal(this.app, file, context, this);
    modal.open();
    return modal;
  }

  // Moves an item to the top of a menu that other code fills and shows. Obsidian has no public way to order items,
  // so this reaches into the menu and does nothing if its shape is not the expected one. It runs again when the menu
  // is shown, because items added later, or sorting by section, would otherwise put other entries above it.
  private putFirst(menu: Menu, item: MenuItem): void {
    const promote = (): void => {
      const items = (menu as unknown as { items?: unknown }).items;
      if (!Array.isArray(items)) return;
      const list = items as Array<{ section?: unknown; dom?: unknown }>, index = list.indexOf(item as unknown as { section?: unknown });
      if (index < 0) return;
      const entry = list[index];
      list.splice(index, 1);
      const sections = (menu as unknown as { sections?: unknown }).sections;
      if (Array.isArray(sections) && list.length) {
        // Sections are shown in the order the menu lists them; join the earliest one in use.
        const rank = (other: { section?: unknown }): number => { const at = sections.indexOf(other.section); return at < 0 ? sections.length : at; };
        entry.section = list.reduce((best, other) => rank(other) < rank(best) ? other : best).section;
      }
      list.unshift(entry);
      if (entry.dom instanceof HTMLElement && entry.dom.parentElement) entry.dom.parentElement.prepend(entry.dom);
    };
    promote();
    const shown = menu as unknown as Record<string, unknown>;
    for (const name of ["showAtPosition", "showAtMouseEvent"]) {
      const original = shown[name];
      if (typeof original !== "function") continue;
      const show = original as (this: Menu, ...values: unknown[]) => unknown;
      shown[name] = (...args: unknown[]): unknown => {
        try { promote(); } catch (error) { console.error("Image Annotator: could not reorder the menu", error); }
        const result: unknown = show.call(menu, ...args);
        return result;
      };
    }
  }

  private spot(event: MouseEvent): Spot | null {
    const image = this.resolveImageElement(event.target);
    if (!image || image.src.startsWith("data:") || !image.naturalWidth) return null;
    const file = this.resolveImageFile(image), rect = image.getBoundingClientRect();
    if (!file || !rect.width || !rect.height) return null;
    const scale = image.naturalWidth / rect.width;
    return { file, p: { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * image.naturalHeight / rect.height }, tolerance: 4 * scale };
  }

  // The badges of an annotated image: at once when they are known, otherwise after reading its annotation file.
  private badgesOf(file: TFile): Badge[] | Promise<Badge[]> {
    const sidecar = this.app.vault.getAbstractFileByPath(file.path + SIDECAR);
    if (!(sidecar instanceof TFile)) return [];
    const path = sidecar.path, mtime = (sidecar.stat as { mtime: number } | undefined)?.mtime ?? 0, known = this.badges.get(path);
    if (known?.mtime === mtime) return known.list;
    const pending = this.loading.get(path);
    if (pending) return pending;
    const task = this.app.vault.read(sidecar).then(text => {
      const list = parseDocument(text).items.flatMap((item, index) => item.type === "image" ? [{ index, item }] : []);
      if (this.badges.size > 100) this.badges.clear();
      this.badges.set(path, { mtime, list });
      return list;
    }).catch((): Badge[] => []).finally(() => { this.loading.delete(path); });
    this.loading.set(path, task);
    return task;
  }

  private badgeAt(list: Badge[], spot: Spot): Badge | undefined {
    this.measure ??= createEl("canvas").getContext("2d");
    const ctx = this.measure;
    return ctx ? [...list].reverse().find(badge => hitTest(badge.item, spot.p, ctx, spot.tolerance)) : undefined;
  }

  // Over a badge the pointer becomes a hand, as a click there opens the picture.
  private hoverBadge(event: MouseEvent): void {
    const spot = this.spot(event), list = spot ? this.badgesOf(spot.file) : [];
    const image = spot && Array.isArray(list) && this.badgeAt(list, spot) ? this.resolveImageElement(event.target) : null;
    if (image === this.hovered) return;
    this.hovered?.toggleClass("vf-ia-on-badge", false);
    image?.toggleClass("vf-ia-on-badge", true);
    this.hovered = image;
  }

  private guardBadge(event: MouseEvent): void {
    const spot = this.spot(event);
    if (event.type === "click") {
      const press = this.press;
      this.press = null;
      const from = press && Date.now() - press.time < 1000 && (!spot || spot.file === press.file) ? press : spot;
      if (!from || event.button !== 0) return;
      const list = this.badgesOf(from.file);
      if (Array.isArray(list)) {
        if (!this.badgeAt(list, from)) return;
        event.stopImmediatePropagation(); event.preventDefault();
      }
      // When the badges are not known yet the click goes on to the image as usual, and the picture still opens.
      // The second click of a habitual double-click does not open it again.
      if (this.opening || Date.now() - this.opened < 500) return;
      this.opening = true;
      void this.openBadge(from).finally(() => { this.opening = false; this.opened = Date.now(); });
      return;
    }
    if (!spot) { if (event.type === "mousedown") this.press = null; return; }
    const list = this.badgesOf(spot.file);
    if (event.type === "pointerover" || event.button !== 0) return;
    if (event.type === "mousedown") this.press = { ...spot, time: Date.now() };
    if (!Array.isArray(list) || !this.badgeAt(list, spot)) return;
    event.stopImmediatePropagation();
    // Cancelling a pointer event would also cancel the mouse events that follow it.
    if (event.type === "mousedown" || event.type === "dblclick") event.preventDefault();
  }

  // A [[image#title]] link opens the picture behind the badge with that title instead of the image file. Every way of
  // following a link ends in the workspace's openLinkText, so that is where such links are picked out.
  private patchLinks(): void {
    const workspace = this.app.workspace as unknown as { openLinkText?: (...args: unknown[]) => Promise<void> }, original = workspace.openLinkText;
    if (typeof original !== "function") return;
    let live = true;
    const patched = async (...args: unknown[]): Promise<void> => {
      const [linktext, sourcePath] = args;
      if (live && typeof linktext === "string" && await this.openLinkedPicture(linktext, typeof sourcePath === "string" ? sourcePath : "").catch(() => false)) return;
      await original.call(workspace, ...args);
    };
    workspace.openLinkText = patched;
    // If something else wrapped the function since, it cannot be put back; it then only passes links on.
    this.register(() => { live = false; if (workspace.openLinkText === patched) workspace.openLinkText = original; });
  }

  private async openLinkedPicture(linktext: string, sourcePath: string): Promise<boolean> {
    const at = linktext.indexOf("#"), wanted = at < 0 ? "" : linkTitle(linktext.slice(at + 1)).toLowerCase();
    if (!wanted) return false;
    const file = this.app.metadataCache.getFirstLinkpathDest(linktext.slice(0, at), sourcePath);
    if (!file || !isImageFile(file)) return false;
    return this.openPicture(file, saved => findBadge(saved, title => linkTitle(title).toLowerCase() === wanted));
  }

  // A right-click on a badge of an image in a note also offers a link to the badge's picture, below Annotate image
  // when that one is put first. The badges are known by then: they are read when the pointer reaches the image.
  // The right-click a menu for this image belongs to: the last one, if it was on the image a moment ago.
  private clickOn(file: TFile): ImageAnnotatorPlugin["rightClick"] {
    const click = this.rightClick;
    return click && Date.now() - click.time < 1000 && click.path === file.path ? click : null;
  }

  private addCopyLink(menu: Menu, file: TFile, first = false): void {
    const at = this.clickOn(file)?.spot, list = at ? this.badgesOf(file) : [];
    const badge = at && Array.isArray(list) ? this.badgeAt(list, at) : undefined;
    if (badge) menu.addItem(item => {
      item.setTitle(copyLinkLabel(badge.item.text ?? "")).setIcon("link").onClick(() => this.copyLink(file, badge.item.text ?? ""));
      if (first) this.putFirst(menu, item);
    });
  }

  private copyLink(file: TFile, title: string): void {
    const name = linkTitle(title);
    if (!name) { new Notice(tr("这个贴图还没有标题：请先在标注界面给它加上标题，链接靠标题找到它。", "This picture has no title yet: give it one in the editor first, as the link finds it by title.")); return; }
    // Written once: the title after the # is also what the link shows, see links.ts.
    const link = `[[${this.app.metadataCache.fileToLinktext(file, this.app.workspace.getActiveFile()?.path ?? "", false)}#${name}]]`;
    void navigator.clipboard.writeText(link).then(() => new Notice(tr(`已复制链接：${link}`, `Copied link: ${link}`)), (error: unknown) => {
      console.error("Image Annotator: clipboard failed", error); new Notice(tr("复制失败，请检查剪贴板权限", "Copy failed; check clipboard permissions"));
    });
  }

  private async openBadge(spot: Spot): Promise<void> {
    const badge = this.badgeAt(await this.badgesOf(spot.file), spot);
    if (badge) await this.openPicture(spot.file, () => ({ parent: null, index: badge.index }));
  }

  // Shows the picture behind one badge of an annotated image, chosen from what is saved; says whether it did.
  private async openPicture(file: TFile, pick: (saved: AnnotationDocument) => Place | null): Promise<boolean> {
    try {
      const sidecar = this.app.vault.getAbstractFileByPath(file.path + SIDECAR);
      if (!(sidecar instanceof TFile)) return false;
      const saved = parseDocument(await this.app.vault.read(sidecar)), place = pick(saved);
      const badgeIn = (parent: string | null, at: number): Item | undefined => {
        const found = (parent === null ? saved.items : saved.layers?.[parent]?.items)?.[at];
        return found?.type === "image" ? found : undefined;
      };
      const item = place ? badgeIn(place.parent, place.index) : undefined, id = item?.image ?? "", data = saved.assets?.[id];
      if (!place || !item || !data) return false;
      // Only the annotation file changes: the image in the note still shows the same badge.
      const annotate = (parent: string | null, at: number): void => {
        const inside = badgeIn(parent, at), picture = inside?.image ?? "", shown = saved.assets?.[picture];
        if (!inside || !shown) return;
        const layer = saved.layers?.[picture] ?? { baseImage: shown, items: [] };
        new ImageAnnotatorModal(this.app, file, null, this, {
          title: inside.text ?? "", baseImage: layer.baseImage, items: layer.items, assets: Object.entries(saved.assets ?? {}), layers: Object.entries(saved.layers ?? {}),
          save: async result => {
            await this.app.vault.process(sidecar, text => JSON.stringify(replacePicture(parseDocument(text), parent, at, picture, result)));
            this.badges.delete(sidecar.path);
            new Notice(tr("贴图标注已保存", "Picture annotations saved"));
          }
        }).open();
      };
      const source = { asset: (inner: string) => saved.assets?.[inner], items: (inner: string) => saved.layers?.[inner]?.items, annotate, link: (title: string) => this.copyLink(file, title) };
      const viewer: PictureModal = new PictureModal(this.app, item.text ?? "", data, () => undefined, () => annotate(place.parent, place.index), innerBadges(this.app, id, source, () => viewer.close()), () => this.copyLink(file, item.text ?? ""));
      viewer.open();
      return true;
    } catch (error) {
      console.error("Image Annotator: could not open the picture", error);
      new Notice(tr("无法打开这张贴图：标注文件已变化或损坏。", "Could not open this picture: the annotation file changed or is invalid."));
      return false;
    }
  }

  private ensureImageConverterMenuIntegration(): void {
    const owner = this.findImageConverterMenuOwner();
    if (!owner) { this.restoreImageConverterMenuIntegration(); return; }
    if (owner === this.imageConverterMenuOwner && owner.addAnnotateImageMenuItem === this.patchedImageConverterMenuMethod) return;
    this.restoreImageConverterMenuIntegration();
    const original = owner.addAnnotateImageMenuItem;
    const patched = (...args: unknown[]): unknown => {
      const result: unknown = original.apply(owner, args);
      const [menu, image] = args;
      if (menu instanceof Menu && this.isImageElement(image)) {
        const file = this.resolveImageFile(image);
        if (file) menu.addItem(item => {
          item.setTitle(tr("标注图片", "Annotate image")).setIcon("square-dashed").onClick(() => this.openAnnotator(file, image));
          this.putFirst(menu, item);
        });
        if (file) this.addCopyLink(menu, file, true);
      }
      return result;
    };
    owner.addAnnotateImageMenuItem = patched;
    this.imageConverterMenuOwner = owner;
    this.originalImageConverterMenuMethod = original;
    this.patchedImageConverterMenuMethod = patched;
  }

  private restoreImageConverterMenuIntegration(): void {
    if (this.imageConverterMenuOwner && this.originalImageConverterMenuMethod && this.imageConverterMenuOwner.addAnnotateImageMenuItem === this.patchedImageConverterMenuMethod) {
      this.imageConverterMenuOwner.addAnnotateImageMenuItem = this.originalImageConverterMenuMethod;
    }
    this.imageConverterMenuOwner = null;
    this.originalImageConverterMenuMethod = null;
    this.patchedImageConverterMenuMethod = null;
  }

  private findImageConverterMenuOwner(): ImageConverterMenuOwner | null {
    const manager = (this.app as unknown as { plugins?: { getPlugin?: (id: string) => unknown } }).plugins;
    const plugin = manager?.getPlugin?.("image-converter");
    if (!plugin || typeof plugin !== "object" && typeof plugin !== "function") return null;
    const queue: Array<{ value: object; depth: number }> = [{ value: plugin, depth: 0 }];
    const seen = new Set<object>();
    while (queue.length && seen.size < 200) {
      const current = queue.shift();
      if (!current || seen.has(current.value)) continue;
      seen.add(current.value);
      if (typeof (current.value as Partial<ImageConverterMenuOwner>).addAnnotateImageMenuItem === "function") return current.value as ImageConverterMenuOwner;
      if (current.depth >= 2) continue;
      for (const [key, child] of Object.entries(current.value)) {
        if (["app", "manifest", "settings"].includes(key) || !child || typeof child !== "object" && typeof child !== "function" || Array.isArray(child) || child instanceof HTMLElement) continue;
        queue.push({ value: child as object, depth: current.depth + 1 });
      }
    }
    return null;
  }

  private isImageElement(value: unknown): value is HTMLImageElement { return Boolean(value && typeof value === "object" && (value as Element).tagName === "IMG"); }
  private resolveImageElement(target: EventTarget | null): HTMLImageElement | null {
    if (!target || typeof target !== "object") return null;
    if (this.isImageElement(target)) return target;
    const wrapper = (target as Element).closest?.(".image-wrapper, .image-embed");
    const image = wrapper?.querySelector(".image-resize-container img, img");
    return this.isImageElement(image) ? image : null;
  }

  private resolveImageFile(image: HTMLImageElement): TFile | null {
    const wrapper = image.closest(".image-wrapper, .image-embed, .internal-embed");
    const path = image.getAttribute("data-path") ?? image.getAttribute("data-src") ?? wrapper?.getAttribute("data-path") ?? wrapper?.getAttribute("data-src") ?? wrapper?.getAttribute("src");
    const notePath = this.app.workspace.getActiveFile()?.path ?? "";
    if (path) {
      const linked = this.app.metadataCache.getFirstLinkpathDest(path, notePath);
      if (linked && isImageFile(linked)) return linked;
      const direct = this.app.vault.getAbstractFileByPath(normalizePath(path));
      if (direct instanceof TFile && isImageFile(direct)) return direct;
    }
    let src = (image.currentSrc || image.src).split("?")[0].split("#")[0];
    try { src = decodeURIComponent(src); } catch { /* Keep literal source when URI decoding fails. */ }
    const linked = this.app.metadataCache.getFirstLinkpathDest(src.split("/").pop() ?? "", notePath);
    return linked && isImageFile(linked) ? linked : null;
  }
}

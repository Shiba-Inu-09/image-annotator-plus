import { EditorState, RangeSetBuilder } from "@codemirror/state";
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from "@codemirror/view";

// A link to a pasted picture is written [[image.png#title]], with nothing after it to say what to show. Obsidian
// would show the image's path as well; here only the title is shown.
const IMAGE = /\.(?:png|jpe?g|webp|gif|bmp)$/i;
const LINK = /\[\[([^[\]|#\n]+\.(?:png|jpe?g|webp|gif|bmp))#([^[\]|\n]+)\]\]/gi;

// What a link to a pasted picture shows, given what the link points to; null for every other link.
export function pictureLinkText(href: string): string | null {
  const at = href.indexOf("#");
  if (at <= 0 || !IMAGE.test(href.slice(0, at))) return null;
  return href.slice(at + 1).split("#").filter(part => part.trim()).join(" > ").trim() || null;
}

// The same in a rendered note, where Obsidian has put "image.png > title" as the text of the link.
export function showPictureTitles(el: HTMLElement): void {
  el.querySelectorAll("a.internal-link").forEach(link => {
    const href = link.getAttribute("data-href") ?? "", title = pictureLinkText(href);
    if (title && link.textContent?.trim() === href.split("#").filter(part => !!part).join(" > ").trim()) link.textContent = title;
  });
}

export interface LinkDisplay {
  // Whether the editor shows links as they will look (live preview) and not as they are written.
  live(state: EditorState): boolean;
  // Whether the text at this place is code or the like, where nothing is a link.
  code(state: EditorState, pos: number): boolean;
}

// In the editor the path and the # are hidden while the cursor is elsewhere, as Obsidian does with the brackets.
export function pictureLinkTitles(display: LinkDisplay) {
  const hide = Decoration.replace({});
  const build = (view: EditorView): DecorationSet => {
    const builder = new RangeSetBuilder<Decoration>(), state = view.state;
    if (!display.live(state)) return builder.finish();
    const selected = view.hasFocus ? state.selection.ranges : [];
    let done = 0;
    for (const visible of view.visibleRanges) {
      const from = Math.max(done, state.doc.lineAt(visible.from).from), to = state.doc.lineAt(visible.to).to;
      if (from >= to) continue;
      const text = state.doc.sliceString(from, to);
      for (const match of text.matchAll(LINK)) {
        const start = from + match.index, end = start + match[0].length;
        // Not for an embedded image, nor where the cursor or the selection is: there the link is shown as written.
        if (match.index > 0 && text[match.index - 1] === "!" || selected.some(range => range.from <= end && range.to >= start)) continue;
        if (display.code(state, start + 2)) continue;
        builder.add(start + 2, start + 2 + match[1].length + 1, hide);
      }
      done = to;
    }
    return builder.finish();
  };
  return ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    private live: boolean;
    constructor(view: EditorView) { this.live = display.live(view.state); this.decorations = build(view); }
    update(update: ViewUpdate): void {
      const live = display.live(update.state);
      if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged || live !== this.live) { this.live = live; this.decorations = build(update.view); }
    }
  }, { decorations: plugin => plugin.decorations });
}

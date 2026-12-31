# Image Annotator Plus

English | [简体中文](README.zh-CN.md)

Image Annotator Plus is based on
[Image Annotator](https://github.com/AdlinZ/obsidian-image-annotator) by AdlinZ and
is installed as a separate plugin. It keeps the same annotation files and adds
pasted pictures (also inside one another), adjusting shapes after drawing, and a
resizable editor window.

Image Annotator Plus adds a focused annotation workspace to Obsidian. Open an image
from its context menu, add visual notes, and save a flattened PNG beside the
source file.

## Features

- Draw rectangles, arrows, freehand marks, straight lines, multiline text, numbered markers,
  solid redactions, and translucent highlights.
- Attach a picture from the clipboard (Ctrl+V or the toolbar button). It shows as a
  small titled badge; click the badge on the image in a note, or double-click it in the
  editor, to view the picture at full size. The saved PNG contains only the badge.
- Link to a titled picture badge from any note with `[[image-annotated.png#title]]`;
  following the link opens that picture, also when it is pasted inside another one.
  The link shows only the title; add `|other text` to show something else.
  **Copy link** in the picture viewer, or a right-click on the badge, writes the link
  for you.
- Select, move, resize, recolor, and delete individual annotations. Double-click
  text or a numbered marker with the select tool to edit its content.
- Drag the left or right side of a text to make its box narrower or wider: the
  text is broken into lines to fit, and its letters keep their size.
- Remember the last drawing tool, color, line width, and text size as the defaults
  for the next image; pick from six color swatches.
- Zoom, fit to window, view at actual size, and pan with Space-drag or the middle
  mouse button, or use the hand button on touchscreens. Ctrl/Cmd+wheel zooms around the pointer.
- Undo and redo annotation changes.
- Save a PNG and editable annotation data beside the source image, then reopen
  the PNG to continue editing individual annotations.
- Copy a flattened PNG to the clipboard where image clipboard access is available.
- Copy the image as a file (Windows and macOS desktop) and paste it into a file
  manager or another app, such as a Google Drive folder. Unsaved annotations are
  included: the flattened PNG is staged in the plugin's own folder until the next copy.
- Replace one chosen image embed or all matching embeds in the current note.
- Confirm before discarding unsaved changes; prevent duplicate and conflicting saves.

The first save leaves the original image untouched and creates
`<original-name>-annotated.png`. Opening an existing `-annotated.png`
derivative and saving it updates that derivative. Files created by earlier
versions with the `-标注.png` suffix remain supported and are updated in place.

Each editable PNG has a companion `<image>.png.annotator.json` file containing
an immutable base-image snapshot and annotation objects. Keep both files to
continue editing. Renaming or moving a PNG in Obsidian while the plugin is enabled
also moves its companion file. When moving files outside Obsidian, move both files
and keep their names paired. Changing the original source image does not affect
the saved snapshot. An externally changed PNG or invalid companion file is rejected
instead of silently restoring stale annotations.

Old flattened PNGs remain usable as backgrounds; annotations already baked into
their pixels cannot be recovered as individual objects.

## Usage

1. Right-click a supported image in the file explorer or an image embed.
2. Select **Annotate image**.
3. Add annotations and select the save button.
4. Keep the original embed, replace the selected occurrence, or replace all matches.

Ctrl/Cmd+Z undoes, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y redoes, Ctrl/Cmd+S saves,
and Delete removes a selected annotation. Escape prompts before discarding changes.

Supported source formats are PNG, JPEG, WebP, GIF, and BMP. Exports are PNG
files. Animated images are flattened to the frame displayed when opened.

## Privacy

Image Annotator Plus works entirely inside your vault. It does not use the network,
collect telemetry, or access files outside the vault. **Copy file** asks the
operating system (PowerShell on Windows, `osascript` on macOS) to place the file
on the clipboard.

The companion JSON contains the original, unredacted base image. Share only the
flattened PNG or the copied image when sharing redacted content. Clipboard output
contains neither editable objects nor the base-image snapshot.

## Languages

The interface follows Obsidian's language automatically. Chinese is shown for
Chinese locales; all other locales use English.

## Manual installation

Download `main.js`, `manifest.json`, and `styles.css` from the latest release
and place them in:

```text
<vault>/.obsidian/plugins/image-annotator-plus/
```

Reload Obsidian and enable **Image Annotator Plus** under Community plugins.

## Development

```bash
npm install
npm run build
npm run lint
npx playwright install chromium
npm test
```

Build output is written to `dist/`. Browser regression tests cover drawing,
editing, clipboard pixels, persistence, write failures, reference replacement,
and desktop/mobile layouts. QA screenshots are written to `work/qa/`.

## License

[MIT](LICENSE). Based on Image Annotator, copyright (c) 2026 AdlinZ.

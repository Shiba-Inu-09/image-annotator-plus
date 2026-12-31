# Changelog

## Unreleased

- Dragging the left or right side of a text sets the width of its box, and the
  text is broken into lines to fit. The letters keep their size, which is set
  in the size field; the corner handle no longer scales a text.

## 1.0.2

- Link to a pasted picture from any note with `[[image.png#title]]`:
  following the link opens the picture behind the badge with that title, also
  when it is pasted inside another picture. The link shows only the title, in
  reading view and in live preview, unless it is given other text after a `|`.
- **Copy link** in the picture viewer writes the link. So does a right-click on
  a badge, on an image in a note or in the picture viewer.
- Brighter default red, green, and blue swatches, for dark backgrounds.
- Fixed: right-clicking an image in a note could show the plugin's commands
  twice, in Obsidian's menu and in a second menu next to it.

## 1.0.1

- With a picture badge selected, **Replace picture** swaps the picture behind
  it for the one in the clipboard; the title, place and size stay.

## 1.0.0

First release of Image Annotator Plus, based on Image Annotator 1.0.2 by AdlinZ.
Changes since that version:

- Drag a rectangle, arrow, line, or highlight right after drawing it to move it,
  without switching to the Select tool. Drag a side or corner of a rectangle or
  highlight to adjust its edges one at a time.
- Text stays selected after it is placed: drag it to move it, drag its corner
  handle or change **Size** to resize it, or double-click it to edit it.
- Attach a picture to the image with Ctrl+V or the **Paste image** button. It
  appears as a small badge with an optional title, on top of everything else;
  double-click the badge in the editor to view the picture at full size. The
  badge can be moved, resized, retitled, and deleted like other annotations.
- The pointer becomes a hand over a picture badge on an image in a note.
- Click a picture badge on an annotated image in a note to view the picture,
  without opening the editor. Presses on a badge no longer reach the
  image underneath, so it does not zoom.
- Annotate a pasted picture itself: **Annotate this picture** in the picture
  viewer opens it in an editor of its own, and its annotations stay editable.
- Drag the text, title, and picture dialogs by their title.
- List **Annotate image** first when right-clicking an image in a note.
- Resize the editor window by dragging any side or corner; the size is
  remembered, and a double-click on a side or corner restores the default.
- Paste pictures while annotating a pasted picture too, at any depth; in the
  picture viewer, click a badge inside the picture to view what it holds, and
  annotate that picture from there as well. Right-click in the viewer for the
  same actions.
- With **Select**, drag a side or corner of any rectangle or highlight to
  resize it; the cursor shows what a press will do.
- Pick a colour right after drawing something to recolour it; the colour also
  stays the default for what is drawn next.
- Add a **Line** tool next to the pen for drawing straight lines.
- Refresh images already shown in notes after saving over an annotated image.
  Previously only the first save appeared until the note was reopened.
- Remember the last drawing tool and open the next image with it selected.
- Add **Copy file** beside the save button (Windows and macOS desktop): copies
  the image as a file for pasting into a file manager or another app. Unsaved
  annotations are flattened into a PNG staged in the plugin's own folder.

## Image Annotator 1.0.2 (original plugin)

- Edit individual annotations: selection, movement, resizing, deletion, styles,
  multiline text, and numbered-marker values.
- Add sequential numbered markers, solid redactions, and translucent highlights.
- Save a base-image snapshot and editable objects in a companion JSON file;
  restore objects when reopening a PNG and follow Obsidian image renames.
- Copy flattened images without annotation data to the clipboard.
- Remember common styles and provide six color swatches.
- Pan with Space-drag or the middle mouse button; zoom around the pointer.
- Replace one selected embed or all matches, preserving wiki dimensions and
  standard Markdown alt text and titles.
- Protect unsaved work, block repeat/conflicting saves, and restore previous
  files after failed writes.
- Include the Image Converter context-menu integration fix from September 4.

Editable companion files include the unredacted base image. Share the PNG alone
when distributing redacted results. Existing flattened annotations cannot be
recovered as editable objects.

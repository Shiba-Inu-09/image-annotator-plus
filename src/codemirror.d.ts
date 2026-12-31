// Obsidian provides this module to plugins; only what is used here is described.
declare module "@codemirror/language" {
  export function syntaxTree(state: import("@codemirror/state").EditorState): { resolveInner(pos: number, side?: -1 | 0 | 1): { type: { name: string } } };
}

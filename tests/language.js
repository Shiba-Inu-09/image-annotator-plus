// Stands in for Obsidian's syntax tree: a line indented by four spaces is code, everything else is not.
export const syntaxTree = state => ({ resolveInner: pos => ({ type: { name: state.doc.lineAt(pos).text.startsWith("    ") ? "hmd-codeblock" : "hmd-internal-link" } }) });

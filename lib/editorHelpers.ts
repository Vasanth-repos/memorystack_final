export interface TextSelection {
  start: number;
  end: number;
}

/**
 * Inserts a snippet at the current selection and returns the updated text
 * plus the ideal next cursor position (e.g. inside `()`, `[]`, `{}`, `""`).
 */
export function insertSnippetAtSelection(
  value: string,
  selection: TextSelection,
  snippet: string
): { text: string; selection: TextSelection } {
  const start = Math.max(0, Math.min(selection.start, value.length));
  const end = Math.max(start, Math.min(selection.end, value.length));
  const text = value.slice(0, start) + snippet + value.slice(end);

  const pairs = new Set(['()', '[]', '{}', '""', "''"]);
  const offset = pairs.has(snippet) ? 1 : snippet.length;
  const cursor = start + offset;
  return { text, selection: { start: cursor, end: cursor } };
}

/**
 * Applies auto-indentation when a single newline is inserted on a mobile keyboard.
 * Preserves the previous line's indentation and adds 4 spaces after `:` or `{`.
 */
export function applyMobileAutoIndent(
  prevValue: string,
  nextValue: string
): { text: string; cursorOffset?: number } {
  if (nextValue.length !== prevValue.length + 1) {
    return { text: nextValue };
  }

  // Find the single inserted character index
  let diffIdx = 0;
  while (diffIdx < prevValue.length && prevValue[diffIdx] === nextValue[diffIdx]) {
    diffIdx++;
  }

  if (nextValue[diffIdx] !== '\n') {
    return { text: nextValue };
  }

  const beforeNewline = nextValue.slice(0, diffIdx);
  const lastLineStart = beforeNewline.lastIndexOf('\n') + 1;
  const prevLine = beforeNewline.slice(lastLineStart);
  const indentMatch = prevLine.match(/^([ \t]*)/);
  const baseIndent = indentMatch ? indentMatch[1] : '';
  const trimmedPrev = prevLine.trim();
  const extraIndent = trimmedPrev.endsWith(':') || trimmedPrev.endsWith('{') ? '    ' : '';
  const indent = baseIndent + extraIndent;

  if (!indent) {
    return { text: nextValue };
  }

  const afterNewline = nextValue.slice(diffIdx + 1);
  const text = beforeNewline + '\n' + indent + afterNewline;
  return { text, cursorOffset: diffIdx + 1 + indent.length };
}

/**
 * Removes up to 4 leading spaces from the line containing the cursor.
 */
export function outdentCurrentLine(
  value: string,
  selection: TextSelection
): { text: string; selection: TextSelection } {
  const pos = Math.max(0, Math.min(selection.start, value.length));
  const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
  const lineSlice = value.slice(lineStart);
  const spaceMatch = lineSlice.match(/^ {1,4}/);
  if (!spaceMatch) {
    return { text: value, selection };
  }
  const removed = spaceMatch[0].length;
  const text = value.slice(0, lineStart) + value.slice(lineStart + removed);
  const nextCursor = Math.max(lineStart, pos - removed);
  return { text, selection: { start: nextCursor, end: nextCursor } };
}

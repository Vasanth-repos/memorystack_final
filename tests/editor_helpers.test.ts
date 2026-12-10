import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyMobileAutoIndent,
  insertSnippetAtSelection,
  outdentCurrentLine,
} from '../lib/editorHelpers.ts';

test('insertSnippetAtSelection places cursor inside bracket/quote pairs', () => {
  const res = insertSnippetAtSelection('def solve', { start: 9, end: 9 }, '()');
  assert.equal(res.text, 'def solve()');
  assert.deepEqual(res.selection, { start: 10, end: 10 });

  const bracket = insertSnippetAtSelection('arr', { start: 3, end: 3 }, '[]');
  assert.equal(bracket.text, 'arr[]');
  assert.deepEqual(bracket.selection, { start: 4, end: 4 });

  const kw = insertSnippetAtSelection('    ', { start: 4, end: 4 }, 'return ');
  assert.equal(kw.text, '    return ');
  assert.deepEqual(kw.selection, { start: 11, end: 11 });
});

test('applyMobileAutoIndent preserves indent and adds 4 spaces after colon or brace', () => {
  const pyNext = applyMobileAutoIndent('    if x > 0:', '    if x > 0:\n');
  assert.equal(pyNext.text, '    if x > 0:\n        ');
  assert.equal(pyNext.cursorOffset, 22);

  const cppNext = applyMobileAutoIndent('  for (int i = 0; i < n; i++) {', '  for (int i = 0; i < n; i++) {\n');
  assert.equal(cppNext.text, '  for (int i = 0; i < n; i++) {\n      ');

  const plainNext = applyMobileAutoIndent('    x = 1', '    x = 1\n');
  assert.equal(plainNext.text, '    x = 1\n    ');
});

test('outdentCurrentLine removes up to 4 leading spaces and shifts cursor', () => {
  const res = outdentCurrentLine('def f():\n        return 1', { start: 18, end: 18 });
  assert.equal(res.text, 'def f():\n    return 1');
  assert.deepEqual(res.selection, { start: 14, end: 14 });
});

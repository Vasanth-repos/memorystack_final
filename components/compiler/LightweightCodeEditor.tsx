import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Code2,
  IndentDecrease,
  IndentIncrease,
  Undo2,
} from 'lucide-react-native';
import { COLORS as C } from '../../constants/topics';
import { checkSyntax } from '../../lib/codeEvaluator';
import {
  applyMobileAutoIndent,
  insertSnippetAtSelection,
  outdentCurrentLine,
  type TextSelection,
} from '../../lib/editorHelpers';
import type { SupportedLanguage } from '../../types/problem';

const QUICK_SYMBOLS = [
  { label: '()', snippet: '()' },
  { label: '[]', snippet: '[]' },
  { label: '{}', snippet: '{}' },
  { label: '""', snippet: '""' },
  { label: ':', snippet: ':' },
  { label: ';', snippet: ';' },
  { label: '=', snippet: ' = ' },
  { label: '==', snippet: ' == ' },
  { label: '!=', snippet: ' != ' },
  { label: '<=', snippet: ' <= ' },
  { label: '>=', snippet: ' >= ' },
  { label: 'return', snippet: 'return ' },
];

export function LightweightCodeEditor({
  value,
  onChange,
  onReset,
  onFocusEditor,
  language = 'python',
}: {
  value: string;
  onChange: (v: string) => void;
  onReset?: () => void;
  onFocusEditor?: () => void;
  language?: SupportedLanguage;
}) {
  const historyRef = useRef<string[]>([]);
  const inputRef = useRef<TextInput>(null);
  const [selection, setSelection] = useState<TextSelection>({
    start: value.length,
    end: value.length,
  });
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const lineCount = useMemo(() => Math.max(12, value.split('\n').length), [value]);
  const syntaxStatus = useMemo(() => {
    if (!value.trim()) return { valid: true, message: 'Ready' };
    const res = checkSyntax(value, language);
    return {
      valid: res.valid,
      message: res.valid ? 'Syntax OK' : res.error || 'Syntax error',
    };
  }, [value, language]);

  const pushHistory = (prev: string) => {
    const hist = historyRef.current;
    if (hist[hist.length - 1] !== prev) {
      hist.push(prev);
      if (hist.length > 30) hist.shift();
    }
  };

  const applySelectionLater = (nextSel: TextSelection) => {
    setSelection(nextSel);
    requestAnimationFrame(() => {
      inputRef.current?.setNativeProps({ selection: nextSel });
    });
  };

  const handleChangeText = (next: string) => {
    pushHistory(value);
    const indented = applyMobileAutoIndent(value, next);
    onChange(indented.text);
    if (indented.cursorOffset !== undefined) {
      applySelectionLater({ start: indented.cursorOffset, end: indented.cursorOffset });
    }
  };

  const handleInsertSnippet = (snippet: string) => {
    pushHistory(value);
    const res = insertSnippetAtSelection(value, selection, snippet);
    onChange(res.text);
    applySelectionLater(res.selection);
    inputRef.current?.focus();
  };

  const handleOutdent = () => {
    pushHistory(value);
    const res = outdentCurrentLine(value, selection);
    onChange(res.text);
    applySelectionLater(res.selection);
    inputRef.current?.focus();
  };

  const handleUndo = () => {
    const prev = historyRef.current.pop();
    if (prev !== undefined) {
      onChange(prev);
    }
  };

  return (
    <View style={s.container}>
      {/* Editor Top Bar */}
      <View style={s.topBar}>
        <View style={s.titleRow}>
          <Code2 size={15} color={C.primary} style={{ marginRight: 6 }} />
          <Text style={s.titleText}>CODE EDITOR</Text>
        </View>
        <View style={s.toolsRow}>
          <Pressable style={s.toolButton} onPress={handleUndo} accessibilityLabel="Undo">
            <Undo2 size={13} color="#CBD5E1" />
          </Pressable>
          <Pressable
            style={s.toolButton}
            onPress={() => handleInsertSnippet('    ')}
            accessibilityLabel="Indent"
          >
            <IndentIncrease size={13} color="#CBD5E1" />
          </Pressable>
          <Pressable style={s.toolButton} onPress={handleOutdent} accessibilityLabel="Outdent">
            <IndentDecrease size={13} color="#CBD5E1" />
          </Pressable>
          {onReset && (
            <Pressable
              style={s.toolButton}
              onPress={() => {
                pushHistory(value);
                onReset();
              }}
            >
              <Text style={s.toolButtonText}>Template</Text>
            </Pressable>
          )}
          <Pressable style={s.toolButton} onPress={() => handleChangeText('')}>
            <Text style={[s.toolButtonText, { color: '#EF4444' }]}>Clear</Text>
          </Pressable>
          {keyboardVisible && (
            <Pressable
              style={[s.toolButton, s.doneButton]}
              onPress={() => Keyboard.dismiss()}
              accessibilityLabel="Hide keyboard"
            >
              <ChevronDown size={13} color="#fff" />
              <Text style={s.doneButtonText}>Done</Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Mobile Keyboard Quick-Symbol Bar */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.symbolBar}
        contentContainerStyle={s.symbolBarContent}
        keyboardShouldPersistTaps="always"
      >
        <Pressable style={s.tabChip} onPress={() => handleInsertSnippet('    ')}>
          <Text style={s.tabChipText}>⇥ Tab</Text>
        </Pressable>
        {QUICK_SYMBOLS.map(item => (
          <Pressable
            key={item.label}
            style={s.symbolChip}
            onPress={() => handleInsertSnippet(item.snippet)}
          >
            <Text style={s.symbolChipText}>{item.label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* Editor Frame with Line Numbers */}
      <View style={s.frame}>
        <View style={s.gutter}>
          {Array.from({ length: lineCount }, (_, idx) => (
            <Text key={idx} style={s.lineNum}>
              {idx + 1}
            </Text>
          ))}
        </View>
        <ScrollView
          horizontal
          keyboardShouldPersistTaps="handled"
          showsHorizontalScrollIndicator={true}
          style={{ flex: 1 }}
        >
          <TextInput
            ref={inputRef}
            multiline
            value={value}
            onChangeText={handleChangeText}
            onFocus={onFocusEditor}
            onSelectionChange={e => setSelection(e.nativeEvent.selection)}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="no"
            spellCheck={false}
            smartInsertDelete={false}
            keyboardType={Platform.OS === 'ios' ? 'ascii-capable' : 'default'}
            textAlignVertical="top"
            scrollEnabled={false}
            style={s.input}
            maxLength={50000}
            placeholder="// Write your solution code here..."
            placeholderTextColor="#4B5563"
          />
        </ScrollView>
      </View>

      {/* Live Syntax & Line Count Footer */}
      <View style={s.footer}>
        <View style={s.syntaxRow}>
          {syntaxStatus.valid ? (
            <CheckCircle2 size={13} color="#34D399" />
          ) : (
            <AlertCircle size={13} color="#F87171" />
          )}
          <Text
            numberOfLines={1}
            style={[s.syntaxText, { color: syntaxStatus.valid ? '#34D399' : '#FCA5A5' }]}
          >
            {syntaxStatus.message}
          </Text>
        </View>
        <Text style={s.charCount}>
          {value.split('\n').length}L · {value.length} chars
        </Text>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  container: {
    marginTop: 14,
    marginBottom: 10,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1E2433',
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#2D3748',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  titleText: {
    color: '#94A3B8',
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  toolsRow: {
    flexDirection: 'row',
    gap: 5,
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  toolButton: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#334155',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  toolButtonText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '700',
  },
  doneButton: {
    backgroundColor: C.primary,
    borderColor: C.primary,
    gap: 3,
  },
  doneButtonText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
  },
  symbolBar: {
    backgroundColor: '#171C28',
    borderBottomWidth: 1,
    borderBottomColor: '#2D3748',
  },
  symbolBarContent: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 6,
    flexDirection: 'row',
  },
  tabChip: {
    backgroundColor: '#232B3E',
    borderWidth: 1,
    borderColor: C.primary,
    borderRadius: 7,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  tabChipText: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '800',
  },
  symbolChip: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 7,
    paddingHorizontal: 11,
    paddingVertical: 5,
    minWidth: 34,
    alignItems: 'center',
  },
  symbolChipText: {
    color: '#E2E8F0',
    fontFamily: 'monospace',
    fontSize: 12.5,
    fontWeight: '700',
  },
  frame: {
    minHeight: 340,
    backgroundColor: '#0F131C',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#1E2433',
    flexDirection: 'row',
    overflow: 'hidden',
  },
  gutter: {
    width: 34,
    paddingTop: 14,
    paddingBottom: 14,
    backgroundColor: '#0B0E16',
    borderRightWidth: 1,
    borderRightColor: '#1E2433',
    alignItems: 'flex-end',
    paddingRight: 7,
  },
  lineNum: {
    color: '#475569',
    fontFamily: 'monospace',
    fontSize: 12,
    lineHeight: 20,
  },
  input: {
    minWidth: 580,
    minHeight: 340,
    padding: 14,
    color: '#E2E8F0',
    fontFamily: 'monospace',
    fontSize: 13.5,
    lineHeight: 20,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#171C28',
    borderBottomLeftRadius: 12,
    borderBottomRightRadius: 12,
    borderWidth: 1,
    borderColor: '#1E2433',
    paddingHorizontal: 12,
    paddingVertical: 7,
    gap: 8,
  },
  syntaxRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  syntaxText: {
    fontSize: 11,
    fontWeight: '700',
    flexShrink: 1,
  },
  charCount: {
    color: '#64748B',
    fontSize: 10.5,
    fontWeight: '600',
  },
});

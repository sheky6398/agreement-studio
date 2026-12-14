import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Placeholder from '@tiptap/extension-placeholder';
import Table from '@tiptap/extension-table';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import TableRow from '@tiptap/extension-table-row';
import TextAlign from '@tiptap/extension-text-align';
import Underline from '@tiptap/extension-underline';
import type { Editor } from '@tiptap/react';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { nanoid } from 'nanoid';
import { useTranslation } from '../i18n';
import { toNfc } from '../lib/normalize';
import {
  containsDevanagari,
  getTransliterationCandidates,
  prevGraphemeLength,
} from '../lib/transliterate';
import type {
  Field,
  FieldDisplay,
  Lang,
  NumberingStyle,
  TiptapJSON,
  TypingMode,
} from '../model/types';
import { useAppStore } from '../store/useAppStore';
import { ClauseActionSheet, type ClauseActionTarget } from './ClauseActionSheet';
import { ReorderSheet, type ReorderClauseItem } from './ReorderSheet';
import { SuggestionBar } from './SuggestionBar';
import { Toolbar, type EditorActiveLang } from './Toolbar';
import { ClauseNode, type ClauseNodeStorage } from './extensions/ClauseNode';
import { FieldMark } from './extensions/FieldMark';
import { LangMark } from './extensions/LangMark';
import { SignatureBlockNode } from './extensions/SignatureBlockNode';
import './editor.css';

export interface AgreementEditorHandle {
  undo: () => void;
  redo: () => void;
  canUndo: () => boolean;
  canRedo: () => boolean;
  flush: () => void;
  getJSON: () => TiptapJSON;
  insertField: (fieldId: string, display?: FieldDisplay, placeholder?: string) => void;
}

export interface AgreementEditorProps {
  initialContent: TiptapJSON;
  fields: Field[];
  docLang: Lang;
  numbering: NumberingStyle;
  typingMode: TypingMode;
  onContentChange: (content: TiptapJSON) => void;
  onEditorReady?: (api: AgreementEditorHandle) => void;
}

interface LastCommittedToken {
  roman: string;
  hindi: string;
  trigger: string;
  from: number;
  to: number;
}

interface RomanTokenMatch {
  token: string;
  from: number;
  to: number;
}

interface ClauseSlot {
  id: string;
  pos: number;
  node: ProseMirrorNode;
}

interface StorageCarrier {
  clause?: ClauseNodeStorage;
}

const COMMIT_TRIGGERS = new Set([' ', '.', ',', ';', ':', '?', '!', '।', '/', '-', ')']);
const ROMAN_TAIL_RE = /([a-zA-Z]+)$/;
const CONTENT_DEBOUNCE_MS = 350;

function extractRomanBeforePos(doc: ProseMirrorNode, pos: number): RomanTokenMatch | null {
  if (pos < 0 || pos > doc.content.size) {
    return null;
  }
  const $pos = doc.resolve(pos);
  if (!$pos.parent.isTextblock || $pos.parentOffset === 0) {
    return null;
  }
  const textBefore = $pos.parent.textBetween(0, $pos.parentOffset, undefined, '\ufffc');
  if (textBefore.endsWith('\ufffc')) {
    return null;
  }
  const match = ROMAN_TAIL_RE.exec(textBefore);
  if (!match || !match[1]) {
    return null;
  }
  const token = match[1];
  return {
    token,
    from: pos - token.length,
    to: pos,
  };
}

function extractRomanBeforeCursor(view: EditorView): RomanTokenMatch | null {
  const { selection } = view.state;
  if (!selection.empty) {
    return null;
  }
  return extractRomanBeforePos(view.state.doc, selection.from);
}

function collectClauseSlots(doc: ProseMirrorNode): ClauseSlot[] {
  const slots: ClauseSlot[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'clause') {
      const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
      slots.push({ id, pos, node });
      return false;
    }
    return true;
  });
  return slots;
}

function tryRestoreCommittedRoman(
  view: EditorView,
  lastCommitted: LastCommittedToken | null
): boolean {
  if (!lastCommitted) {
    return false;
  }
  const { state } = view;
  const { selection } = state;
  if (!selection.empty) {
    return false;
  }

  const cursorPos = selection.from;
  let replaceTo: number | null = null;

  if (cursorPos === lastCommitted.to) {
    const slice = state.doc.textBetween(lastCommitted.from, lastCommitted.to);
    if (slice === `${lastCommitted.hindi}${lastCommitted.trigger}`) {
      replaceTo = lastCommitted.to;
    }
  } else if (cursorPos === lastCommitted.from + lastCommitted.hindi.length) {
    const slice = state.doc.textBetween(lastCommitted.from, cursorPos);
    if (slice === lastCommitted.hindi) {
      replaceTo = cursorPos;
    }
  }

  if (replaceTo === null) {
    return false;
  }

  const romanNode = state.schema.text(lastCommitted.roman);
  const tr = state.tr.replaceWith(lastCommitted.from, replaceTo, romanNode);
  const nextCursor = lastCommitted.from + lastCommitted.roman.length;
  tr.setSelection(TextSelection.create(tr.doc, nextCursor)).scrollIntoView();
  view.dispatch(tr);
  return true;
}

export const AgreementEditor: React.FC<AgreementEditorProps> = ({
  initialContent,
  fields: _fields,
  docLang,
  numbering,
  typingMode,
  onContentChange,
  onEditorReady,
}) => {
  const { t } = useTranslation();
  const userWords = useAppStore((state) => state.settings.userWords);

  const [activeLang, setActiveLang] = useState<EditorActiveLang>(() =>
    docLang === 'en' ? 'en' : 'hi'
  );
  const [romanBuffer, setRomanBuffer] = useState<string>('');
  const [romanRange, setRomanRange] = useState<{ from: number; to: number } | null>(null);
  const [isFocused, setIsFocused] = useState<boolean>(false);
  const [reorderOpen, setReorderOpen] = useState<boolean>(false);
  const [actionTarget, setActionTarget] = useState<ClauseActionTarget | null>(null);

  const activeLangRef = useRef<EditorActiveLang>(activeLang);
  const typingModeRef = useRef<TypingMode>(typingMode);
  const userWordsRef = useRef<Record<string, string>>(userWords);
  const numberingRef = useRef<NumberingStyle>(numbering);
  const lastCommittedRef = useRef<LastCommittedToken | null>(null);
  const keydownHandledTriggerRef = useRef<{ key: string; time: number } | null>(null);
  const textInputHandledRef = useRef<{ text: string; from: number; time: number } | null>(null);

  const onContentChangeRef = useRef(onContentChange);
  const debounceTimerRef = useRef<number | null>(null);
  const dirtyRef = useRef<boolean>(false);

  activeLangRef.current = activeLang;
  typingModeRef.current = typingMode;
  userWordsRef.current = userWords;
  numberingRef.current = numbering;
  onContentChangeRef.current = onContentChange;

  const commitRomanRange = useCallback(
    (
      view: EditorView,
      roman: string,
      from: number,
      to: number,
      chosenHindi: string,
      triggerChar: string
    ): void => {
      const normalizedHindi = toNfc(chosenHindi);
      const normalizedTrigger = toNfc(triggerChar);
      const langMark = view.state.schema.marks.langRun?.create({ lang: 'hi' });
      const hindiTextNode = view.state.schema.text(
        normalizedHindi,
        langMark ? [langMark] : undefined
      );
      const nodes = normalizedTrigger.length > 0
        ? [
            hindiTextNode,
            view.state.schema.text(normalizedTrigger, langMark ? [langMark] : undefined),
          ]
        : [hindiTextNode];

      const tr = view.state.tr.replaceWith(from, to, nodes);
      const endPos = from + normalizedHindi.length + normalizedTrigger.length;
      tr.setSelection(TextSelection.create(tr.doc, endPos)).scrollIntoView();
      view.dispatch(tr);

      lastCommittedRef.current = {
        roman,
        hindi: normalizedHindi,
        trigger: normalizedTrigger,
        from,
        to: endPos,
      };
    },
    []
  );

  const commitInputWithTriggers = useCallback(
    (view: EditorView, from: number, to: number, incomingText: string): boolean => {
      let lastTriggerIndex = -1;
      for (let i = incomingText.length - 1; i >= 0; i -= 1) {
        const ch = incomingText[i];
        if (ch !== undefined && COMMIT_TRIGGERS.has(ch)) {
          lastTriggerIndex = i;
          break;
        }
      }
      if (lastTriggerIndex === -1) {
        return false;
      }

      const prefixMatch = from === to ? extractRomanBeforePos(view.state.doc, from) : null;
      const replaceFrom = prefixMatch ? prefixMatch.from : from;
      const combined = prefixMatch ? `${prefixMatch.token}${incomingText}` : incomingText;
      const splitIndex = (prefixMatch ? prefixMatch.token.length : 0) + lastTriggerIndex;
      const completedPart = combined.slice(0, splitIndex + 1);
      const trailingPart = combined.slice(splitIndex + 1);

      if (!/[a-zA-Z]/.test(completedPart)) {
        return false;
      }

      let convertedPrefix = '';
      let lastIndex = 0;
      let lastWordRoman = '';
      let lastWordHindi = '';

      const wordRegex = /[a-zA-Z]+/g;
      let match = wordRegex.exec(completedPart);
      while (match !== null) {
        const wordStart = match.index;
        const romanWord = match[0];
        if (lastWordRoman.length > 0) {
          convertedPrefix += lastWordHindi;
        }
        convertedPrefix += completedPart.slice(lastIndex, wordStart);
        const candidates = getTransliterationCandidates(romanWord, userWordsRef.current, 3);
        lastWordRoman = romanWord;
        lastWordHindi = toNfc(candidates[0] ?? romanWord);
        lastIndex = wordStart + romanWord.length;
        match = wordRegex.exec(completedPart);
      }

      const normalizedPrefix = toNfc(convertedPrefix);
      const normalizedLastTrigger = toNfc(completedPart.slice(lastIndex));
      const convertedCompleted = `${normalizedPrefix}${lastWordHindi}${normalizedLastTrigger}`;
      const normalizedTrailing = toNfc(trailingPart);

      const langMark = view.state.schema.marks.langRun?.create({ lang: 'hi' });
      const marks = langMark ? [langMark] : undefined;
      const nodes =
        normalizedTrailing.length > 0
          ? [
              view.state.schema.text(convertedCompleted, marks),
              view.state.schema.text(normalizedTrailing),
            ]
          : [view.state.schema.text(convertedCompleted, marks)];

      const tr = view.state.tr.replaceWith(replaceFrom, to, nodes);
      const endPos = replaceFrom + convertedCompleted.length + normalizedTrailing.length;
      tr.setSelection(TextSelection.create(tr.doc, endPos)).scrollIntoView();
      view.dispatch(tr);

      if (normalizedTrailing.length === 0 && lastWordRoman.length > 0) {
        const wordFrom = replaceFrom + normalizedPrefix.length;
        lastCommittedRef.current = {
          roman: lastWordRoman,
          hindi: lastWordHindi,
          trigger: normalizedLastTrigger,
          from: wordFrom,
          to: endPos,
        };
      } else {
        lastCommittedRef.current = null;
      }

      return true;
    },
    []
  );

  const syncRomanStateFromView = useCallback((ed: Editor): void => {
    const { selection } = ed.state;
    const committed = lastCommittedRef.current;
    if (committed) {
      const atEnd = selection.empty && selection.from === committed.to;
      const atWordEnd =
        selection.empty && selection.from === committed.from + committed.hindi.length;
      if (!atEnd && !atWordEnd) {
        lastCommittedRef.current = null;
      }
    }

    if (activeLangRef.current !== 'hi' || typingModeRef.current !== 'roman_to_hindi') {
      setRomanBuffer('');
      setRomanRange(null);
      return;
    }

    const match = extractRomanBeforeCursor(ed.view);
    if (!match) {
      setRomanBuffer('');
      setRomanRange(null);
      return;
    }

    setRomanBuffer(match.token);
    setRomanRange({ from: match.from, to: match.to });
  }, []);

  const extensions = useMemo(
    () => [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      TextAlign.configure({
        types: ['heading', 'paragraph'],
      }),
      Table.configure({
        resizable: false,
      }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({
        includeChildren: true,
        showOnlyCurrent: true,
        placeholder: ({ node }) =>
          node.type.name === 'paragraph' ? t('editor.clausePlaceholder') : '',
      }),
      ClauseNode,
      FieldMark,
      SignatureBlockNode,
      LangMark,
    ],
    [t]
  );

  const flushPendingChange = useCallback(
    (ed: Editor | null): void => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (dirtyRef.current && ed) {
        dirtyRef.current = false;
        onContentChangeRef.current(ed.getJSON() as TiptapJSON);
      }
    },
    []
  );

  const editor = useEditor({
    extensions,
    content: initialContent,
    editorProps: {
      attributes: {
        class: 'as-doc-text as-editor-prose',
      },
      handleKeyDown: (view, event) => {
        if (activeLangRef.current !== 'hi' || typingModeRef.current !== 'roman_to_hindi') {
          return false;
        }
        if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
          return false;
        }

        if (event.key === 'Backspace') {
          keydownHandledTriggerRef.current = null;
          textInputHandledRef.current = null;
          if (tryRestoreCommittedRoman(view, lastCommittedRef.current)) {
            event.preventDefault();
            lastCommittedRef.current = null;
            return true;
          }
          return false;
        }

        if (COMMIT_TRIGGERS.has(event.key)) {
          const match = extractRomanBeforeCursor(view);
          if (match) {
            event.preventDefault();
            keydownHandledTriggerRef.current = { key: event.key, time: Date.now() };
            textInputHandledRef.current = null;
            const candidates = getTransliterationCandidates(
              match.token,
              userWordsRef.current,
              3
            );
            const first = candidates[0] ?? match.token;
            commitRomanRange(view, match.token, match.from, match.to, first, event.key);
            return true;
          }
        }

        keydownHandledTriggerRef.current = null;
        return false;
      },
      handleTextInput: (view, from, to, text) => {
        if (activeLangRef.current !== 'hi' || typingModeRef.current !== 'roman_to_hindi') {
          return false;
        }
        if (containsDevanagari(text)) {
          keydownHandledTriggerRef.current = null;
          textInputHandledRef.current = null;
          return false;
        }

        const pendingKeydown = keydownHandledTriggerRef.current;
        if (
          pendingKeydown &&
          text === pendingKeydown.key &&
          Date.now() - pendingKeydown.time < 25 &&
          !extractRomanBeforePos(view.state.doc, from)
        ) {
          keydownHandledTriggerRef.current = null;
          return true;
        }
        keydownHandledTriggerRef.current = null;

        const pendingBeforeInput = textInputHandledRef.current;
        if (
          pendingBeforeInput &&
          pendingBeforeInput.text === text &&
          pendingBeforeInput.from === from &&
          Date.now() - pendingBeforeInput.time < 25
        ) {
          textInputHandledRef.current = null;
          return true;
        }
        textInputHandledRef.current = null;

        return commitInputWithTriggers(view, from, to, text);
      },
      handleDOMEvents: {
        beforeinput: (view, event) => {
          if (!(event instanceof InputEvent)) {
            return false;
          }
          if (activeLangRef.current !== 'hi' || typingModeRef.current !== 'roman_to_hindi') {
            return false;
          }

          if (event.inputType === 'deleteContentBackward') {
            keydownHandledTriggerRef.current = null;
            textInputHandledRef.current = null;
            if (tryRestoreCommittedRoman(view, lastCommittedRef.current)) {
              event.preventDefault();
              lastCommittedRef.current = null;
              return true;
            }
            const { state } = view;
            if (state.selection.empty && state.selection.$from.parent.isTextblock) {
              const { $from } = state.selection;
              if ($from.parentOffset > 0) {
                const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
                if (!textBefore.endsWith('\ufffc')) {
                  const len = prevGraphemeLength(textBefore);
                  const cluster = textBefore.slice(-len);
                  if (len > 1 && containsDevanagari(cluster)) {
                    event.preventDefault();
                    view.dispatch(state.tr.delete($from.pos - len, $from.pos).scrollIntoView());
                    return true;
                  }
                }
              }
            }
            return false;
          }

          if (event.inputType === 'insertText' && typeof event.data === 'string') {
            if (containsDevanagari(event.data)) {
              keydownHandledTriggerRef.current = null;
              textInputHandledRef.current = null;
              return false;
            }

            const pendingKeydown = keydownHandledTriggerRef.current;
            if (
              pendingKeydown &&
              event.data === pendingKeydown.key &&
              Date.now() - pendingKeydown.time < 25 &&
              !extractRomanBeforeCursor(view)
            ) {
              keydownHandledTriggerRef.current = null;
              event.preventDefault();
              return true;
            }
            keydownHandledTriggerRef.current = null;

            const { from, to } = view.state.selection;
            if (commitInputWithTriggers(view, from, to, event.data)) {
              textInputHandledRef.current = { text: event.data, from, time: Date.now() };
              event.preventDefault();
              return true;
            }
            textInputHandledRef.current = null;
          }

          return false;
        },
      },
    },
    onFocus: () => {
      setIsFocused(true);
    },
    onBlur: () => {
      setIsFocused(false);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      syncRomanStateFromView(ed);
    },
    onUpdate: ({ editor: ed }) => {
      syncRomanStateFromView(ed);
      dirtyRef.current = true;
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(() => {
        debounceTimerRef.current = null;
        if (dirtyRef.current) {
          dirtyRef.current = false;
          onContentChangeRef.current(ed.getJSON() as TiptapJSON);
        }
      }, CONTENT_DEBOUNCE_MS);
    },
  });

  // Sync ClauseNode storage callbacks and live numbering without resetting editor state
  useEffect(() => {
    if (!editor) {
      return;
    }
    const carrier = editor.storage as unknown as StorageCarrier;
    if (carrier.clause) {
      carrier.clause.numbering = numbering;
      carrier.clause.onOpenReorder = () => setReorderOpen(true);
      carrier.clause.onOpenMenu = (clauseId: string, pos: number) => {
        setActionTarget({ clauseId, pos });
      };
    }
    if (!editor.isDestroyed) {
      editor.view.dispatch(
        editor.state.tr.setMeta('clauseNumbering', numbering).setMeta('addToHistory', false)
      );
    }
  }, [editor, numbering]);

  // Sync activeLang when docLang changes
  useEffect(() => {
    setActiveLang(docLang === 'en' ? 'en' : 'hi');
  }, [docLang]);

  // Clear Roman buffer if typingMode or activeLang switches away
  useEffect(() => {
    if (activeLang !== 'hi' || typingMode !== 'roman_to_hindi') {
      setRomanBuffer('');
      setRomanRange(null);
      lastCommittedRef.current = null;
    }
  }, [activeLang, typingMode]);

  // Expose imperative handle
  useEffect(() => {
    if (!editor || !onEditorReady) {
      return;
    }
    const api: AgreementEditorHandle = {
      undo: () => {
        editor.chain().focus().undo().run();
      },
      redo: () => {
        editor.chain().focus().redo().run();
      },
      canUndo: () => editor.can().undo(),
      canRedo: () => editor.can().redo(),
      flush: () => flushPendingChange(editor),
      getJSON: () => editor.getJSON() as TiptapJSON,
      insertField: (fieldId: string, display: FieldDisplay = 'value', placeholder = '________') => {
        editor
          .chain()
          .focus()
          .insertContent([
            {
              type: 'text',
              text: toNfc(placeholder),
              marks: [{ type: 'field', attrs: { fieldId, display } }],
            },
            { type: 'text', text: ' ' },
          ])
          .run();
      },
    };
    onEditorReady(api);
  }, [editor, onEditorReady, flushPendingChange]);

  // Flush pending changes on unmount
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      if (dirtyRef.current && editor && !editor.isDestroyed) {
        dirtyRef.current = false;
        onContentChangeRef.current(editor.getJSON() as TiptapJSON);
      }
    };
  }, [editor]);

  const candidates = useMemo(() => {
    if (activeLang !== 'hi' || typingMode !== 'roman_to_hindi' || romanBuffer.length === 0) {
      return [];
    }
    return getTransliterationCandidates(romanBuffer, userWords, 3);
  }, [activeLang, typingMode, romanBuffer, userWords]);

  const handleToggleLang = useCallback((): void => {
    const nextLang: EditorActiveLang = activeLang === 'hi' ? 'en' : 'hi';
    setActiveLang(nextLang);
    setRomanBuffer('');
    setRomanRange(null);
    lastCommittedRef.current = null;

    if (editor && !editor.isDestroyed) {
      editor.chain().focus().setMark('langRun', { lang: nextLang }).run();
    }
  }, [activeLang, editor]);

  const handlePickCandidate = useCallback(
    (candidate: string): void => {
      if (!editor || !romanRange || romanBuffer.length === 0) {
        return;
      }
      const chosen = toNfc(candidate);
      const tokenSnapshot = romanBuffer;
      commitRomanRange(editor.view, tokenSnapshot, romanRange.from, romanRange.to, chosen, ' ');
      setRomanBuffer('');
      setRomanRange(null);

      const key = tokenSnapshot.toLowerCase();
      const currentWords = useAppStore.getState().settings.userWords;
      if (currentWords[key] !== chosen) {
        void useAppStore.getState().updateAppSettings({
          userWords: {
            ...currentWords,
            [key]: chosen,
          },
        });
      }
      editor.view.focus();
    },
    [editor, romanRange, romanBuffer, commitRomanRange]
  );

  const handleAddClause = useCallback((): void => {
    if (!editor) {
      return;
    }
    const { state, view } = editor;
    const clauseType = state.schema.nodes.clause;
    const paragraphType = state.schema.nodes.paragraph;
    if (!clauseType || !paragraphType) {
      return;
    }

    const slots = collectClauseSlots(state.doc);
    let insertPos = state.doc.content.size;

    // If cursor is inside an existing clause, insert right after it
    const { $from } = state.selection;
    let insideClauseEnd: number | null = null;
    for (let depth = $from.depth; depth > 0; depth -= 1) {
      const ancestor = $from.node(depth);
      if (ancestor.type.name === 'clause') {
        insideClauseEnd = $from.after(depth);
        break;
      }
    }

    if (insideClauseEnd !== null) {
      insertPos = insideClauseEnd;
    } else if (slots.length > 0) {
      const lastSlot = slots[slots.length - 1];
      if (lastSlot) {
        insertPos = lastSlot.pos + lastSlot.node.nodeSize;
      }
    } else {
      // Insert before signatureBlock if present
      let sigPos: number | null = null;
      state.doc.descendants((node, pos) => {
        if (node.type.name === 'signatureBlock' && sigPos === null) {
          sigPos = pos;
          return false;
        }
        return true;
      });
      if (sigPos !== null) {
        insertPos = sigPos;
      }
    }

    const newClause = clauseType.create(
      { id: `c_${nanoid(6)}`, number: slots.length + 1, locked: false },
      paragraphType.create()
    );

    const tr = state.tr.insert(insertPos, newClause);
    const cursorPos = Math.min(insertPos + 2, tr.doc.content.size);
    tr.setSelection(TextSelection.near(tr.doc.resolve(cursorPos), 1)).scrollIntoView();
    view.dispatch(tr);
    view.focus();
  }, [editor]);

  const reorderClauses: ReorderClauseItem[] = useMemo(() => {
    if (!editor || !reorderOpen) {
      return [];
    }
    return collectClauseSlots(editor.state.doc).map((slot) => ({
      id: slot.id,
      node: slot.node.toJSON() as TiptapJSON,
    }));
  }, [editor, reorderOpen]);

  const handleApplyReorder = useCallback(
    (orderedIds: string[]): void => {
      if (!editor) {
        return;
      }
      const { state, view } = editor;
      const slots = collectClauseSlots(state.doc);
      if (slots.length !== orderedIds.length) {
        return;
      }
      const byId = new Map<string, ProseMirrorNode>();
      for (const slot of slots) {
        byId.set(slot.id, slot.node);
      }

      const tr = state.tr;
      let changed = false;
      for (let i = slots.length - 1; i >= 0; i -= 1) {
        const slot = slots[i];
        const nextId = orderedIds[i];
        const nextNode = nextId ? byId.get(nextId) : undefined;
        if (slot && nextNode && nextId !== slot.id) {
          tr.replaceWith(
            slot.pos,
            slot.pos + slot.node.nodeSize,
            nextNode.copy(nextNode.content)
          );
          changed = true;
        }
      }

      if (changed) {
        view.dispatch(tr.scrollIntoView());
        useAppStore.getState().addToast({
          message: t('editor.reorderedToast'),
          tone: 'success',
          durationMs: 3000,
        });
      }
    },
    [editor, t]
  );

  const showSuggestionBar = activeLang === 'hi' && typingMode === 'roman_to_hindi';

  return (
    <div className="as-editor-root">
      <Toolbar
        editor={editor}
        activeLang={activeLang}
        onToggleLang={handleToggleLang}
        onAddClause={handleAddClause}
        onUndo={() => editor?.chain().focus().undo().run()}
        onRedo={() => editor?.chain().focus().redo().run()}
      />

      <div className="as-editor-surface">
        <EditorContent
          editor={editor}
          spellCheck={true}
          lang={activeLang === 'en' ? 'en' : 'hi'}
          className="as-editor-content-wrap"
        />
      </div>

      <SuggestionBar
        visible={showSuggestionBar}
        romanBuffer={romanBuffer}
        candidates={candidates}
        onPickCandidate={handlePickCandidate}
        isFocused={isFocused}
      />

      <ReorderSheet
        open={reorderOpen}
        onClose={() => setReorderOpen(false)}
        clauses={reorderClauses}
        numbering={numbering}
        onApplyOrder={handleApplyReorder}
      />

      <ClauseActionSheet
        open={actionTarget !== null}
        onClose={() => setActionTarget(null)}
        editor={editor}
        target={actionTarget}
        numbering={numbering}
      />
    </div>
  );
};

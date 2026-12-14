import React, { useEffect, useState } from 'react';
import { mergeAttributes, Node } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { GripVertical, MoreVertical } from 'lucide-react';
import { nanoid } from 'nanoid';
import { useTranslation } from '../../i18n';
import { formatClauseNumber } from '../../lib/numbering';
import {
  containsDevanagari,
  nextGraphemeLength,
  prevGraphemeLength,
} from '../../lib/transliterate';
import type { NumberingStyle } from '../../model/types';

export interface ClauseNodeStorage {
  numbering: NumberingStyle;
  onOpenReorder?: () => void;
  onOpenMenu?: (clauseId: string, pos: number) => void;
}

interface StorageCarrier {
  clause?: ClauseNodeStorage;
}

const CLAUSE_RENUMBER_PLUGIN_KEY = new PluginKey('clauseRenumber');

function readClauseStorage(editor: ReactNodeViewProps['editor']): ClauseNodeStorage {
  const carrier = editor.storage as unknown as StorageCarrier;
  return carrier.clause ?? { numbering: 'latin' };
}

const ClauseNodeView: React.FC<ReactNodeViewProps> = ({ editor, node, getPos, selected }) => {
  const { t } = useTranslation();
  const [numbering, setNumbering] = useState<NumberingStyle>(
    () => readClauseStorage(editor).numbering
  );

  useEffect(() => {
    const sync = (): void => {
      const next = readClauseStorage(editor).numbering;
      setNumbering((prev) => (prev === next ? prev : next));
    };
    sync();
    editor.on('transaction', sync);
    return () => {
      editor.off('transaction', sync);
    };
  }, [editor]);

  const clauseId = typeof node.attrs.id === 'string' ? node.attrs.id : '';
  const rawNumber = typeof node.attrs.number === 'number' ? node.attrs.number : 1;
  const formattedNumber = formatClauseNumber(rawNumber, numbering);
  const locked = Boolean(node.attrs.locked);

  const handleOpenReorder = (): void => {
    readClauseStorage(editor).onOpenReorder?.();
  };

  const handleOpenMenu = (): void => {
    const pos = typeof getPos === 'function' ? getPos() : undefined;
    if (typeof pos === 'number') {
      readClauseStorage(editor).onOpenMenu?.(clauseId, pos);
    }
  };

  return (
    <NodeViewWrapper
      className={`as-editor-clause${selected ? ' is-selected' : ''}${locked ? ' is-locked' : ''}`}
      data-type="clause"
      data-clause-id={clauseId}
      data-clause-number={formattedNumber}
    >
      <button
        type="button"
        className="as-editor-clause__drag"
        contentEditable={false}
        aria-label={t('editor.dragToReorder')}
        title={t('editor.dragToReorder')}
        onClick={handleOpenReorder}
      >
        <GripVertical size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <span className="as-editor-clause__num tabular-nums" contentEditable={false} aria-hidden="true">
        {`${formattedNumber}.`}
      </span>

      <NodeViewContent className="as-editor-clause__content" />

      <button
        type="button"
        className="as-editor-clause__menu"
        contentEditable={false}
        aria-label={t('editor.clauseMenu')}
        title={t('editor.clauseMenu')}
        onClick={handleOpenMenu}
      >
        <MoreVertical size={18} strokeWidth={2} aria-hidden="true" />
      </button>
    </NodeViewWrapper>
  );
};

export const ClauseNode = Node.create<Record<string, never>, ClauseNodeStorage>({
  name: 'clause',
  group: 'block',
  content: 'paragraph+',
  defining: true,

  addStorage() {
    return {
      numbering: 'latin',
      onOpenReorder: undefined,
      onOpenMenu: undefined,
    };
  },

  addAttributes() {
    return {
      id: {
        default: '',
        parseHTML: (element: HTMLElement) => element.getAttribute('data-clause-id') ?? '',
        renderHTML: (attributes: Record<string, unknown>) => {
          const id = typeof attributes.id === 'string' ? attributes.id : '';
          return id ? { 'data-clause-id': id } : {};
        },
      },
      number: {
        default: 1,
        parseHTML: (element: HTMLElement) => {
          const raw = Number(element.getAttribute('data-clause-number'));
          return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw) : 1;
        },
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-clause-number': String(
            typeof attributes.number === 'number' ? attributes.number : 1
          ),
        }),
      },
      locked: {
        default: false,
        parseHTML: (element: HTMLElement) => element.getAttribute('data-locked') === 'true',
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.locked ? { 'data-locked': 'true' } : {},
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'div[data-type="clause"]' },
      { tag: 'div.as-clause' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'clause',
        class: 'as-clause',
      }),
      0,
    ];
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) {
          return false;
        }
        const { $from } = selection;
        if (!$from.parent.isTextblock || $from.parentOffset === 0) {
          return false;
        }
        const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
        if (textBefore.endsWith('\ufffc')) {
          return false;
        }
        const len = prevGraphemeLength(textBefore);
        if (len <= 1) {
          return false;
        }
        const cluster = textBefore.slice(-len);
        if (!containsDevanagari(cluster)) {
          return false;
        }
        view.dispatch(state.tr.delete($from.pos - len, $from.pos).scrollIntoView());
        return true;
      },
      Delete: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) {
          return false;
        }
        const { $from } = selection;
        if (!$from.parent.isTextblock || $from.parentOffset >= $from.parent.content.size) {
          return false;
        }
        const textAfter = $from.parent.textBetween(
          $from.parentOffset,
          $from.parent.content.size,
          undefined,
          '\ufffc'
        );
        if (textAfter.startsWith('\ufffc')) {
          return false;
        }
        const len = nextGraphemeLength(textAfter);
        if (len <= 1) {
          return false;
        }
        const cluster = textAfter.slice(0, len);
        if (!containsDevanagari(cluster)) {
          return false;
        }
        view.dispatch(state.tr.delete($from.pos, $from.pos + len).scrollIntoView());
        return true;
      },
      ArrowLeft: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) {
          return false;
        }
        const { $from } = selection;
        if (!$from.parent.isTextblock || $from.parentOffset === 0) {
          return false;
        }
        const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
        if (textBefore.endsWith('\ufffc')) {
          return false;
        }
        const len = prevGraphemeLength(textBefore);
        if (len <= 1) {
          return false;
        }
        const cluster = textBefore.slice(-len);
        if (!containsDevanagari(cluster)) {
          return false;
        }
        view.dispatch(
          state.tr.setSelection(TextSelection.create(state.doc, $from.pos - len)).scrollIntoView()
        );
        return true;
      },
      ArrowRight: () => {
        const { state, view } = this.editor;
        const { selection } = state;
        if (!selection.empty) {
          return false;
        }
        const { $from } = selection;
        if (!$from.parent.isTextblock || $from.parentOffset >= $from.parent.content.size) {
          return false;
        }
        const textAfter = $from.parent.textBetween(
          $from.parentOffset,
          $from.parent.content.size,
          undefined,
          '\ufffc'
        );
        if (textAfter.startsWith('\ufffc')) {
          return false;
        }
        const len = nextGraphemeLength(textAfter);
        if (len <= 1) {
          return false;
        }
        const cluster = textAfter.slice(0, len);
        if (!containsDevanagari(cluster)) {
          return false;
        }
        view.dispatch(
          state.tr.setSelection(TextSelection.create(state.doc, $from.pos + len)).scrollIntoView()
        );
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: CLAUSE_RENUMBER_PLUGIN_KEY,
        appendTransaction: (transactions, _oldState, newState) => {
          const docChanged = transactions.some((tr) => tr.docChanged);
          if (!docChanged && transactions.length > 0) {
            // Check if any clause has invalid number on initial load or structural sync
            let needsCheck = false;
            let seqCheck = 0;
            newState.doc.descendants((node) => {
              if (node.type.name === 'clause') {
                seqCheck += 1;
                if (node.attrs.number !== seqCheck || typeof node.attrs.id !== 'string' || !node.attrs.id) {
                  needsCheck = true;
                  return false;
                }
                return false;
              }
              return true;
            });
            if (!needsCheck) {
              return null;
            }
          }

          const tr = newState.tr;
          let modified = false;
          let seq = 0;
          const seenIds = new Set<string>();

          newState.doc.descendants((node, pos) => {
            if (node.type.name === 'clause') {
              seq += 1;
              const rawId = typeof node.attrs.id === 'string' ? node.attrs.id.trim() : '';
              const resolvedId = rawId.length > 0 && !seenIds.has(rawId) ? rawId : `c_${nanoid(6)}`;
              seenIds.add(resolvedId);

              if (node.attrs.number !== seq || node.attrs.id !== resolvedId) {
                tr.setNodeMarkup(pos, undefined, {
                  ...node.attrs,
                  id: resolvedId,
                  number: seq,
                });
                modified = true;
              }
              return false;
            }
            return true;
          });

          if (!modified) {
            return null;
          }
          tr.setMeta('addToHistory', false);
          return tr;
        },
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(ClauseNodeView);
  },
});

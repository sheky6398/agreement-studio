import React from 'react';
import type { Editor } from '@tiptap/react';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Copy,
  Edit3,
  Trash2,
} from 'lucide-react';
import { nanoid } from 'nanoid';
import { useTranslation } from '../i18n';
import { formatClauseNumber } from '../lib/numbering';
import type { NumberingStyle } from '../model/types';
import { useAppStore } from '../store/useAppStore';
import { ListRow, Sheet } from '../ui';

export interface ClauseActionTarget {
  clauseId: string;
  pos: number;
}

export interface ClauseActionSheetProps {
  open: boolean;
  onClose: () => void;
  editor: Editor | null;
  target: ClauseActionTarget | null;
  numbering: NumberingStyle;
}

interface LocatedClause {
  id: string;
  pos: number;
  node: ProseMirrorNode;
  index: number;
}

function locateClauses(doc: ProseMirrorNode): LocatedClause[] {
  const result: LocatedClause[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'clause') {
      const id = typeof node.attrs.id === 'string' ? node.attrs.id : '';
      result.push({
        id,
        pos,
        node,
        index: result.length,
      });
      return false;
    }
    return true;
  });
  return result;
}

function findTargetClause(
  clauses: LocatedClause[],
  target: ClauseActionTarget | null
): LocatedClause | undefined {
  if (!target) {
    return undefined;
  }
  const byId = target.clauseId
    ? clauses.find((clause) => clause.id === target.clauseId)
    : undefined;
  if (byId) {
    return byId;
  }
  return clauses.find((clause) => clause.pos === target.pos);
}

export const ClauseActionSheet: React.FC<ClauseActionSheetProps> = ({
  open,
  onClose,
  editor,
  target,
  numbering,
}) => {
  const { t } = useTranslation();

  const clauses = editor ? locateClauses(editor.state.doc) : [];
  const current = findTargetClause(clauses, target);
  const clauseNumber = current ? current.index + 1 : 1;
  const formattedNum = formatClauseNumber(clauseNumber, numbering);
  const canMoveUp = Boolean(current && current.index > 0);
  const canMoveDown = Boolean(current && current.index < clauses.length - 1);

  const focusPosInsideClause = (pos: number): void => {
    if (!editor) {
      return;
    }
    const { state, view } = editor;
    const clamped = Math.min(pos + 2, state.doc.content.size);
    const resolved = state.doc.resolve(clamped);
    const selection = TextSelection.near(resolved, 1);
    view.dispatch(state.tr.setSelection(selection).scrollIntoView());
    view.focus();
  };

  const handleEdit = (): void => {
    if (!current) {
      onClose();
      return;
    }
    onClose();
    window.setTimeout(() => {
      focusPosInsideClause(current.pos);
    }, 30);
  };

  const handleInsert = (where: 'above' | 'below'): void => {
    if (!editor || !current) {
      onClose();
      return;
    }
    const { state, view } = editor;
    const clauseType = state.schema.nodes.clause;
    const paragraphType = state.schema.nodes.paragraph;
    if (!clauseType || !paragraphType) {
      onClose();
      return;
    }
    const newClause = clauseType.create(
      { id: `c_${nanoid(6)}`, number: clauseNumber, locked: false },
      paragraphType.create()
    );
    const insertPos = where === 'above' ? current.pos : current.pos + current.node.nodeSize;
    const tr = state.tr.insert(insertPos, newClause);
    const selection = TextSelection.near(tr.doc.resolve(Math.min(insertPos + 2, tr.doc.content.size)), 1);
    tr.setSelection(selection).scrollIntoView();
    view.dispatch(tr);
    onClose();
    window.setTimeout(() => {
      view.focus();
    }, 30);
  };

  const handleMove = (direction: 'up' | 'down'): void => {
    if (!editor || !current) {
      onClose();
      return;
    }
    const neighborIndex = direction === 'up' ? current.index - 1 : current.index + 1;
    const neighbor = clauses[neighborIndex];
    if (!neighbor) {
      onClose();
      return;
    }

    const { state, view } = editor;
    const first = current.pos < neighbor.pos ? current : neighbor;
    const second = current.pos < neighbor.pos ? neighbor : current;

    const tr = state.tr;
    tr.replaceWith(
      second.pos,
      second.pos + second.node.nodeSize,
      first.node.copy(first.node.content)
    );
    tr.replaceWith(
      first.pos,
      first.pos + first.node.nodeSize,
      second.node.copy(second.node.content)
    );
    view.dispatch(tr.scrollIntoView());
    onClose();
  };

  const handleDuplicate = (): void => {
    if (!editor || !current) {
      onClose();
      return;
    }
    const { state, view } = editor;
    const clauseType = state.schema.nodes.clause;
    if (!clauseType) {
      onClose();
      return;
    }
    const copyNode = clauseType.create(
      {
        ...current.node.attrs,
        id: `c_${nanoid(6)}`,
      },
      current.node.content
    );
    const insertPos = current.pos + current.node.nodeSize;
    const tr = state.tr.insert(insertPos, copyNode);
    const selection = TextSelection.near(tr.doc.resolve(Math.min(insertPos + 2, tr.doc.content.size)), 1);
    tr.setSelection(selection).scrollIntoView();
    view.dispatch(tr);
    onClose();
    window.setTimeout(() => {
      view.focus();
    }, 30);
  };

  const handleDelete = (): void => {
    if (!editor || !current) {
      onClose();
      return;
    }
    const { state, view } = editor;
    const tr = state.tr.delete(current.pos, current.pos + current.node.nodeSize);
    view.dispatch(tr);
    onClose();

    useAppStore.getState().addToast({
      message: t('editor.clauseDeletedToast'),
      tone: 'info',
      durationMs: 5000,
      actionLabel: t('common.undo'),
      onAction: () => {
        editor.chain().focus().undo().run();
      },
    });
  };

  return (
    <Sheet
      open={open && Boolean(current)}
      onClose={onClose}
      title={t('editor.clauseMenuTitle', { num: formattedNum })}
    >
      <div className="as-clause-actions-list">
        <ListRow
          title={t('editor.editClause')}
          leading={<Edit3 size={20} strokeWidth={2} aria-hidden="true" />}
          onClick={handleEdit}
          divider
        />
        <ListRow
          title={t('editor.insertAbove')}
          leading={<ArrowUpToLine size={20} strokeWidth={2} aria-hidden="true" />}
          onClick={() => handleInsert('above')}
          divider
        />
        <ListRow
          title={t('editor.insertBelow')}
          leading={<ArrowDownToLine size={20} strokeWidth={2} aria-hidden="true" />}
          onClick={() => handleInsert('below')}
          divider
        />
        <ListRow
          title={t('editor.moveUp')}
          leading={<ArrowUp size={20} strokeWidth={2} aria-hidden="true" />}
          onClick={() => handleMove('up')}
          disabled={!canMoveUp}
          divider
        />
        <ListRow
          title={t('editor.moveDown')}
          leading={<ArrowDown size={20} strokeWidth={2} aria-hidden="true" />}
          onClick={() => handleMove('down')}
          disabled={!canMoveDown}
          divider
        />
        <ListRow
          title={t('editor.duplicateClause')}
          leading={<Copy size={20} strokeWidth={2} aria-hidden="true" />}
          onClick={handleDuplicate}
          divider
        />
        <ListRow
          title={
            <span className="as-clause-action-danger">{t('editor.deleteClause')}</span>
          }
          leading={
            <span className="as-clause-action-danger">
              <Trash2 size={20} strokeWidth={2} aria-hidden="true" />
            </span>
          }
          onClick={handleDelete}
        />
      </div>
    </Sheet>
  );
};

import React, { useEffect, useState } from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { useTranslation } from '../i18n';
import { extractClausePreview, formatClauseNumber } from '../lib/numbering';
import type { NumberingStyle, TiptapJSON } from '../model/types';
import { Button, Sheet } from '../ui';

export interface ReorderClauseItem {
  id: string;
  node: TiptapJSON;
}

export interface ReorderSheetProps {
  open: boolean;
  onClose: () => void;
  clauses: ReorderClauseItem[];
  numbering: NumberingStyle;
  onApplyOrder: (orderedIds: string[]) => void;
}

interface SortableClauseRowProps {
  id: string;
  index: number;
  total: number;
  numbering: NumberingStyle;
  preview: string;
  onMoveUp: () => void;
  onMoveDown: () => void;
}

const SortableClauseRow: React.FC<SortableClauseRowProps> = ({
  id,
  index,
  total,
  numbering,
  preview,
  onMoveUp,
  onMoveDown,
}) => {
  const { t } = useTranslation();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const formattedNum = formatClauseNumber(index + 1, numbering);

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`as-reorder-row${isDragging ? ' is-dragging' : ''}`}
    >
      <button
        type="button"
        className="as-reorder-row__handle"
        aria-label={t('editor.dragToReorder')}
        {...attributes}
        {...listeners}
      >
        <GripVertical size={20} strokeWidth={2} aria-hidden="true" />
      </button>

      <span className="as-reorder-row__num tabular-nums">{`${formattedNum}.`}</span>

      <span className="as-reorder-row__preview" lang="hi">
        {preview || t('editor.clausePlaceholder')}
      </span>

      <div className="as-reorder-row__arrows">
        <button
          type="button"
          className="as-reorder-row__arrow"
          aria-label={t('editor.moveUp')}
          title={t('editor.moveUp')}
          disabled={index === 0}
          onClick={onMoveUp}
        >
          <ArrowUp size={18} strokeWidth={2} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="as-reorder-row__arrow"
          aria-label={t('editor.moveDown')}
          title={t('editor.moveDown')}
          disabled={index === total - 1}
          onClick={onMoveDown}
        >
          <ArrowDown size={18} strokeWidth={2} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};

export const ReorderSheet: React.FC<ReorderSheetProps> = ({
  open,
  onClose,
  clauses,
  numbering,
  onApplyOrder,
}) => {
  const { t } = useTranslation();
  const [items, setItems] = useState<ReorderClauseItem[]>(clauses);

  useEffect(() => {
    if (open) {
      setItems(clauses);
    }
  }, [open, clauses]);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 5 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  const handleDragEnd = (event: DragEndEvent): void => {
    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }
    setItems((prev) => {
      const oldIndex = prev.findIndex((item) => item.id === String(active.id));
      const newIndex = prev.findIndex((item) => item.id === String(over.id));
      if (oldIndex < 0 || newIndex < 0) {
        return prev;
      }
      return arrayMove(prev, oldIndex, newIndex);
    });
  };

  const moveItem = (fromIndex: number, toIndex: number): void => {
    if (toIndex < 0 || toIndex >= items.length) {
      return;
    }
    setItems((prev) => arrayMove(prev, fromIndex, toIndex));
  };

  const handleDone = (): void => {
    onApplyOrder(items.map((item) => item.id));
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('editor.reorderTitle')}
      footer={
        <div className="as-reorder-footer">
          <Button variant="outline" size="md" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button variant="primary" size="md" onClick={handleDone}>
            {t('common.done')}
          </Button>
        </div>
      }
    >
      <p className="as-reorder-hint">{t('editor.reorderHint')}</p>
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={handleDragEnd}
      >
        <SortableContext
          items={items.map((item) => item.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="as-reorder-list">
            {items.map((item, idx) => (
              <SortableClauseRow
                key={item.id}
                id={item.id}
                index={idx}
                total={items.length}
                numbering={numbering}
                preview={extractClausePreview(item.node, 64)}
                onMoveUp={() => moveItem(idx, idx - 1)}
                onMoveDown={() => moveItem(idx, idx + 1)}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </Sheet>
  );
};

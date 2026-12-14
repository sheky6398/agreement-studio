import React from 'react';
import type { Editor } from '@tiptap/react';
import { useEditorState } from '@tiptap/react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Heading2,
  Italic,
  List,
  Plus,
  Redo2,
  Underline,
  Undo2,
} from 'lucide-react';
import { useTranslation } from '../i18n';

export type EditorActiveLang = 'hi' | 'en';
type TextAlignValue = 'left' | 'center' | 'right' | 'justify';

const ALIGN_ORDER: readonly TextAlignValue[] = ['left', 'center', 'right', 'justify'];

export interface ToolbarProps {
  editor: Editor | null;
  activeLang: EditorActiveLang;
  onToggleLang: () => void;
  onAddClause: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

function getCurrentAlign(editor: Editor | null): TextAlignValue {
  if (!editor) {
    return 'left';
  }
  for (const align of ALIGN_ORDER) {
    if (editor.isActive({ textAlign: align })) {
      return align;
    }
  }
  return 'left';
}

function renderAlignIcon(align: TextAlignValue): React.ReactNode {
  switch (align) {
    case 'center':
      return <AlignCenter size={18} strokeWidth={2} aria-hidden="true" />;
    case 'right':
      return <AlignRight size={18} strokeWidth={2} aria-hidden="true" />;
    case 'justify':
      return <AlignJustify size={18} strokeWidth={2} aria-hidden="true" />;
    default:
      return <AlignLeft size={18} strokeWidth={2} aria-hidden="true" />;
  }
}

export const Toolbar: React.FC<ToolbarProps> = ({
  editor,
  activeLang,
  onToggleLang,
  onAddClause,
  onUndo,
  onRedo,
}) => {
  const { t } = useTranslation();

  const state = useEditorState({
    editor,
    selector: (ctx) => {
      const ed = ctx.editor;
      if (!ed) {
        return {
          bold: false,
          italic: false,
          underline: false,
          heading: false,
          bulletList: false,
          align: 'left' as TextAlignValue,
          canUndo: false,
          canRedo: false,
        };
      }
      return {
        bold: ed.isActive('bold'),
        italic: ed.isActive('italic'),
        underline: ed.isActive('underline'),
        heading: ed.isActive('heading', { level: 2 }),
        bulletList: ed.isActive('bulletList'),
        align: getCurrentAlign(ed),
        canUndo: ed.can().undo(),
        canRedo: ed.can().redo(),
      };
    },
  });

  const keepFocus = (event: React.MouseEvent<HTMLButtonElement>): void => {
    event.preventDefault();
  };

  const handleCycleAlign = (): void => {
    if (!editor) {
      return;
    }
    const current = state?.align ?? 'left';
    const nextIndex = (ALIGN_ORDER.indexOf(current) + 1) % ALIGN_ORDER.length;
    const nextAlign = ALIGN_ORDER[nextIndex] ?? 'left';
    editor.chain().focus().setTextAlign(nextAlign).run();
  };

  const currentAlign = state?.align ?? 'left';

  return (
    <div
      className="as-editor-toolbar"
      role="toolbar"
      aria-label={t('docView.tabEdit')}
    >
      <button
        type="button"
        className={`as-toolbar-lang-pill${activeLang === 'hi' ? ' is-hi' : ' is-en'}`}
        onMouseDown={keepFocus}
        onClick={onToggleLang}
        aria-pressed={activeLang === 'hi'}
        aria-label={`${t('editor.langHi')} / ${t('editor.langEn')}`}
      >
        <span className={activeLang === 'hi' ? 'is-active' : undefined}>{t('editor.langHi')}</span>
        <span className="as-toolbar-lang-sep" aria-hidden="true">/</span>
        <span className={activeLang === 'en' ? 'is-active' : undefined}>{t('editor.langEn')}</span>
      </button>

      <div className="as-toolbar-divider" aria-hidden="true" />

      <button
        type="button"
        className={`as-toolbar-btn${state?.bold ? ' is-active' : ''}`}
        onMouseDown={keepFocus}
        onClick={() => editor?.chain().focus().toggleBold().run()}
        aria-label={t('editor.bold')}
        title={t('editor.bold')}
        aria-pressed={Boolean(state?.bold)}
        disabled={!editor}
      >
        <Bold size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <button
        type="button"
        className={`as-toolbar-btn${state?.italic ? ' is-active' : ''}`}
        onMouseDown={keepFocus}
        onClick={() => editor?.chain().focus().toggleItalic().run()}
        aria-label={t('editor.italic')}
        title={t('editor.italic')}
        aria-pressed={Boolean(state?.italic)}
        disabled={!editor}
      >
        <Italic size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <button
        type="button"
        className={`as-toolbar-btn${state?.underline ? ' is-active' : ''}`}
        onMouseDown={keepFocus}
        onClick={() => editor?.chain().focus().toggleUnderline().run()}
        aria-label={t('editor.underline')}
        title={t('editor.underline')}
        aria-pressed={Boolean(state?.underline)}
        disabled={!editor}
      >
        <Underline size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <button
        type="button"
        className={`as-toolbar-btn${state?.heading ? ' is-active' : ''}`}
        onMouseDown={keepFocus}
        onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()}
        aria-label={t('editor.heading')}
        title={t('editor.heading')}
        aria-pressed={Boolean(state?.heading)}
        disabled={!editor}
      >
        <Heading2 size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <button
        type="button"
        className={`as-toolbar-btn${state?.bulletList ? ' is-active' : ''}`}
        onMouseDown={keepFocus}
        onClick={() => editor?.chain().focus().toggleBulletList().run()}
        aria-label={t('editor.list')}
        title={t('editor.list')}
        aria-pressed={Boolean(state?.bulletList)}
        disabled={!editor}
      >
        <List size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <button
        type="button"
        className="as-toolbar-btn"
        onMouseDown={keepFocus}
        onClick={handleCycleAlign}
        aria-label={t('editor.align')}
        title={t('editor.align')}
        disabled={!editor}
      >
        {renderAlignIcon(currentAlign)}
      </button>

      <div className="as-toolbar-divider" aria-hidden="true" />

      <button
        type="button"
        className="as-toolbar-btn"
        onMouseDown={keepFocus}
        onClick={onUndo}
        aria-label={t('editor.undo')}
        title={t('editor.undo')}
        disabled={!editor || !state?.canUndo}
      >
        <Undo2 size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <button
        type="button"
        className="as-toolbar-btn"
        onMouseDown={keepFocus}
        onClick={onRedo}
        aria-label={t('editor.redo')}
        title={t('editor.redo')}
        disabled={!editor || !state?.canRedo}
      >
        <Redo2 size={18} strokeWidth={2} aria-hidden="true" />
      </button>

      <button
        type="button"
        className="as-toolbar-add-clause"
        onMouseDown={keepFocus}
        onClick={onAddClause}
        disabled={!editor}
      >
        <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
        <span>{t('editor.addClause').replace(/^\+\s*/, '')}</span>
      </button>
    </div>
  );
};

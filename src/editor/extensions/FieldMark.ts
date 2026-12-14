import { Mark, mergeAttributes } from '@tiptap/core';
import type { FieldDisplay } from '../../model/types';

export interface FieldMarkOptions {
  HTMLAttributes: Record<string, string>;
}

function normalizeDisplay(raw: string | null | undefined): FieldDisplay {
  if (raw === 'words' || raw === 'date_long') {
    return raw;
  }
  return 'value';
}

export const FieldMark = Mark.create<FieldMarkOptions>({
  name: 'field',
  inclusive: false,

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    return {
      fieldId: {
        default: '',
        parseHTML: (element: HTMLElement) => element.getAttribute('data-field-id') ?? '',
        renderHTML: (attributes: Record<string, unknown>) => {
          const fieldId = typeof attributes.fieldId === 'string' ? attributes.fieldId : '';
          return fieldId ? { 'data-field-id': fieldId } : {};
        },
      },
      display: {
        default: 'value' as FieldDisplay,
        parseHTML: (element: HTMLElement) =>
          normalizeDisplay(
            element.getAttribute('data-display') ?? element.getAttribute('data-field-display')
          ),
        renderHTML: (attributes: Record<string, unknown>) => {
          const raw = typeof attributes.display === 'string' ? attributes.display : 'value';
          return { 'data-display': normalizeDisplay(raw) };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-field-id]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: 'as-field-underlined',
      }),
      0,
    ];
  },
});

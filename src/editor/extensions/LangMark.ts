import { Mark, mergeAttributes } from '@tiptap/core';

export type InlineLang = 'hi' | 'en';

export interface LangMarkOptions {
  HTMLAttributes: Record<string, string>;
}

function normalizeLang(raw: unknown): InlineLang {
  return raw === 'en' ? 'en' : 'hi';
}

export const LangMark = Mark.create<LangMarkOptions>({
  name: 'langRun',
  inclusive: true,

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    return {
      lang: {
        default: 'hi' as InlineLang,
        parseHTML: (element: HTMLElement) => normalizeLang(element.getAttribute('lang')),
        renderHTML: (attributes: Record<string, unknown>) => ({
          lang: normalizeLang(attributes.lang),
        }),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[lang]',
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes), 0];
  },
});

import { toNfc } from '../lib/normalize';
import type { TiptapAttrs, TiptapJSON, TiptapMark } from './types';

const VALID_ALIGNS = new Set(['left', 'center', 'right', 'justify']);

function readTextAlign(el: HTMLElement): string | undefined {
  const align = el.style?.textAlign?.trim().toLowerCase();
  if (align && VALID_ALIGNS.has(align)) {
    return align;
  }
  const attrAlign = el.getAttribute('align')?.trim().toLowerCase();
  if (attrAlign && VALID_ALIGNS.has(attrAlign)) {
    return attrAlign;
  }
  return undefined;
}

function parseInlineNodes(node: Node, inheritedMarks: TiptapMark[]): TiptapJSON[] {
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = toNfc(node.textContent ?? '');
    if (raw.length === 0) {
      return [];
    }
    const textNode: TiptapJSON = { type: 'text', text: raw };
    if (inheritedMarks.length > 0) {
      textNode.marks = inheritedMarks.map((mark) => ({ ...mark }));
    }
    return [textNode];
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return [];
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') {
    return [{ type: 'hardBreak' }];
  }

  const nextMarks = [...inheritedMarks];
  if (tag === 'strong' || tag === 'b') {
    nextMarks.push({ type: 'bold' });
  } else if (tag === 'em' || tag === 'i') {
    nextMarks.push({ type: 'italic' });
  } else if (tag === 'u') {
    nextMarks.push({ type: 'underline' });
  } else if (tag === 'code') {
    nextMarks.push({ type: 'code' });
  } else if (tag === 'mark') {
    nextMarks.push({ type: 'highlight' });
  } else if (tag === 'span') {
    const fieldId = el.getAttribute('data-field-id');
    if (fieldId) {
      const rawDisplay = el.getAttribute('data-field-display');
      const display =
        rawDisplay === 'words' || rawDisplay === 'date_long' ? rawDisplay : 'value';
      nextMarks.push({
        type: 'field',
        attrs: { fieldId, display },
      });
    }
  }

  const result: TiptapJSON[] = [];
  el.childNodes.forEach((child) => {
    result.push(...parseInlineNodes(child, nextMarks));
  });
  return result;
}

function parseParagraphElement(el: HTMLElement): TiptapJSON {
  const inline = parseInlineNodes(el, []);
  const textAlign = readTextAlign(el);
  const node: TiptapJSON = { type: 'paragraph' };
  if (textAlign) {
    node.attrs = { textAlign };
  }
  if (inline.length > 0) {
    node.content = inline;
  }
  return node;
}

function parseTableElement(tableEl: HTMLElement): TiptapJSON {
  const rowElements = Array.from(tableEl.querySelectorAll('tr'));
  const rows: TiptapJSON[] = rowElements.map((tr) => {
    const cells = Array.from(tr.children)
      .filter((child): child is HTMLElement => {
        const t = child.tagName.toLowerCase();
        return t === 'td' || t === 'th';
      })
      .map((cell) => {
        const isHeader = cell.tagName.toLowerCase() === 'th';
        const attrs: TiptapAttrs = {};
        const colspan = Number(cell.getAttribute('colspan') ?? '1');
        const rowspan = Number(cell.getAttribute('rowspan') ?? '1');
        if (Number.isFinite(colspan) && colspan > 1) {
          attrs.colspan = colspan;
        }
        if (Number.isFinite(rowspan) && rowspan > 1) {
          attrs.rowspan = rowspan;
        }
        const cellContent = parseContainerBlocks(cell);
        const cellNode: TiptapJSON = {
          type: isHeader ? 'tableHeader' : 'tableCell',
          content: cellContent.length > 0 ? cellContent : [{ type: 'paragraph' }],
        };
        if (Object.keys(attrs).length > 0) {
          cellNode.attrs = attrs;
        }
        return cellNode;
      });
    return {
      type: 'tableRow',
      content: cells,
    };
  });

  return {
    type: 'table',
    content: rows,
  };
}

function parseListElement(listEl: HTMLElement, ordered: boolean): TiptapJSON {
  const items = Array.from(listEl.children)
    .filter((child): child is HTMLElement => child.tagName.toLowerCase() === 'li')
    .map((li) => {
      const blocks = parseContainerBlocks(li);
      return {
        type: 'listItem',
        content: blocks.length > 0 ? blocks : [{ type: 'paragraph' }],
      };
    });

  return {
    type: ordered ? 'orderedList' : 'bulletList',
    content: items,
  };
}

function parseBlockElement(el: HTMLElement, clauseCountRef: { value: number }): TiptapJSON[] {
  const tag = el.tagName.toLowerCase();

  if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
    const level = Number(tag.slice(1));
    const textAlign = readTextAlign(el);
    const attrs: TiptapAttrs = { level };
    if (textAlign) {
      attrs.textAlign = textAlign;
    }
    const content = parseInlineNodes(el, []);
    return [
      {
        type: 'heading',
        attrs,
        ...(content.length > 0 ? { content } : {}),
      },
    ];
  }

  if (tag === 'p') {
    return [parseParagraphElement(el)];
  }

  if (tag === 'ul') {
    return [parseListElement(el, false)];
  }

  if (tag === 'ol') {
    return [parseListElement(el, true)];
  }

  if (tag === 'blockquote') {
    const content = parseContainerBlocks(el);
    return [
      {
        type: 'blockquote',
        content: content.length > 0 ? content : [{ type: 'paragraph' }],
      },
    ];
  }

  if (tag === 'hr') {
    return [{ type: 'horizontalRule' }];
  }

  if (tag === 'table') {
    return [parseTableElement(el)];
  }

  if (el.classList.contains('as-signature-block') || el.getAttribute('data-type') === 'signatureBlock') {
    const labels = Array.from(el.querySelectorAll('.as-sig-label'))
      .map((node) => toNfc((node.textContent ?? '').trim()))
      .filter((label) => label.length > 0);
    return [
      {
        type: 'signatureBlock',
        attrs: {
          parties: labels.length > 0 ? labels : ['Party 1 Signature', 'Party 2 Signature'],
        },
      },
    ];
  }

  if (el.classList.contains('as-clause') || el.hasAttribute('data-clause-id')) {
    clauseCountRef.value += 1;
    const id = el.getAttribute('data-clause-id') || `clause-${clauseCountRef.value}`;
    const bodyEl = el.querySelector('.as-clause-content') as HTMLElement | null;
    const content = bodyEl ? parseContainerBlocks(bodyEl) : parseContainerBlocks(el);
    return [
      {
        type: 'clause',
        attrs: { id, number: clauseCountRef.value },
        content: content.length > 0 ? content : [{ type: 'paragraph' }],
      },
    ];
  }

  if (tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main') {
    return parseContainerBlocks(el, clauseCountRef);
  }

  const fallbackInline = parseInlineNodes(el, []);
  if (fallbackInline.length === 0) {
    return [];
  }
  return [{ type: 'paragraph', content: fallbackInline }];
}

function parseContainerBlocks(
  container: HTMLElement,
  clauseCountRef: { value: number } = { value: 0 }
): TiptapJSON[] {
  const blocks: TiptapJSON[] = [];
  let pendingInline: TiptapJSON[] = [];

  const flushInline = (): void => {
    if (pendingInline.length === 0) {
      return;
    }
    const hasVisibleText = pendingInline.some(
      (node) => node.type === 'hardBreak' || (node.text ?? '').trim().length > 0
    );
    if (hasVisibleText) {
      blocks.push({ type: 'paragraph', content: pendingInline });
    }
    pendingInline = [];
  };

  container.childNodes.forEach((child) => {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = toNfc(child.textContent ?? '');
      if (text.trim().length > 0) {
        pendingInline.push({ type: 'text', text });
      }
      return;
    }

    if (child.nodeType !== Node.ELEMENT_NODE) {
      return;
    }

    const el = child as HTMLElement;
    const tag = el.tagName.toLowerCase();
    const isInlineTag =
      tag === 'span' ||
      tag === 'strong' ||
      tag === 'b' ||
      tag === 'em' ||
      tag === 'i' ||
      tag === 'u' ||
      tag === 'code' ||
      tag === 'mark' ||
      tag === 'a' ||
      tag === 'br';

    if (isInlineTag) {
      pendingInline.push(...parseInlineNodes(el, []));
      return;
    }

    flushInline();
    blocks.push(...parseBlockElement(el, clauseCountRef));
  });

  flushInline();
  return blocks;
}

/**
 * Converts an HTML string into a Tiptap JSON document using DOMParser.
 */
export function htmlToDoc(html: string): TiptapJSON {
  const normalizedHtml = toNfc(html).trim();
  if (normalizedHtml.length === 0) {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }

  if (typeof DOMParser === 'undefined') {
    return plainTextToDoc(normalizedHtml.replace(/<[^>]+>/g, ' '));
  }

  const parser = new DOMParser();
  const parsed = parser.parseFromString(normalizedHtml, 'text/html');
  const blocks = parseContainerBlocks(parsed.body);

  if (blocks.length === 0) {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }

  return {
    type: 'doc',
    content: blocks,
  };
}

/**
 * Converts plain text lines into a Tiptap JSON document of paragraph nodes.
 */
export function plainTextToDoc(text: string): TiptapJSON {
  const normalized = toNfc(text);
  const lines = normalized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }

  return {
    type: 'doc',
    content: lines.map((line) => ({
      type: 'paragraph',
      content: [{ type: 'text', text: line }],
    })),
  };
}

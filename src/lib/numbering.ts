import type { NumberingStyle, TiptapJSON } from '../model/types';
import { normalizeWhitespace } from './normalize';
import { splitGraphemes } from './transliterate';

const DEVANAGARI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'] as const;

const BLOCK_JOIN_TYPES = new Set([
  'paragraph',
  'heading',
  'blockquote',
  'listItem',
  'bulletList',
  'orderedList',
  'tableRow',
  'tableCell',
  'tableHeader',
  'clause',
]);

/**
 * Converts ASCII digits (0-9) in a number or string into Devanagari digits (०-९).
 */
export function toDevanagariDigits(value: number | string): string {
  return String(value).replace(/[0-9]/g, (digit) => {
    const idx = digit.charCodeAt(0) - 48;
    return DEVANAGARI_DIGITS[idx] ?? digit;
  });
}

/**
 * Converts Devanagari digits (०-९) in a string into ASCII Latin digits (0-9).
 */
export function toLatinDigits(value: string): string {
  return value.replace(/[\u0966-\u096F]/g, (digit) => {
    const code = digit.charCodeAt(0) - 0x0966;
    return String(code);
  });
}

/**
 * Formats a sequential clause or page number in Latin ('1') or Devanagari ('१') digits.
 */
export function formatClauseNumber(num: number, style: NumberingStyle): string {
  const normalized = Number.isFinite(num) ? Math.trunc(num) : 0;
  if (style === 'devanagari') {
    return toDevanagariDigits(normalized);
  }
  return String(normalized);
}

/**
 * Immutably walks a Tiptap JSON document and assigns sequential `1..N` numbers
 * to every `clause` node in document order.
 */
export function recomputeClauseNumbers(doc: TiptapJSON): TiptapJSON {
  let nextNumber = 1;

  const walk = (node: TiptapJSON): TiptapJSON => {
    const isClause = node.type === 'clause';
    const assignedNumber = isClause ? nextNumber++ : undefined;

    const nextContent = Array.isArray(node.content)
      ? node.content.map((child) => walk(child))
      : undefined;

    const nextAttrs = isClause
      ? {
          ...(node.attrs ?? {}),
          number: assignedNumber,
        }
      : node.attrs
        ? { ...node.attrs }
        : undefined;

    const cloned: TiptapJSON = {
      ...node,
    };

    if (nextAttrs !== undefined) {
      cloned.attrs = nextAttrs;
    }
    if (nextContent !== undefined) {
      cloned.content = nextContent;
    }

    return cloned;
  };

  return walk(doc);
}

/**
 * Counts all `clause` nodes in a Tiptap JSON document.
 */
export function countClauses(doc: TiptapJSON): number {
  let total = doc.type === 'clause' ? 1 : 0;
  if (Array.isArray(doc.content)) {
    for (const child of doc.content) {
      total += countClauses(child);
    }
  }
  return total;
}

function collectPlainText(node: TiptapJSON): string {
  if (node.type === 'hardBreak') {
    return ' ';
  }
  if (typeof node.text === 'string') {
    return node.text;
  }
  if (!Array.isArray(node.content) || node.content.length === 0) {
    return '';
  }

  let acc = '';
  for (const child of node.content) {
    const piece = collectPlainText(child);
    if (!piece) {
      continue;
    }
    if (BLOCK_JOIN_TYPES.has(child.type)) {
      acc = acc ? `${acc} ${piece}` : piece;
    } else {
      acc += piece;
    }
  }
  return acc;
}

/**
 * Extracts a trimmed, Unicode NFC plain-text preview from a clause node,
 * truncating cleanly at grapheme boundaries to at most `maxChars` characters.
 */
export function extractClausePreview(clauseNode: TiptapJSON, maxChars = 64): string {
  if (maxChars <= 0) {
    return '';
  }

  const normalized = normalizeWhitespace(collectPlainText(clauseNode));
  if (!normalized || normalized.length <= maxChars) {
    return normalized;
  }

  const graphemes = splitGraphemes(normalized);

  if (maxChars === 1) {
    const first = graphemes[0] ?? '';
    return first.length <= 1 ? first : '…';
  }

  const budget = maxChars - 1;
  let acc = '';
  for (const cluster of graphemes) {
    if (acc.length + cluster.length > budget) {
      break;
    }
    acc += cluster;
  }

  const trimmed = acc.trimEnd();
  if (!trimmed) {
    return normalized.slice(0, budget) + '…';
  }
  return `${trimmed}…`;
}

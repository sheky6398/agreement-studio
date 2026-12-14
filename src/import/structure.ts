import { nanoid } from 'nanoid';
import { detectLanguage, normalizeWhitespace, toNfc } from '../lib/normalize';
import type { DocType, Lang, TiptapAttrs, TiptapJSON } from '../model/types';
import type { ImportedBlockInput, ImportedTableRow } from './types';

const CLAUSE_PREFIX_PATTERNS: ReadonlyArray<RegExp> = [
  // e.g. "1. किरायेदार...", "१. किरायेदार..." (avoids decimals like "1.5")
  /^\s*([0-9\u0966-\u096F]+)\.(?!\d)\s*(.+)$/u,
  // e.g. "1) Tenant...", "१) किरायेदार..."
  /^\s*([0-9\u0966-\u096F]+)\)\s*(.+)$/u,
  // e.g. "(1) Tenant...", "(१): किरायेदार..."
  /^\s*\(([0-9\u0966-\u096F]+)\)\s*(?:[.:–—-]\s*)?(.+)$/u,
  // e.g. "क्रमांक 1: ...", "शर्त 1 - ...", "Clause 1. ..."
  /^\s*(?:क्रमांक|शर्त|Clause)\s*(?:क्र\.?\s*)?([0-9\u0966-\u096F]+)\s*(?:[.):–—-]\s*|\s+)(.+)$/iu,
];

const SIGNATURE_LINE_RE = /हस्ताक्षर|signature|साक्षी|witness/iu;
const SIGNATURE_COMPANION_RE = /^(?:\([^)]+\)(?:\s+\([^)]+\))*|[\s_—–-]+)$/u;

const HEADING_KEYWORD_RE =
  /^(?:किरायानामा|रेंट\s*एग्रीमेंट|किराया\s*विवरण|शर्तें|मुख्य\s*शर्तें|नियम\s*(?:एवं|और)\s*शर्तें|विवरण|अनुबंध|इकरारनामा|विक्रय\s*(?:पत्र|अनुबंध)|rent\s*agreement|agreement(?:\s*to\s*sell)?|leave\s*(?:&|and)\s*licen[cs]e(?:\s*agreement)?|terms(?:\s*(?:&|and)\s*conditions)?|details|rent\s*details|particulars|schedule)$/iu;

const PIPE_SEPARATOR_ROW_RE = /^\|?(?:\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/;

export interface ClauseStartMatch {
  isClause: boolean;
  strippedText: string;
}

/**
 * Checks whether a paragraph starts with a recognised clause numbering prefix
 * (`1.`, `1)`, `(1)`, `१.`, `१)`, `(१)`, `क्रमांक 1`, `शर्त 1`, `Clause 1`)
 * and strips the leading number cleanly.
 */
export function isClauseStart(text: string): ClauseStartMatch {
  const nfc = toNfc(text);
  for (const pattern of CLAUSE_PREFIX_PATTERNS) {
    const match = pattern.exec(nfc);
    if (match && match[2]) {
      const stripped = match[2].trim();
      if (stripped.length > 0) {
        return { isClause: true, strippedText: stripped };
      }
    }
  }
  return { isClause: false, strippedText: nfc };
}

/**
 * Returns true if the line looks like a signature or witness line
 * (`हस्ताक्षर`, `Signature`, `साक्षी`, `Witness`).
 */
export function isSignatureLine(text: string): boolean {
  const nfc = toNfc(text);
  return SIGNATURE_LINE_RE.test(nfc);
}

/**
 * Extracts plain text from any Tiptap JSON node or document in Unicode NFC.
 */
export function extractPlainTextFromDoc(node: TiptapJSON): string {
  if (node.type === 'hardBreak') {
    return '\n';
  }
  if (typeof node.text === 'string') {
    return toNfc(node.text);
  }
  if (!Array.isArray(node.content) || node.content.length === 0) {
    if (node.type === 'signatureBlock') {
      const rawParties = node.attrs?.parties;
      if (Array.isArray(rawParties)) {
        return rawParties.map((p) => toNfc(String(p))).join(' ');
      }
    }
    return '';
  }

  const isInlineContainer = node.type === 'paragraph' || node.type === 'heading';
  if (isInlineContainer) {
    return toNfc(node.content.map((child) => extractPlainTextFromDoc(child)).join(''));
  }

  return toNfc(
    node.content
      .map((child) => extractPlainTextFromDoc(child))
      .filter((part) => part.length > 0)
      .join('\n')
  );
}

function normalizeNodeNfc(node: TiptapJSON): TiptapJSON {
  const next: TiptapJSON = { type: node.type };
  if (node.attrs) {
    const nextAttrs: TiptapAttrs = {};
    for (const [k, v] of Object.entries(node.attrs)) {
      if (typeof v === 'string') {
        nextAttrs[k] = toNfc(v);
      } else if (Array.isArray(v) && v.every((item) => typeof item === 'string')) {
        nextAttrs[k] = (v as readonly string[]).map((item) => toNfc(item));
      } else {
        nextAttrs[k] = v;
      }
    }
    next.attrs = nextAttrs;
  }
  if (typeof node.text === 'string') {
    next.text = toNfc(node.text);
  }
  if (Array.isArray(node.marks)) {
    next.marks = node.marks.map((mark) => ({ ...mark }));
  }
  if (Array.isArray(node.content)) {
    next.content = node.content.map((child) => normalizeNodeNfc(child));
  }
  return next;
}

function stripPrefixFromInlineNodes(
  inlineNodes: TiptapJSON[] | undefined,
  fullText: string,
  strippedText: string
): TiptapJSON[] {
  if (!Array.isArray(inlineNodes) || inlineNodes.length === 0) {
    return strippedText ? [{ type: 'text', text: toNfc(strippedText) }] : [];
  }

  const normalizedFull = toNfc(fullText);
  const normalizedStripped = toNfc(strippedText);
  const offset = normalizedFull.endsWith(normalizedStripped)
    ? normalizedFull.length - normalizedStripped.length
    : Math.max(0, normalizedFull.length - normalizedStripped.length);

  if (offset === 0) {
    return inlineNodes.map((n) => normalizeNodeNfc(n));
  }

  let remainingToStrip = offset;
  const result: TiptapJSON[] = [];

  for (const child of inlineNodes) {
    if (remainingToStrip <= 0) {
      result.push(normalizeNodeNfc(child));
      continue;
    }
    if (child.type === 'hardBreak') {
      remainingToStrip = Math.max(0, remainingToStrip - 1);
      continue;
    }
    if (typeof child.text === 'string') {
      const nfcText = toNfc(child.text);
      if (nfcText.length <= remainingToStrip) {
        remainingToStrip -= nfcText.length;
        continue;
      }
      const sliced = nfcText.slice(remainingToStrip);
      remainingToStrip = 0;
      const trimmedLeft = result.length === 0 ? sliced.trimStart() : sliced;
      if (trimmedLeft.length > 0) {
        const nextNode: TiptapJSON = { type: 'text', text: trimmedLeft };
        if (Array.isArray(child.marks)) {
          nextNode.marks = child.marks.map((m) => ({ ...m }));
        }
        result.push(nextNode);
      }
      continue;
    }
    result.push(normalizeNodeNfc(child));
  }

  return result.length > 0
    ? result
    : normalizedStripped
      ? [{ type: 'text', text: normalizedStripped }]
      : [];
}

function extractPartyLabelsFromSignatureLines(lines: string[], fallbackLang: Lang): string[] {
  const parties: string[] = [];
  const seen = new Set<string>();

  for (const rawLine of lines) {
    const line = toNfc(rawLine).trim();
    if (!/हस्ताक्षर|signature/iu.test(line)) {
      continue;
    }
    const parts = line
      .split(/\t+|\s{2,}/)
      .map((part) => normalizeWhitespace(part))
      .filter((part) => part.length > 0);

    for (const part of parts) {
      if (!seen.has(part)) {
        seen.add(part);
        parties.push(part);
      }
    }
  }

  if (parties.length > 0) {
    return parties;
  }

  return fallbackLang === 'en'
    ? ['First Party Signature', 'Second Party Signature']
    : [toNfc('प्रथम पक्ष के हस्ताक्षर'), toNfc('द्वितीय पक्ष के हस्ताक्षर')];
}

/**
 * Walks top-level blocks of a Tiptap JSON document, converts clause-starting
 * paragraphs into `clause` nodes (`attrs: { id, number }`), groups consecutive
 * signature and witness lines into `signatureBlock` nodes, keeps headings and
 * tables intact, and normalizes all text to Unicode NFC.
 */
export function detectClausesAndSignatures(content: TiptapJSON): TiptapJSON {
  const topBlocks =
    content.type === 'doc'
      ? Array.isArray(content.content)
        ? content.content
        : []
      : [content];

  const wholeText = topBlocks.map((b) => extractPlainTextFromDoc(b)).join('\n');
  const fallbackLang = detectLanguage(wholeText);

  const output: TiptapJSON[] = [];
  let clauseSeq = 0;
  let pendingSignatureLines: string[] = [];

  const flushSignatureGroup = (): void => {
    if (pendingSignatureLines.length === 0) {
      return;
    }
    const parties = extractPartyLabelsFromSignatureLines(pendingSignatureLines, fallbackLang);
    output.push({
      type: 'signatureBlock',
      attrs: { parties },
    });
    pendingSignatureLines = [];
  };

  for (const rawBlock of topBlocks) {
    const block = normalizeNodeNfc(rawBlock);

    if (block.type === 'clause') {
      flushSignatureGroup();
      clauseSeq += 1;
      const existingId =
        typeof block.attrs?.id === 'string' && block.attrs.id.trim().length > 0
          ? block.attrs.id.trim()
          : nanoid(8);
      output.push({
        ...block,
        attrs: {
          ...(block.attrs ?? {}),
          id: existingId,
          number: clauseSeq,
        },
        content:
          Array.isArray(block.content) && block.content.length > 0
            ? block.content
            : [{ type: 'paragraph' }],
      });
      continue;
    }

    if (block.type === 'signatureBlock') {
      flushSignatureGroup();
      output.push(block);
      continue;
    }

    if (block.type === 'paragraph') {
      const paraText = extractPlainTextFromDoc(block);
      const trimmed = paraText.trim();

      if (trimmed.length === 0) {
        if (pendingSignatureLines.length > 0) {
          continue;
        }
        output.push(block);
        continue;
      }

      const clauseMatch = isClauseStart(paraText);
      if (clauseMatch.isClause && !isSignatureLine(trimmed)) {
        flushSignatureGroup();
        clauseSeq += 1;
        const strippedContent = stripPrefixFromInlineNodes(
          block.content,
          paraText,
          clauseMatch.strippedText
        );
        const paragraphNode: TiptapJSON = {
          type: 'paragraph',
          ...(block.attrs ? { attrs: { ...block.attrs } } : {}),
          content: strippedContent,
        };
        output.push({
          type: 'clause',
          attrs: {
            id: nanoid(8),
            number: clauseSeq,
          },
          content: [paragraphNode],
        });
        continue;
      }

      if (isSignatureLine(trimmed)) {
        pendingSignatureLines.push(trimmed);
        continue;
      }

      if (pendingSignatureLines.length > 0 && SIGNATURE_COMPANION_RE.test(trimmed)) {
        pendingSignatureLines.push(trimmed);
        continue;
      }

      flushSignatureGroup();
      output.push(block);
      continue;
    }

    // Headings, tables, lists, etc.
    flushSignatureGroup();
    output.push(block);
  }

  flushSignatureGroup();

  return {
    type: 'doc',
    content: output.length > 0 ? output : [{ type: 'paragraph' }],
  };
}

/**
 * Turns structured `ImportedBlockInput[]` (headings, paragraphs, tables) into a
 * `TiptapJSON` document and applies clause & signature detection.
 */
export function buildTiptapFromBlocks(blocks: ImportedBlockInput[]): TiptapJSON {
  const nodes: TiptapJSON[] = [];

  for (const block of blocks) {
    if (block.kind === 'heading') {
      const rawLevel = typeof block.level === 'number' ? Math.trunc(block.level) : 2;
      const level = Math.min(6, Math.max(1, rawLevel));
      const text = toNfc(block.text ?? '').trim();
      const attrs: TiptapAttrs = { level };
      if (block.align) {
        attrs.textAlign = block.align;
      }
      nodes.push({
        type: 'heading',
        attrs,
        ...(text.length > 0 ? { content: [{ type: 'text', text }] } : {}),
      });
      continue;
    }

    if (block.kind === 'table') {
      const rows = block.rows ?? [];
      if (rows.length === 0) {
        continue;
      }
      nodes.push({
        type: 'table',
        content: rows.map((row) => ({
          type: 'tableRow',
          content: row.cells.map((cell) => {
            const cellText = toNfc(cell).trim();
            return {
              type: row.isHeader ? 'tableHeader' : 'tableCell',
              content: [
                cellText.length > 0
                  ? { type: 'paragraph', content: [{ type: 'text', text: cellText }] }
                  : { type: 'paragraph' },
              ],
            };
          }),
        })),
      });
      continue;
    }

    const text = toNfc(block.text ?? '').trim();
    const para: TiptapJSON = { type: 'paragraph' };
    if (block.align) {
      para.attrs = { textAlign: block.align };
    }
    if (text.length > 0) {
      para.content = [{ type: 'text', text }];
    }
    nodes.push(para);
  }

  return detectClausesAndSignatures({
    type: 'doc',
    content: nodes.length > 0 ? nodes : [{ type: 'paragraph' }],
  });
}

function splitPipeTableLine(line: string): string[] | null {
  if (!line.includes('|')) {
    return null;
  }
  const trimmed = line.trim();
  if (PIPE_SEPARATOR_ROW_RE.test(trimmed)) {
    return [];
  }
  const rawParts = trimmed.split('|');
  if (trimmed.startsWith('|')) {
    rawParts.shift();
  }
  if (trimmed.endsWith('|')) {
    rawParts.pop();
  }
  if (rawParts.length < 2) {
    return null;
  }
  return rawParts.map((cell) => toNfc(cell).trim());
}

function splitTabTableLine(line: string): string[] | null {
  if (!line.includes('\t') || isSignatureLine(line)) {
    return null;
  }
  const parts = line
    .split(/\t+/)
    .map((cell) => toNfc(cell).trim())
    .filter((cell) => cell.length > 0);
  return parts.length >= 2 ? parts : null;
}

function isLikelyHeadingLine(line: string, isFirstBlock: boolean): boolean {
  const trimmed = toNfc(line).trim();
  if (trimmed.length === 0 || trimmed.length > 60) {
    return false;
  }
  if (isClauseStart(trimmed).isClause || isSignatureLine(trimmed)) {
    return false;
  }
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    return false;
  }
  if (/[.।:?!,;]$/.test(trimmed)) {
    return false;
  }
  if (HEADING_KEYWORD_RE.test(trimmed)) {
    return true;
  }
  const words = trimmed.split(/\s+/).filter((w) => w.length > 0);
  if (isFirstBlock && words.length <= 6) {
    return true;
  }
  const hasLatinUpper = /[A-Z]/.test(trimmed);
  if (hasLatinUpper && !/[a-z]/.test(trimmed) && words.length <= 6) {
    return true;
  }
  return false;
}

/**
 * Groups plain-text lines (e.g. from OCR or `.txt` files) into structured
 * headings, paragraphs, and pipe/tab-delimited tables.
 */
export function plainLinesToBlocks(lines: string[]): ImportedBlockInput[] {
  const blocks: ImportedBlockInput[] = [];
  let pendingParagraphLines: string[] = [];
  let pendingTableRows: ImportedTableRow[] = [];

  const flushParagraph = (): void => {
    if (pendingParagraphLines.length === 0) {
      return;
    }
    blocks.push({
      kind: 'paragraph',
      text: toNfc(pendingParagraphLines.join(' ').trim()),
    });
    pendingParagraphLines = [];
  };

  const flushTable = (): void => {
    if (pendingTableRows.length === 0) {
      return;
    }
    blocks.push({
      kind: 'table',
      rows: pendingTableRows,
    });
    pendingTableRows = [];
  };

  for (const rawLine of lines) {
    const nfcLine = toNfc(rawLine);
    const trimmed = nfcLine.trim();

    if (trimmed.length === 0) {
      flushParagraph();
      flushTable();
      continue;
    }

    const pipeCells = splitPipeTableLine(trimmed);
    if (pipeCells !== null) {
      flushParagraph();
      if (pipeCells.length > 0) {
        pendingTableRows.push({ cells: pipeCells });
      }
      continue;
    }

    const tabCells = splitTabTableLine(nfcLine);
    if (tabCells !== null) {
      flushParagraph();
      pendingTableRows.push({ cells: tabCells });
      continue;
    }

    flushTable();

    const isFirstBlock = blocks.length === 0 && pendingParagraphLines.length === 0;
    if (isLikelyHeadingLine(trimmed, isFirstBlock)) {
      flushParagraph();
      blocks.push({
        kind: 'heading',
        level: isFirstBlock ? 1 : 2,
        ...(isFirstBlock ? { align: 'center' as const } : {}),
        text: trimmed,
      });
      continue;
    }

    if (isClauseStart(trimmed).isClause || isSignatureLine(trimmed)) {
      flushParagraph();
      pendingParagraphLines.push(trimmed);
      continue;
    }

    if (pendingParagraphLines.length > 0) {
      const prev = pendingParagraphLines[pendingParagraphLines.length - 1];
      const prevEndedSentence = /[.।:?!]$/.test(prev);
      const currStartsParenOrParty =
        /^(?:\(|प्रथम\s+पक्ष|द्वितीय\s+पक्ष|First\s+Party|Second\s+Party)/iu.test(trimmed);
      if (!prevEndedSentence && !currStartsParenOrParty && !isClauseStart(prev).isClause) {
        pendingParagraphLines.push(trimmed);
        continue;
      }
      flushParagraph();
    }

    pendingParagraphLines.push(trimmed);
  }

  flushParagraph();
  flushTable();

  return blocks;
}

function cleanFilenameTitle(filename?: string): string {
  if (!filename) {
    return '';
  }
  const base = filename
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return toNfc(base);
}

/**
 * Infers document title, type (`rent` | `sale` | `leave_licence` | `other`),
 * and language (`hi` | `en` | `mixed`) in Unicode NFC.
 */
export function inferDocMeta(
  text: string,
  filename?: string
): { title: string; type: DocType; lang: Lang } {
  const normalized = toNfc(text);
  const lang = detectLanguage(normalized);

  let type: DocType = 'other';
  if (
    /leave\s*(?:&|and)?\s*licen[cs]e|licen[cs]or|licen[cs]ee|लीव\s*(?:एंड|और)\s*लाइसेंस|अनुज्ञप्ति/iu.test(
      normalized
    )
  ) {
    type = 'leave_licence';
  } else if (
    /agreement\s+to\s+sell|sale\s+deed|sale\s+consideration|vendor|vendee|buyer|seller|विक्रय\s*(?:पत्र|अनुबंध|मूल्य|विलेख)|खरीदार|विक्रेता|क्रेता|बयाना/iu.test(
      normalized
    )
  ) {
    type = 'sale';
  } else if (
    /rent\s+agreement|tenancy|lease\s+deed|monthly\s+rent|landlord|tenant|lessor|lessee|किरायानामा|किराया\s*अनुबंध|रेंट\s*एग्रीमेंट|किरायेदार|मकान\s*मालिक|मासिक\s*किराया/iu.test(
      normalized
    )
  ) {
    type = 'rent';
  }

  const lines = normalized
    .split(/\r?\n/)
    .map((line) => normalizeWhitespace(line))
    .filter((line) => line.length > 0);

  let title = '';
  const firstLine = lines[0] ?? '';
  if (
    firstLine.length >= 2 &&
    firstLine.length <= 80 &&
    !isClauseStart(firstLine).isClause &&
    !/^(?:यह\s+किरायानामा|this\s+agreement|whereas)/iu.test(firstLine)
  ) {
    title = firstLine;
  }

  if (!title) {
    title = cleanFilenameTitle(filename);
  }

  if (!title) {
    if (type === 'rent') {
      title = lang === 'en' ? 'Rent Agreement' : 'किरायानामा';
    } else if (type === 'sale') {
      title = lang === 'en' ? 'Agreement to Sell' : 'विक्रय अनुबंध';
    } else if (type === 'leave_licence') {
      title = lang === 'en' ? 'Leave & Licence Agreement' : 'लीव एंड लाइसेंस अनुबंध';
    } else {
      title = lang === 'en' ? 'Untitled Agreement' : 'नया अनुबंध';
    }
  }

  return {
    title: toNfc(title),
    type,
    lang,
  };
}

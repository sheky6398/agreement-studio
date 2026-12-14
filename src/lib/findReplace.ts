import type { Field, FieldDisplay, Lang, TiptapJSON, TiptapMark } from '../model/types';
import {
  formatAmountWordsWithStyle,
  formatIndianAmount,
  numberToIndianWords,
  parseAmountValue,
} from './amountInWords';
import { applyFieldUpdates } from './detectFields';
import { findTextMatches, normalizeWhitespace, toNfc } from './normalize';
import { toLatinDigits } from './numbering';
import { splitGraphemes } from './transliterate';

export interface FindMatch {
  id: string;
  blockIndex: number;
  locationLabel: string;
  clauseNumber?: number;
  clauseId?: string;
  fieldId?: string;
  fieldLabel?: string;
  matchText: string;
  contextBefore: string;
  contextAfter: string;
  context40: string;
}

export interface FindReplaceOptions {
  matchWholeWord: boolean;
  ignoreNukta: boolean;
  alsoUpdateAmountInWords: boolean;
}

export interface ReplaceMatchesResult {
  content: TiptapJSON;
  fields: Field[];
  replacedCount: number;
  updatedFieldIds: string[];
  requiresFieldConfirm: boolean;
  affectedFieldLabels: string[];
}

interface InlineSegment {
  start: number;
  end: number;
  fieldId?: string;
  display?: FieldDisplay;
}

interface LeafBlockEntry {
  blockIndex: number;
  node: TiptapJSON;
  locationLabel: string;
  clauseNumber?: number;
  clauseId?: string;
  fullText: string;
  segments: InlineSegment[];
}

interface InternalMatch extends FindMatch {
  start: number;
  end: number;
}

const DEFAULT_FIND_OPTIONS: FindReplaceOptions = {
  matchWholeWord: false,
  ignoreNukta: true,
  alsoUpdateAmountInWords: true,
};

const PAREN_AFTER_AMOUNT_RE = /^((?:\s*\/-)?\s*\()([^)]+)(\))/;
const PURE_DIGITS_RE = /^[0-9\u0966-\u096F]+(?:\.[0-9\u0966-\u096F]+)?$/;
const AMOUNT_WORDS_HINT_RE =
  /(?:रुपये|रुपए|रुपया|हज़ार|हजार|लाख|करोड़|सौ|मात्र|केवल|rupees?|hundred|thousand|lakh|crore|only)/iu;

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function getFieldMarkFromMarks(
  marks: TiptapMark[] | undefined
): { fieldId: string; display: FieldDisplay } | undefined {
  if (!Array.isArray(marks)) {
    return undefined;
  }
  const mark = marks.find((m) => m.type === 'field');
  if (!mark) {
    return undefined;
  }
  const fieldId = typeof mark.attrs?.fieldId === 'string' ? mark.attrs.fieldId : '';
  if (!fieldId) {
    return undefined;
  }
  const rawDisplay = mark.attrs?.display;
  const display: FieldDisplay =
    rawDisplay === 'words' || rawDisplay === 'date_long' ? rawDisplay : 'value';
  return { fieldId, display };
}

function extractBlockInlineTextAndSegments(nodes: TiptapJSON[] | undefined): {
  fullText: string;
  segments: InlineSegment[];
} {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return { fullText: '', segments: [] };
  }

  let fullText = '';
  const segments: InlineSegment[] = [];

  const visit = (child: TiptapJSON): void => {
    if (child.type === 'hardBreak') {
      fullText += '\n';
      return;
    }
    if (typeof child.text === 'string') {
      const start = fullText.length;
      fullText += child.text;
      const end = fullText.length;
      const fieldInfo = getFieldMarkFromMarks(child.marks);
      segments.push({
        start,
        end,
        ...(fieldInfo ? { fieldId: fieldInfo.fieldId, display: fieldInfo.display } : {}),
      });
      return;
    }
    if (Array.isArray(child.content)) {
      for (const nested of child.content) {
        visit(nested);
      }
    }
  };

  for (const child of nodes) {
    visit(child);
  }

  return { fullText, segments };
}

function collectLeafBlocks(root: TiptapJSON): LeafBlockEntry[] {
  const entries: LeafBlockEntry[] = [];
  let blockCounter = 0;
  let clauseCounter = 0;

  const walk = (
    node: TiptapJSON,
    ctx: { clauseNumber?: number; clauseId?: string; inTable: boolean }
  ): void => {
    if (node.type === 'signatureBlock') {
      return;
    }

    if (node.type === 'clause') {
      clauseCounter += 1;
      const clauseId =
        typeof node.attrs?.id === 'string' && node.attrs.id.trim().length > 0
          ? node.attrs.id
          : undefined;
      const nextCtx = {
        clauseNumber: clauseCounter,
        clauseId,
        inTable: ctx.inTable,
      };
      if (Array.isArray(node.content)) {
        for (const child of node.content) {
          walk(child, nextCtx);
        }
      }
      return;
    }

    if (node.type === 'table') {
      if (Array.isArray(node.content)) {
        for (const child of node.content) {
          walk(child, { ...ctx, inTable: true });
        }
      }
      return;
    }

    if (node.type === 'paragraph' || node.type === 'heading') {
      const blockIndex = blockCounter;
      blockCounter += 1;
      const { fullText, segments } = extractBlockInlineTextAndSegments(node.content);
      const locationLabel =
        ctx.clauseNumber !== undefined
          ? `Clause ${ctx.clauseNumber}`
          : ctx.inTable
            ? 'Table'
            : node.type === 'heading'
              ? 'Heading'
              : 'Paragraph';

      entries.push({
        blockIndex,
        node,
        locationLabel,
        ...(ctx.clauseNumber !== undefined ? { clauseNumber: ctx.clauseNumber } : {}),
        ...(ctx.clauseId !== undefined ? { clauseId: ctx.clauseId } : {}),
        fullText,
        segments,
      });
      return;
    }

    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child, ctx);
      }
    }
  };

  walk(root, { inTable: false });
  return entries;
}

function sliceTailGraphemes(text: string, maxChars: number): { slice: string; truncated: boolean } {
  const cleaned = toNfc(text).replace(/\s+/g, ' ');
  if (cleaned.length <= maxChars) {
    return { slice: cleaned, truncated: false };
  }
  const graphemes = splitGraphemes(cleaned);
  let acc = '';
  for (let i = graphemes.length - 1; i >= 0; i -= 1) {
    const cluster = graphemes[i];
    if (acc.length + cluster.length > maxChars && acc.length > 0) {
      return { slice: acc, truncated: true };
    }
    acc = cluster + acc;
  }
  return { slice: acc, truncated: acc.length < cleaned.length };
}

function sliceHeadGraphemes(text: string, maxChars: number): { slice: string; truncated: boolean } {
  const cleaned = toNfc(text).replace(/\s+/g, ' ');
  if (cleaned.length <= maxChars) {
    return { slice: cleaned, truncated: false };
  }
  const graphemes = splitGraphemes(cleaned);
  let acc = '';
  for (const cluster of graphemes) {
    if (acc.length + cluster.length > maxChars && acc.length > 0) {
      return { slice: acc, truncated: true };
    }
    acc += cluster;
  }
  return { slice: acc, truncated: acc.length < cleaned.length };
}

function buildContextWindow(
  fullText: string,
  start: number,
  end: number,
  matchedText: string
): { contextBefore: string; contextAfter: string; context40: string } {
  const remaining = Math.max(16, 40 - matchedText.length);
  const beforeBudget = Math.max(8, Math.floor(remaining / 2));
  const afterBudget = Math.max(8, remaining - beforeBudget);

  const beforeTail = sliceTailGraphemes(fullText.slice(0, start), beforeBudget);
  const afterHead = sliceHeadGraphemes(fullText.slice(end), afterBudget);

  const contextBefore = toNfc((beforeTail.truncated ? '…' : '') + beforeTail.slice);
  const contextAfter = toNfc(afterHead.slice + (afterHead.truncated ? '…' : ''));
  const context40 = toNfc(`${contextBefore}${matchedText}${contextAfter}`);

  return { contextBefore, contextAfter, context40 };
}

function findInternalMatches(
  content: TiptapJSON,
  fields: Field[],
  query: string,
  options?: Partial<FindReplaceOptions>
): InternalMatch[] {
  if (!query || query.length === 0) {
    return [];
  }

  const resolvedOptions: FindReplaceOptions = {
    matchWholeWord: options?.matchWholeWord ?? DEFAULT_FIND_OPTIONS.matchWholeWord,
    ignoreNukta: options?.ignoreNukta ?? DEFAULT_FIND_OPTIONS.ignoreNukta,
    alsoUpdateAmountInWords:
      options?.alsoUpdateAmountInWords ?? DEFAULT_FIND_OPTIONS.alsoUpdateAmountInWords,
  };

  const fieldMap = new Map<string, Field>(fields.map((f) => [f.id, f]));
  const blocks = collectLeafBlocks(content);
  const results: InternalMatch[] = [];

  for (const block of blocks) {
    if (block.fullText.length === 0) {
      continue;
    }

    const hits = findTextMatches(block.fullText, query, {
      matchWholeWord: resolvedOptions.matchWholeWord,
      ignoreNukta: resolvedOptions.ignoreNukta,
      ignoreCommasInNumbers: true,
    });

    for (const hit of hits) {
      const overlappingFieldSeg = block.segments.find(
        (seg) =>
          seg.fieldId &&
          seg.display !== 'words' &&
          hit.start < seg.end &&
          hit.end > seg.start
      );

      const fieldId = overlappingFieldSeg?.fieldId;
      const matchedField = fieldId ? fieldMap.get(fieldId) : undefined;
      const fieldLabel = matchedField?.label ?? fieldId;
      const context = buildContextWindow(block.fullText, hit.start, hit.end, hit.matchedText);

      results.push({
        id: `m:${block.blockIndex}:${hit.start}:${hit.end}`,
        blockIndex: block.blockIndex,
        locationLabel: block.locationLabel,
        ...(block.clauseNumber !== undefined ? { clauseNumber: block.clauseNumber } : {}),
        ...(block.clauseId !== undefined ? { clauseId: block.clauseId } : {}),
        ...(fieldId ? { fieldId, fieldLabel } : {}),
        matchText: hit.matchedText,
        contextBefore: context.contextBefore,
        contextAfter: context.contextAfter,
        context40: context.context40,
        start: hit.start,
        end: hit.end,
      });
    }
  }

  return results;
}

/**
 * Searches paragraphs, headings, clauses, and table cells in a Tiptap JSON document
 * using Hindi- and English-aware matching (`findTextMatches`) and builds a ~40-character
 * context window plus field/clause metadata for every match.
 */
export function findMatchesInDoc(
  content: TiptapJSON,
  fields: Field[],
  query: string,
  options?: Partial<FindReplaceOptions>
): FindMatch[] {
  return findInternalMatches(content, fields, query, options).map(
    ({ start: _start, end: _end, ...publicMatch }) => publicMatch
  );
}

function marksEqual(a?: TiptapMark[], b?: TiptapMark[]): boolean {
  const normA = a ?? [];
  const normB = b ?? [];
  if (normA.length !== normB.length) {
    return false;
  }
  return JSON.stringify(normA) === JSON.stringify(normB);
}

function cloneMarks(marks?: TiptapMark[]): TiptapMark[] | undefined {
  if (!Array.isArray(marks) || marks.length === 0) {
    return undefined;
  }
  return marks.map((m) => ({
    ...m,
    ...(m.attrs ? { attrs: { ...m.attrs } } : {}),
  }));
}

function mergeAdjacentTextNodes(nodes: TiptapJSON[]): TiptapJSON[] {
  const merged: TiptapJSON[] = [];
  for (const node of nodes) {
    if (node.type !== 'text' || typeof node.text !== 'string') {
      merged.push(node);
      continue;
    }
    if (node.text.length === 0) {
      continue;
    }
    const prev = merged[merged.length - 1];
    if (
      prev &&
      prev.type === 'text' &&
      typeof prev.text === 'string' &&
      marksEqual(prev.marks, node.marks)
    ) {
      prev.text += node.text;
    } else {
      merged.push({
        type: 'text',
        text: node.text,
        ...(node.marks && node.marks.length > 0 ? { marks: cloneMarks(node.marks) } : {}),
      });
    }
  }
  return merged;
}

function replaceRangeInInlineNodes(
  nodes: TiptapJSON[] | undefined,
  start: number,
  end: number,
  replacement: string
): TiptapJSON[] | undefined {
  if (!Array.isArray(nodes) || nodes.length === 0 || start >= end) {
    return nodes;
  }

  let offset = 0;
  let inserted = false;

  const transformNode = (child: TiptapJSON): TiptapJSON[] => {
    if (child.type === 'hardBreak') {
      offset += 1;
      return [child];
    }
    if (typeof child.text !== 'string') {
      if (Array.isArray(child.content)) {
        return [
          {
            ...child,
            content: child.content.flatMap((nested) => transformNode(nested)),
          },
        ];
      }
      return [child];
    }

    const text = child.text;
    const nodeStart = offset;
    const nodeEnd = offset + text.length;
    offset = nodeEnd;

    if (end <= nodeStart || start >= nodeEnd) {
      return [child];
    }

    const overlapStart = Math.max(0, start - nodeStart);
    const overlapEnd = Math.min(text.length, end - nodeStart);
    const out: TiptapJSON[] = [];

    if (overlapStart > 0) {
      out.push({
        type: 'text',
        text: text.slice(0, overlapStart),
        ...(child.marks ? { marks: cloneMarks(child.marks) } : {}),
      });
    }

    if (!inserted) {
      inserted = true;
      if (replacement.length > 0) {
        out.push({
          type: 'text',
          text: replacement,
          ...(child.marks ? { marks: cloneMarks(child.marks) } : {}),
        });
      }
    }

    if (overlapEnd < text.length) {
      out.push({
        type: 'text',
        text: text.slice(overlapEnd),
        ...(child.marks ? { marks: cloneMarks(child.marks) } : {}),
      });
    }

    return out;
  };

  const transformed = nodes.flatMap((child) => transformNode(child));
  const merged = mergeAdjacentTextNodes(transformed);
  return merged.length > 0 ? merged : [{ type: 'text', text: '' }];
}

function formatPlainReplacement(matchedText: string, rawReplacement: string): string {
  const nfcReplacement = toNfc(rawReplacement);
  const trimmedReplacement = nfcReplacement.trim();
  const latinMatched = toLatinDigits(matchedText);
  const hasCommaNumber = /\d,\d/.test(latinMatched);

  if (hasCommaNumber && PURE_DIGITS_RE.test(trimmedReplacement)) {
    const formatted = formatIndianAmount(trimmedReplacement);
    if (formatted) {
      return formatted;
    }
  }
  return nfcReplacement;
}

function doesWordsPhraseMatchAmount(phrase: string, amount: number): boolean {
  const normalizedPhrase = normalizeWhitespace(phrase);
  if (normalizedPhrase.length === 0 || !AMOUNT_WORDS_HINT_RE.test(normalizedPhrase)) {
    return false;
  }

  const hiBare = numberToIndianWords(amount, 'hi', { includeCurrency: false, onlySuffix: false });
  const enBare = numberToIndianWords(amount, 'en', { includeCurrency: false, onlySuffix: false });

  if (
    hiBare &&
    findTextMatches(normalizedPhrase, hiBare, { ignoreNukta: true, matchWholeWord: true }).length > 0
  ) {
    return true;
  }
  if (
    enBare &&
    findTextMatches(normalizedPhrase, enBare, { ignoreNukta: true, matchWholeWord: true }).length > 0
  ) {
    return true;
  }
  return false;
}

function collectWordsMarkTexts(
  node: TiptapJSON,
  targetFieldIds: Set<string>
): string[] {
  const collected: string[] = [];
  const walk = (current: TiptapJSON): void => {
    if (current.type === 'text' && Array.isArray(current.marks)) {
      const mark = current.marks.find(
        (m) =>
          m.type === 'field' &&
          typeof m.attrs?.fieldId === 'string' &&
          targetFieldIds.has(m.attrs.fieldId) &&
          m.attrs?.display === 'words'
      );
      if (mark) {
        collected.push(toNfc(current.text ?? ''));
      }
    }
    if (Array.isArray(current.content)) {
      for (const child of current.content) {
        walk(child);
      }
    }
  };
  walk(node);
  return collected;
}

function restoreWordsMarkTexts(
  node: TiptapJSON,
  targetFieldIds: Set<string>,
  savedTexts: string[]
): TiptapJSON {
  let cursor = 0;
  const walk = (current: TiptapJSON): TiptapJSON => {
    if (current.type === 'text' && Array.isArray(current.marks)) {
      const mark = current.marks.find(
        (m) =>
          m.type === 'field' &&
          typeof m.attrs?.fieldId === 'string' &&
          targetFieldIds.has(m.attrs.fieldId) &&
          m.attrs?.display === 'words'
      );
      if (mark) {
        const preserved = savedTexts[cursor];
        cursor += 1;
        if (preserved !== undefined) {
          return {
            ...current,
            text: preserved,
          };
        }
      }
    }
    if (Array.isArray(current.content)) {
      return {
        ...current,
        content: current.content.map((child) => walk(child)),
      };
    }
    return current;
  };
  return walk(node);
}

function computeNextFieldValue(
  field: Field,
  sampleMatch: InternalMatch,
  query: string,
  replacement: string,
  options: FindReplaceOptions
): string {
  const nfcReplacement = toNfc(replacement);
  if (field.kind === 'amount') {
    const parsed = parseAmountValue(nfcReplacement);
    if (parsed !== null) {
      return String(Math.trunc(parsed) === parsed ? Math.trunc(parsed) : parsed);
    }
  }

  const hitsInValue = findTextMatches(field.value, query, {
    matchWholeWord: options.matchWholeWord,
    ignoreNukta: options.ignoreNukta,
    ignoreCommasInNumbers: true,
  });

  if (hitsInValue.length === 0) {
    if (
      normalizeWhitespace(sampleMatch.matchText) === normalizeWhitespace(field.value) ||
      field.kind === 'amount'
    ) {
      return nfcReplacement.trim() || nfcReplacement;
    }
    return nfcReplacement;
  }

  const isWholeValueMatch =
    hitsInValue.length === 1 &&
    hitsInValue[0].start === 0 &&
    hitsInValue[0].end === field.value.length;
  if (isWholeValueMatch) {
    return nfcReplacement;
  }

  let nextValue = field.value;
  for (let i = hitsInValue.length - 1; i >= 0; i -= 1) {
    const hit = hitsInValue[i];
    nextValue = nextValue.slice(0, hit.start) + nfcReplacement + nextValue.slice(hit.end);
  }
  return toNfc(nextValue);
}

/**
 * Replaces selected matches in a Tiptap JSON document.
 *
 * - If any selected match overlaps a `Field` (`display !== 'words'`) and `options.allowFieldUpdate`
 *   is falsy, returns `{ requiresFieldConfirm: true, affectedFieldLabels }` without modifying content.
 * - Updates affected `Field`s across every occurrence via `applyFieldUpdates` (updating linked
 *   `words` marks when `alsoUpdateAmountInWords` is true, or preserving existing `words` text when false).
 * - Replaces non-field matches in-place and updates trailing parenthesized amount-in-words phrases
 *   when `alsoUpdateAmountInWords` is true.
 */
export function replaceMatchesInDoc(
  content: TiptapJSON,
  fields: Field[],
  selectedMatchIds: string[],
  query: string,
  replacement: string,
  options: FindReplaceOptions & { allowFieldUpdate?: boolean },
  docLang: Lang
): ReplaceMatchesResult {
  const selectedSet = new Set(selectedMatchIds);
  if (selectedSet.size === 0 || !query) {
    return {
      content,
      fields,
      replacedCount: 0,
      updatedFieldIds: [],
      requiresFieldConfirm: false,
      affectedFieldLabels: [],
    };
  }

  const allMatches = findInternalMatches(content, fields, query, options);
  const selectedMatches = allMatches.filter((m) => selectedSet.has(m.id));
  if (selectedMatches.length === 0) {
    return {
      content,
      fields,
      replacedCount: 0,
      updatedFieldIds: [],
      requiresFieldConfirm: false,
      affectedFieldLabels: [],
    };
  }

  const affectedFieldIds: string[] = [];
  const affectedFieldLabels: string[] = [];
  const seenFieldIds = new Set<string>();
  const sampleMatchByFieldId = new Map<string, InternalMatch>();

  for (const match of selectedMatches) {
    if (match.fieldId && !seenFieldIds.has(match.fieldId)) {
      seenFieldIds.add(match.fieldId);
      affectedFieldIds.push(match.fieldId);
      affectedFieldLabels.push(match.fieldLabel ?? match.fieldId);
      sampleMatchByFieldId.set(match.fieldId, match);
    }
  }

  if (affectedFieldIds.length > 0 && !options.allowFieldUpdate) {
    return {
      content,
      fields,
      replacedCount: 0,
      updatedFieldIds: [],
      requiresFieldConfirm: true,
      affectedFieldLabels,
    };
  }

  let workingContent = deepClone(content);
  let workingFields = deepClone(fields);
  let replacedCount = 0;

  // 1. Replace plain-text (non-field) matches right-to-left within each leaf block
  const plainMatchesByBlock = new Map<number, InternalMatch[]>();
  for (const match of selectedMatches) {
    if (!match.fieldId) {
      const list = plainMatchesByBlock.get(match.blockIndex) ?? [];
      list.push(match);
      plainMatchesByBlock.set(match.blockIndex, list);
    }
  }

  if (plainMatchesByBlock.size > 0) {
    const blocks = collectLeafBlocks(workingContent);
    for (const block of blocks) {
      const blockMatches = plainMatchesByBlock.get(block.blockIndex);
      if (!blockMatches || blockMatches.length === 0) {
        continue;
      }

      const sortedMatches = [...blockMatches].sort((a, b) => b.start - a.start);
      let currentFullText = block.fullText;

      for (const match of sortedMatches) {
        const formattedReplacement = formatPlainReplacement(match.matchText, replacement);

        if (options.alsoUpdateAmountInWords) {
          const oldNum = parseAmountValue(match.matchText);
          const newNum = parseAmountValue(formattedReplacement);
          if (oldNum !== null && newNum !== null && oldNum !== newNum) {
            const afterText = currentFullText.slice(match.end);
            const parenMatch = PAREN_AFTER_AMOUNT_RE.exec(afterText);
            if (parenMatch && parenMatch[2]) {
              const parenStart = match.end + parenMatch[1].length;
              const parenEnd = parenStart + parenMatch[2].length;
              const parenText = parenMatch[2];
              if (doesWordsPhraseMatchAmount(parenText, oldNum)) {
                const updatedWords = formatAmountWordsWithStyle(newNum, parenText, docLang);
                if (updatedWords) {
                  block.node.content = replaceRangeInInlineNodes(
                    block.node.content,
                    parenStart,
                    parenEnd,
                    updatedWords
                  );
                  currentFullText =
                    currentFullText.slice(0, parenStart) +
                    updatedWords +
                    currentFullText.slice(parenEnd);
                }
              }
            }
          }
        }

        block.node.content = replaceRangeInInlineNodes(
          block.node.content,
          match.start,
          match.end,
          formattedReplacement
        );
        currentFullText =
          currentFullText.slice(0, match.start) +
          formattedReplacement +
          currentFullText.slice(match.end);
        replacedCount += 1;
      }
    }
  }

  // 2. Update affected Fields across every occurrence via applyFieldUpdates
  if (affectedFieldIds.length > 0) {
    const affectedSet = new Set(affectedFieldIds);
    const savedWordsTexts = options.alsoUpdateAmountInWords
      ? []
      : collectWordsMarkTexts(workingContent, affectedSet);

    workingFields = workingFields.map((field) => {
      if (!affectedSet.has(field.id)) {
        return field;
      }
      const sample = sampleMatchByFieldId.get(field.id);
      if (!sample) {
        return field;
      }
      return {
        ...field,
        value: computeNextFieldValue(field, sample, query, replacement, options),
      };
    });

    const applied = applyFieldUpdates(workingContent, workingFields, affectedFieldIds, docLang);
    workingContent = options.alsoUpdateAmountInWords
      ? applied.content
      : restoreWordsMarkTexts(applied.content, affectedSet, savedWordsTexts);
    workingFields = applied.fields;
    replacedCount += Math.max(
      applied.updatedPlaces,
      selectedMatches.filter((m) => Boolean(m.fieldId)).length
    );
  }

  return {
    content: workingContent,
    fields: workingFields,
    replacedCount,
    updatedFieldIds: affectedFieldIds,
    requiresFieldConfirm: false,
    affectedFieldLabels,
  };
}

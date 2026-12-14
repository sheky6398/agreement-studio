import { docToBlocks } from '../model/docToHtml';
import type { Field, Lang, NumberingStyle, TiptapJSON, Version } from '../model/types';
import { toNfc } from './normalize';

export type DiffPartType = 'equal' | 'added' | 'removed';

export interface DiffPart {
  type: DiffPartType;
  value: string;
}

export interface WordDiffResult {
  parts: DiffPart[];
  addedWords: number;
  removedWords: number;
  unchangedWords: number;
  isIdentical: boolean;
}

const TOKEN_RE =
  /(\s+|[\p{L}\p{M}\p{N}\u200C\u200D]+(?:[.,'’][\p{L}\p{M}\p{N}\u200C\u200D]+)*|[^\s\p{L}\p{M}\p{N}\u200C\u200D])/gu;
const WORD_TOKEN_RE = /[\p{L}\p{N}]/u;
const MAX_LCS_MATRIX_CELLS = 4_000_000;

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : '';
    });
}

function blockHtmlToPlainLines(html: string): string[] {
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<span\s+class="as-clause-num"[^>]*>([\s\S]*?)<\/span>/gi, '$1 ')
    .replace(/<\/t[dh]>\s*(?=<t[dh]\b)/gi, ' | ')
    .replace(/<\/(?:p|h[1-6]|li|tr|div)>/gi, '\n')
    .replace(/<[^>]+>/g, '');

  const decoded = decodeHtmlEntities(withBreaks);
  const rawLines = decoded.split(/\r?\n/);
  const lines: string[] = [];

  for (const rawLine of rawLines) {
    const cleaned = toNfc(rawLine.replace(/[ \t\u00A0]+/g, ' ').trim());
    if (cleaned.length > 0) {
      lines.push(cleaned);
    }
  }

  return lines;
}

/**
 * Extracts readable, Unicode NFC plain-text lines (headings, numbered clauses,
 * tables, and signatures) from a version's Tiptap JSON and resolved field values.
 */
export function extractVersionPlainText(
  content: TiptapJSON,
  fields: Field[],
  docLang: Lang,
  numbering: NumberingStyle
): string {
  const blocks = docToBlocks(content, {
    fields,
    docLang,
    numbering,
    showFieldUnderlines: false,
  });

  const lines: string[] = [];
  for (const block of blocks) {
    const blockLines = blockHtmlToPlainLines(block.html);
    for (const line of blockLines) {
      lines.push(line);
    }
  }

  return toNfc(lines.join('\n'));
}

function tokenizeForDiff(nfcText: string): string[] {
  if (nfcText.length === 0) {
    return [];
  }
  const tokens = nfcText.match(TOKEN_RE);
  return tokens ?? [nfcText];
}

function isWordToken(token: string): boolean {
  return WORD_TOKEN_RE.test(token);
}

function countWordTokens(tokens: readonly string[]): number {
  let count = 0;
  for (const token of tokens) {
    if (isWordToken(token)) {
      count += 1;
    }
  }
  return count;
}

function pushCoalescedPart(parts: DiffPart[], type: DiffPartType, value: string): void {
  if (value.length === 0) {
    return;
  }
  const last = parts[parts.length - 1];
  if (last && last.type === type) {
    last.value += value;
  } else {
    parts.push({ type, value });
  }
}

function diffMidTokensLcs(oldMid: readonly string[], newMid: readonly string[]): DiffPart[] {
  const m = oldMid.length;
  const n = newMid.length;

  if (m === 0 && n === 0) {
    return [];
  }
  if (m === 0) {
    return [{ type: 'added', value: newMid.join('') }];
  }
  if (n === 0) {
    return [{ type: 'removed', value: oldMid.join('') }];
  }

  if (m * n > MAX_LCS_MATRIX_CELLS) {
    return [
      { type: 'removed', value: oldMid.join('') },
      { type: 'added', value: newMid.join('') },
    ];
  }

  const width = n + 1;
  const dp = new Int32Array((m + 1) * width);

  for (let i = 1; i <= m; i += 1) {
    const rowOffset = i * width;
    const prevRowOffset = (i - 1) * width;
    const oldToken = oldMid[i - 1];
    for (let j = 1; j <= n; j += 1) {
      if (oldToken === newMid[j - 1]) {
        dp[rowOffset + j] = dp[prevRowOffset + j - 1] + 1;
      } else {
        const up = dp[prevRowOffset + j];
        const left = dp[rowOffset + j - 1];
        dp[rowOffset + j] = up >= left ? up : left;
      }
    }
  }

  const reversed: DiffPart[] = [];
  let i = m;
  let j = n;

  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && oldMid[i - 1] === newMid[j - 1]) {
      reversed.push({ type: 'equal', value: oldMid[i - 1] });
      i -= 1;
      j -= 1;
    } else if (j > 0 && (i === 0 || dp[i * width + (j - 1)] >= dp[(i - 1) * width + j])) {
      // Emit added first in reverse order so forward output orders removed before added
      reversed.push({ type: 'added', value: newMid[j - 1] });
      j -= 1;
    } else if (i > 0) {
      reversed.push({ type: 'removed', value: oldMid[i - 1] });
      i -= 1;
    }
  }

  reversed.reverse();
  const coalesced: DiffPart[] = [];
  for (const part of reversed) {
    pushCoalescedPart(coalesced, part.type, part.value);
  }
  return coalesced;
}

/**
 * Computes a Unicode-NFC word-level diff between `oldText` and `newText`,
 * preserving whitespace runs and counting non-whitespace word tokens.
 */
export function computeWordDiff(oldText: string, newText: string): WordDiffResult {
  const oldNfc = toNfc(oldText);
  const newNfc = toNfc(newText);

  if (oldNfc === newNfc) {
    const tokens = tokenizeForDiff(oldNfc);
    return {
      parts: oldNfc.length > 0 ? [{ type: 'equal', value: oldNfc }] : [],
      addedWords: 0,
      removedWords: 0,
      unchangedWords: countWordTokens(tokens),
      isIdentical: true,
    };
  }

  const oldTokens = tokenizeForDiff(oldNfc);
  const newTokens = tokenizeForDiff(newNfc);

  let prefixLen = 0;
  const minLen = Math.min(oldTokens.length, newTokens.length);
  while (prefixLen < minLen && oldTokens[prefixLen] === newTokens[prefixLen]) {
    prefixLen += 1;
  }

  let suffixLen = 0;
  while (
    suffixLen < oldTokens.length - prefixLen &&
    suffixLen < newTokens.length - prefixLen &&
    oldTokens[oldTokens.length - 1 - suffixLen] === newTokens[newTokens.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const prefixTokens = oldTokens.slice(0, prefixLen);
  const oldMid = oldTokens.slice(prefixLen, oldTokens.length - suffixLen);
  const newMid = newTokens.slice(prefixLen, newTokens.length - suffixLen);
  const suffixTokens = suffixLen > 0 ? oldTokens.slice(oldTokens.length - suffixLen) : [];

  const midParts = diffMidTokensLcs(oldMid, newMid);

  const parts: DiffPart[] = [];
  pushCoalescedPart(parts, 'equal', prefixTokens.join(''));
  for (const part of midParts) {
    pushCoalescedPart(parts, part.type, part.value);
  }
  pushCoalescedPart(parts, 'equal', suffixTokens.join(''));

  let addedWords = 0;
  let removedWords = 0;
  let unchangedWords = 0;

  for (const part of parts) {
    const partTokens = tokenizeForDiff(part.value);
    const wordCount = countWordTokens(partTokens);
    if (part.type === 'added') {
      addedWords += wordCount;
    } else if (part.type === 'removed') {
      removedWords += wordCount;
    } else {
      unchangedWords += wordCount;
    }
  }

  return {
    parts,
    addedWords,
    removedWords,
    unchangedWords,
    isIdentical: parts.every((part) => part.type === 'equal'),
  };
}

/**
 * Compares two document versions at word level using resolved field values
 * and the specified document language and clause numbering style.
 */
export function compareVersions(
  baseVersion: Version,
  targetVersion: Version,
  docLang: Lang,
  numbering: NumberingStyle
): WordDiffResult {
  const baseText = extractVersionPlainText(
    baseVersion.content,
    baseVersion.fields,
    docLang,
    numbering
  );
  const targetText = extractVersionPlainText(
    targetVersion.content,
    targetVersion.fields,
    docLang,
    numbering
  );
  return computeWordDiff(baseText, targetText);
}

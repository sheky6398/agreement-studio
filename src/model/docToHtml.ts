import {
  formatAmountWordsWithStyle,
  formatIndianAmount,
  numberToIndianWords,
  parseAmountValue,
} from '../lib/amountInWords';
import { formatAgreementDate } from '../lib/dates';
import { detectLanguage, toNfc } from '../lib/normalize';
import { formatClauseNumber } from '../lib/numbering';
import type {
  Field,
  FieldDisplay,
  Lang,
  NumberingStyle,
  TiptapJSON,
  TiptapMark,
} from './types';

export interface RenderHtmlOptions {
  fields?: Field[];
  numbering?: NumberingStyle;
  showFieldUnderlines?: boolean;
  blankFallback?: string;
  docLang?: Lang;
  highlightedFieldIds?: string[];
}

export interface RenderedBlock {
  id: string;
  kind: 'heading' | 'paragraph' | 'clause' | 'table' | 'signatureBlock';
  html: string;
  keepWithNext?: boolean;
  unbreakable?: boolean;
}

const VALID_ALIGNS = new Set(['left', 'center', 'right', 'justify']);

const WORDS_CUE_RE =
  /(?:रुपये|रुपए|रुपया|हज़ार|हजार|लाख|करोड़|सौ|मात्र|केवल|rupees?|hundred|thousand|lakh|crore|only)/iu;

/**
 * Escapes HTML special characters for safe string interpolation.
 */
export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function extractPlainText(node: TiptapJSON): string {
  let acc = node.text ?? '';
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      acc += ' ' + extractPlainText(child);
    }
  }
  return acc;
}

function resolveHtmlLang(text: string, docLang: Lang): 'hi' | 'en' {
  const detected = detectLanguage(text);
  if (detected === 'hi') {
    return 'hi';
  }
  if (detected === 'en') {
    return text.trim().length > 0 ? 'en' : docLang === 'en' ? 'en' : 'hi';
  }
  return 'hi';
}

function resolveFieldDisplayText(
  field: Field | undefined,
  display: FieldDisplay,
  fallbackNodeText: string,
  fieldMap: Map<string, Field>,
  options: {
    hasFieldsOption: boolean;
    blankFallback: string;
    docLang: Lang;
  }
): { text: string; isEmpty: boolean } {
  if (!field) {
    if (!options.hasFieldsOption && fallbackNodeText.trim().length > 0) {
      return { text: toNfc(fallbackNodeText), isEmpty: false };
    }
    return { text: options.blankFallback, isEmpty: true };
  }

  const trimmedValue = toNfc(field.value).trim();
  if (trimmedValue.length === 0) {
    return { text: options.blankFallback, isEmpty: true };
  }

  if (display === 'words') {
    if (field.wordsFieldId) {
      const linked = fieldMap.get(field.wordsFieldId);
      if (linked && linked.value.trim().length > 0) {
        return { text: toNfc(linked.value.trim()), isEmpty: false };
      }
    }
    const parsedAmount = parseAmountValue(trimmedValue);
    if (parsedAmount !== null) {
      const wordsText = WORDS_CUE_RE.test(fallbackNodeText)
        ? formatAmountWordsWithStyle(parsedAmount, fallbackNodeText, options.docLang)
        : numberToIndianWords(parsedAmount, options.docLang, { includeCurrency: true });
      return { text: wordsText, isEmpty: false };
    }
    return { text: trimmedValue, isEmpty: false };
  }

  if (display === 'date_long') {
    return {
      text: formatAgreementDate(trimmedValue, 'date_long', options.docLang),
      isEmpty: false,
    };
  }

  if (field.kind === 'amount') {
    return { text: formatIndianAmount(trimmedValue) || trimmedValue, isEmpty: false };
  }

  if (field.kind === 'date') {
    return {
      text: formatAgreementDate(trimmedValue, fallbackNodeText, options.docLang),
      isEmpty: false,
    };
  }

  return { text: trimmedValue, isEmpty: false };
}

function getAlignStyle(node: TiptapJSON): string {
  const align = node.attrs?.textAlign;
  if (typeof align === 'string' && VALID_ALIGNS.has(align)) {
    return ` style="text-align: ${align};"`;
  }
  return '';
}

interface InternalContext {
  fieldMap: Map<string, Field>;
  hasFieldsOption: boolean;
  numbering: NumberingStyle;
  showFieldUnderlines: boolean;
  blankFallback: string;
  docLang: Lang;
  highlightedFieldIds: Set<string>;
}

function renderTextNode(node: TiptapJSON, ctx: InternalContext): string {
  const rawText = toNfc(node.text ?? '');
  const marks: TiptapMark[] = Array.isArray(node.marks) ? node.marks : [];
  const fieldMark = marks.find((mark) => mark.type === 'field');

  let contentHtml: string;
  if (fieldMark) {
    const fieldId = typeof fieldMark.attrs?.fieldId === 'string' ? fieldMark.attrs.fieldId : '';
    const rawDisplay = fieldMark.attrs?.display;
    const display: FieldDisplay =
      rawDisplay === 'words' || rawDisplay === 'date_long' ? rawDisplay : 'value';
    const field = ctx.fieldMap.get(fieldId);
    const resolved = resolveFieldDisplayText(field, display, rawText, ctx.fieldMap, {
      hasFieldsOption: ctx.hasFieldsOption,
      blankFallback: ctx.blankFallback,
      docLang: ctx.docLang,
    });
    const spanClasses = ['as-field'];
    if (ctx.showFieldUnderlines) {
      spanClasses.push('as-field-underlined');
    }
    if (resolved.isEmpty) {
      spanClasses.push('as-field-blank');
    }
    if (fieldId && ctx.highlightedFieldIds.has(fieldId)) {
      spanClasses.push('as-highlight-changed');
    }
    const spanLang = resolved.isEmpty ? '' : ` lang="${resolveHtmlLang(resolved.text, ctx.docLang)}"`;
    contentHtml = `<span class="${spanClasses.join(' ')}" data-field-id="${escapeHtml(fieldId)}" data-field-display="${escapeHtml(display)}"${spanLang}>${escapeHtml(resolved.text)}</span>`;
  } else {
    contentHtml = escapeHtml(rawText);
  }

  for (const mark of marks) {
    switch (mark.type) {
      case 'bold':
        contentHtml = `<strong>${contentHtml}</strong>`;
        break;
      case 'italic':
        contentHtml = `<em>${contentHtml}</em>`;
        break;
      case 'underline':
        contentHtml = `<u>${contentHtml}</u>`;
        break;
      case 'code':
        contentHtml = `<code>${contentHtml}</code>`;
        break;
      case 'highlight':
        contentHtml = `<mark>${contentHtml}</mark>`;
        break;
      case 'langRun': {
        const langAttr = mark.attrs?.lang;
        if (langAttr === 'hi' || langAttr === 'en') {
          contentHtml = `<span lang="${langAttr}">${contentHtml}</span>`;
        }
        break;
      }
      default:
        break;
    }
  }

  return contentHtml;
}

function renderInlineNodes(nodes: TiptapJSON[] | undefined, ctx: InternalContext): string {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return '';
  }
  return nodes
    .map((child) => {
      if (child.type === 'text') {
        return renderTextNode(child, ctx);
      }
      if (child.type === 'hardBreak') {
        return '<br />';
      }
      return renderInlineNodes(child.content, ctx);
    })
    .join('');
}

function renderTableNode(node: TiptapJSON, ctx: InternalContext): { html: string; rowCount: number } {
  const rows = Array.isArray(node.content) ? node.content : [];
  const rowsHtml = rows
    .filter((row) => row.type === 'tableRow')
    .map((row) => {
      const cells = Array.isArray(row.content) ? row.content : [];
      const cellsHtml = cells
        .filter((cell) => cell.type === 'tableCell' || cell.type === 'tableHeader')
        .map((cell) => {
          const tag = cell.type === 'tableHeader' ? 'th' : 'td';
          const colspan = typeof cell.attrs?.colspan === 'number' && cell.attrs.colspan > 1 ? ` colspan="${cell.attrs.colspan}"` : '';
          const rowspan = typeof cell.attrs?.rowspan === 'number' && cell.attrs.rowspan > 1 ? ` rowspan="${cell.attrs.rowspan}"` : '';
          const innerBlocks = Array.isArray(cell.content) ? cell.content : [];
          const innerHtml = innerBlocks
            .map((block) => renderInlineNodes(block.content ?? [block], ctx))
            .join('<br />');
          return `<${tag}${colspan}${rowspan}>${innerHtml}</${tag}>`;
        })
        .join('');
      return `<tr>${cellsHtml}</tr>`;
    })
    .join('');

  const lang = resolveHtmlLang(extractPlainText(node), ctx.docLang);
  return {
    html: `<table class="as-table" lang="${lang}"><tbody>${rowsHtml}</tbody></table>`,
    rowCount: rows.length,
  };
}

function findFieldByRoles(fields: Field[], roles: string[]): Field | undefined {
  for (const role of roles) {
    const match = fields.find((field) => field.role === role);
    if (match) {
      return match;
    }
  }
  return undefined;
}

function renderSignatureBlock(node: TiptapJSON, fields: Field[], ctx: InternalContext): string {
  const rawParties = node.attrs?.parties;
  const parties: string[] = Array.isArray(rawParties)
    ? rawParties.map((item) => toNfc(String(item)))
    : ctx.docLang === 'en'
      ? ['First Party Signature', 'Second Party Signature']
      : ['प्रथम पक्ष के हस्ताक्षर', 'द्वितीय पक्ष के हस्ताक्षर'];

  const joined = parties.join(' ');
  const isHindi = ctx.docLang !== 'en' || /[\u0900-\u097F]/.test(joined);
  const blockLang: 'hi' | 'en' = isHindi ? 'hi' : 'en';

  const party1Field = findFieldByRoles(fields, ['owner', 'seller']);
  const party2Field = findFieldByRoles(fields, ['tenant', 'buyer']);
  const witness1Field = findFieldByRoles(fields, ['witness1']);
  const witness2Field = findFieldByRoles(fields, ['witness2']);

  const partyColsHtml = parties
    .map((label, idx) => {
      const matched = idx === 0 ? party1Field : idx === 1 ? party2Field : undefined;
      const partyName = matched && matched.value.trim().length > 0 ? toNfc(matched.value.trim()) : ctx.blankFallback;
      const sigNameClasses = ['as-sig-name'];
      if (matched) {
        sigNameClasses.push('as-field');
        if (ctx.showFieldUnderlines) {
          sigNameClasses.push('as-field-underlined');
        }
        if (matched.value.trim().length === 0) {
          sigNameClasses.push('as-field-blank');
        }
        if (ctx.highlightedFieldIds.has(matched.id)) {
          sigNameClasses.push('as-highlight-changed');
        }
      }
      const fieldAttr = matched
        ? ` data-field-id="${escapeHtml(matched.id)}" data-field-display="value"`
        : '';
      return (
        `<div class="as-sig-party">` +
        `<div class="as-sig-line"></div>` +
        `<div class="as-sig-label">${escapeHtml(label)}</div>` +
        `<div class="${sigNameClasses.join(' ')}"${fieldAttr}>(${escapeHtml(partyName)})</div>` +
        `</div>`
      );
    })
    .join('');

  const witnessLabel1 = isHindi ? 'साक्षी 1' : 'Witness 1';
  const witnessLabel2 = isHindi ? 'साक्षी 2' : 'Witness 2';
  const renderWitnessValue = (wField: Field | undefined): string => {
    const val = wField && wField.value.trim().length > 0 ? toNfc(wField.value.trim()) : '________________';
    if (!wField) {
      return escapeHtml(val);
    }
    const wClasses = ['as-sig-name', 'as-field'];
    if (ctx.showFieldUnderlines) {
      wClasses.push('as-field-underlined');
    }
    if (ctx.highlightedFieldIds.has(wField.id)) {
      wClasses.push('as-highlight-changed');
    }
    return `<span class="${wClasses.join(' ')}" data-field-id="${escapeHtml(wField.id)}" data-field-display="value">${escapeHtml(val)}</span>`;
  };

  return (
    `<div class="as-signature-block" lang="${blockLang}">` +
    `<div class="as-sig-grid">${partyColsHtml}</div>` +
    `<div class="as-witnesses">` +
    `<div class="as-witness-line">${escapeHtml(witnessLabel1)}: ${renderWitnessValue(witness1Field)}</div>` +
    `<div class="as-witness-line">${escapeHtml(witnessLabel2)}: ${renderWitnessValue(witness2Field)}</div>` +
    `</div>` +
    `</div>`
  );
}

function renderNestedBlock(node: TiptapJSON, ctx: InternalContext): string {
  if (node.type === 'paragraph') {
    const inline = renderInlineNodes(node.content, ctx);
    const align = getAlignStyle(node);
    const lang = resolveHtmlLang(extractPlainText(node), ctx.docLang);
    return `<p class="as-paragraph${inline.length === 0 ? ' as-empty' : ''}" lang="${lang}"${align}>${inline || '&nbsp;'}</p>`;
  }
  if (node.type === 'heading') {
    const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 2)));
    const inline = renderInlineNodes(node.content, ctx);
    const align = getAlignStyle(node);
    const lang = resolveHtmlLang(extractPlainText(node), ctx.docLang);
    return `<h${level} class="as-heading as-h${level}" lang="${lang}"${align}>${inline}</h${level}>`;
  }
  if (node.type === 'bulletList' || node.type === 'orderedList') {
    const tag = node.type === 'orderedList' ? 'ol' : 'ul';
    const items = Array.isArray(node.content) ? node.content : [];
    const itemsHtml = items
      .map((li) => {
        const inner = Array.isArray(li.content)
          ? li.content.map((c) => renderInlineNodes(c.content ?? [c], ctx)).join('<br />')
          : '';
        return `<li>${inner}</li>`;
      })
      .join('');
    const lang = resolveHtmlLang(extractPlainText(node), ctx.docLang);
    return `<${tag} class="as-list" lang="${lang}">${itemsHtml}</${tag}>`;
  }
  if (node.type === 'blockquote') {
    const inner = Array.isArray(node.content)
      ? node.content.map((child) => renderNestedBlock(child, ctx)).join('')
      : '';
    return `<blockquote class="as-blockquote">${inner}</blockquote>`;
  }
  if (node.type === 'horizontalRule') {
    return '<hr class="as-hr" />';
  }
  return renderInlineNodes(node.content, ctx);
}

/**
 * Converts a Tiptap JSON document into discrete paginated-friendly HTML blocks.
 */
export function docToBlocks(content: TiptapJSON, options?: RenderHtmlOptions): RenderedBlock[] {
  const fields = options?.fields ?? [];
  const fieldMap = new Map<string, Field>();
  for (const field of fields) {
    fieldMap.set(field.id, field);
  }

  const docLang = options?.docLang ?? detectLanguage(extractPlainText(content));
  const ctx: InternalContext = {
    fieldMap,
    hasFieldsOption: options?.fields !== undefined,
    numbering: options?.numbering ?? 'latin',
    showFieldUnderlines: options?.showFieldUnderlines ?? false,
    blankFallback: options?.blankFallback ?? '________',
    docLang,
    highlightedFieldIds: new Set(options?.highlightedFieldIds ?? []),
  };

  const topNodes =
    content.type === 'doc'
      ? Array.isArray(content.content)
        ? content.content
        : []
      : [content];

  const blocks: RenderedBlock[] = [];
  let clauseCounter = 0;

  topNodes.forEach((node, index) => {
    const baseId = `block-${index + 1}`;
    if (node.type === 'heading') {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      const inline = renderInlineNodes(node.content, ctx);
      const align = getAlignStyle(node);
      const lang = resolveHtmlLang(extractPlainText(node), ctx.docLang);
      blocks.push({
        id: baseId,
        kind: 'heading',
        html: `<h${level} class="as-heading as-h${level}" lang="${lang}"${align}>${inline}</h${level}>`,
        keepWithNext: true,
      });
      return;
    }

    if (node.type === 'clause') {
      clauseCounter += 1;
      const clauseId =
        typeof node.attrs?.id === 'string' && node.attrs.id.length > 0
          ? node.attrs.id
          : `clause-${clauseCounter}`;
      const numLabel = formatClauseNumber(clauseCounter, ctx.numbering);
      const innerNodes = Array.isArray(node.content) ? node.content : [];
      const innerHtml = innerNodes.map((child) => renderNestedBlock(child, ctx)).join('');
      const lang = resolveHtmlLang(extractPlainText(node), ctx.docLang);
      blocks.push({
        id: clauseId,
        kind: 'clause',
        html:
          `<div class="as-clause" data-clause-id="${escapeHtml(clauseId)}" data-clause-number="${escapeHtml(numLabel)}" lang="${lang}">` +
          `<span class="as-clause-num">${escapeHtml(numLabel)}.</span>` +
          `<div class="as-clause-content">${innerHtml}</div>` +
          `</div>`,
      });
      return;
    }

    if (node.type === 'table') {
      const { html, rowCount } = renderTableNode(node, ctx);
      blocks.push({
        id: baseId,
        kind: 'table',
        html,
        unbreakable: rowCount <= 8,
      });
      return;
    }

    if (node.type === 'signatureBlock') {
      blocks.push({
        id: baseId,
        kind: 'signatureBlock',
        html: renderSignatureBlock(node, fields, ctx),
        unbreakable: true,
      });
      return;
    }

    blocks.push({
      id: baseId,
      kind: 'paragraph',
      html: renderNestedBlock(node, ctx),
    });
  });

  return blocks;
}

/**
 * Serializes a Tiptap JSON document into a complete HTML string.
 */
export function docToHtml(content: TiptapJSON, options?: RenderHtmlOptions): string {
  return docToBlocks(content, options)
    .map((block) => block.html)
    .join('\n');
}

import { nanoid } from 'nanoid';
import type {
  Field,
  FieldDisplay,
  FieldKind,
  FieldRole,
  Lang,
  TiptapJSON,
  TiptapMark,
} from '../model/types';
import {
  formatAmountWordsWithStyle,
  formatIndianAmount,
  numberToIndianWords,
  parseAmountValue,
} from './amountInWords';
import { formatAgreementDate, parseAgreementDate, toIsoDateString } from './dates';
import { detectLanguage, toNfc } from './normalize';
import { toLatinDigits } from './numbering';

export interface DetectFieldsOptions {
  docLang?: Lang;
  existingFields?: Field[];
}

export interface DetectFieldsResult {
  content: TiptapJSON;
  fields: Field[];
  countsByFieldId: Record<string, number>;
}

export interface ApplyFieldUpdatesResult {
  content: TiptapJSON;
  fields: Field[];
  updatedPlaces: number;
}

export interface MarkSelectedTextInput {
  phrase: string;
  role: FieldRole;
  label: string;
  kind: FieldKind;
  markAllOccurrences?: boolean;
}

export interface MarkSelectedTextResult {
  content: TiptapJSON;
  fields: Field[];
  field: Field;
  placesMarked: number;
}

interface RoleMeta {
  label: string;
  kind: FieldKind;
  idPrefix: string;
}

const ROLE_META: Record<FieldRole, RoleMeta> = {
  owner: { label: 'Landlord / Owner Name', kind: 'name', idPrefix: 'f_owner' },
  tenant: { label: 'Tenant Name', kind: 'name', idPrefix: 'f_tenant' },
  seller: { label: 'Seller Name', kind: 'name', idPrefix: 'f_seller' },
  buyer: { label: 'Buyer Name', kind: 'name', idPrefix: 'f_buyer' },
  witness1: { label: 'Witness 1', kind: 'name', idPrefix: 'f_witness1' },
  witness2: { label: 'Witness 2', kind: 'name', idPrefix: 'f_witness2' },
  property_address: { label: 'Property Address', kind: 'address', idPrefix: 'f_property' },
  monthly_rent: { label: 'Monthly Rent', kind: 'amount', idPrefix: 'f_rent' },
  security_deposit: { label: 'Security Deposit', kind: 'amount', idPrefix: 'f_deposit' },
  sale_price: { label: 'Total Sale Price', kind: 'amount', idPrefix: 'f_sale_price' },
  advance: { label: 'Advance / Bayana', kind: 'amount', idPrefix: 'f_advance' },
  agreement_date: { label: 'Agreement Date', kind: 'date', idPrefix: 'f_date' },
  start_date: { label: 'Start Date', kind: 'date', idPrefix: 'f_start' },
  end_date: { label: 'End Date', kind: 'date', idPrefix: 'f_end' },
  rent_due_day: { label: 'Rent Due Day', kind: 'duration', idPrefix: 'f_due_day' },
  notice_period: { label: 'Notice Period', kind: 'duration', idPrefix: 'f_notice' },
  annual_increment: { label: 'Annual Increment (%)', kind: 'percent', idPrefix: 'f_increment' },
  custom: { label: 'Custom Detail', kind: 'text', idPrefix: 'f_custom' },
};

const BLANK_PLACEHOLDER_RE = /^(?:[_X\u2014\u2013-]+|\[\s*\])$/;
const HONORIFIC_PREFIX_RE =
  /^(?:श्री\s*\/\s*श्रीमती|श्रीमती|श्री|सुश्री|कु\.|Mr\.?|Mrs\.?|Ms\.?|Smt\.?|Shri|Sh\.?|Dr\.?)\s+/iu;

const AMOUNT_WORDS_HINT_RE =
  /(?:रुपये|रुपए|रुपया|हज़ार|हजार|लाख|करोड़|सौ|मात्र|केवल|rupees?|hundred|thousand|lakh|crore|only)/iu;

const DATE_TOKEN_RE = new RegExp(
  [
    '\\b\\d{4}-\\d{1,2}-\\d{1,2}\\b',
    '[0-9\\u0966-\\u096F]{1,2}[/.-][0-9\\u0966-\\u096F]{1,2}[/.-][0-9\\u0966-\\u096F]{4}',
    '[0-9\\u0966-\\u096F]{1,2}\\s+(?:जनवरी|जन|फरवरी|फ़रवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|सितम्बर|अक्टूबर|अक्तूबर|नवंबर|नवम्बर|दिसंबर|दिसम्बर)\\s+[0-9\\u0966-\\u096F]{4}',
    '\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\\s+\\d{4}\\b',
  ].join('|'),
  'giu'
);

const CURRENCY_AMOUNT_RE =
  /(?:₹|Rs\.?|INR|रु\.?)\s*([0-9\u0966-\u096F][0-9\u0966-\u096F,]*(?:\.[0-9\u0966-\u096F]+)?)(?:\s*\/-)?/giu;

const PLAIN_NUMBER_AMOUNT_RE =
  /([0-9\u0966-\u096F][0-9\u0966-\u096F,]*(?:\.[0-9\u0966-\u096F]+)?)(?:\s*\/-)?/gu;

interface AmountTokenMatch {
  fullStart: number;
  fullEnd: number;
  numStart: number;
  numEnd: number;
  rawNum: string;
  value: number;
}

function findAmountTokenMatches(text: string, allowPlainNumber: boolean): AmountTokenMatch[] {
  const results: AmountTokenMatch[] = [];
  const collectWith = (re: RegExp, isPlain: boolean): void => {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const fullStart = m.index;
      const fullEnd = m.index + m[0].length;
      if (isPlain) {
        const beforeChar = fullStart > 0 ? text[fullStart - 1] : '';
        const afterChar = text[fullEnd] ?? '';
        if (
          beforeChar === '/' ||
          beforeChar === '-' ||
          /\d/.test(beforeChar) ||
          afterChar === '/' ||
          afterChar === '-' ||
          afterChar === '%' ||
          /\d/.test(afterChar)
        ) {
          continue;
        }
      }
      const rawNum = m[1];
      const parsed = parseAmountValue(rawNum);
      if (parsed === null || parsed <= 0) {
        continue;
      }
      const numOffset = m[0].indexOf(rawNum);
      const numStart = fullStart + (numOffset >= 0 ? numOffset : 0);
      results.push({
        fullStart,
        fullEnd,
        numStart,
        numEnd: numStart + rawNum.length,
        rawNum,
        value: parsed,
      });
    }
  };

  collectWith(CURRENCY_AMOUNT_RE, false);
  if (allowPlainNumber && results.length === 0) {
    collectWith(PLAIN_NUMBER_AMOUNT_RE, true);
  }
  return results;
}

interface SpanTag {
  start: number;
  end: number;
  fieldId: string;
  display: FieldDisplay;
}

interface DetectedStore {
  byRole: Map<FieldRole, Field>;
  all: Field[];
  surfaceNames: Map<string, Set<string>>;
  amountValues: Map<string, number>;
  dateIsos: Map<string, string>;
  noticePhrases: Map<string, Set<string>>;
  addressPhrases: Map<string, Set<string>>;
}

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizeNodeTextNfc(node: TiptapJSON): TiptapJSON {
  const cloned: TiptapJSON = { type: node.type };
  if (node.attrs) {
    cloned.attrs = { ...node.attrs };
  }
  if (typeof node.text === 'string') {
    cloned.text = toNfc(node.text);
  }
  if (Array.isArray(node.marks)) {
    cloned.marks = node.marks.map((m) => ({
      ...m,
      ...(m.attrs ? { attrs: { ...m.attrs } } : {}),
    }));
  }
  if (Array.isArray(node.content)) {
    cloned.content = node.content.map((child) => normalizeNodeTextNfc(child));
  }
  return cloned;
}

function extractInlineText(nodes: TiptapJSON[] | undefined): string {
  if (!Array.isArray(nodes)) {
    return '';
  }
  return toNfc(
    nodes
      .map((child) => {
        if (child.type === 'hardBreak') {
          return '\n';
        }
        if (typeof child.text === 'string') {
          return toNfc(child.text);
        }
        return extractInlineText(child.content);
      })
      .join('')
  );
}

function extractDocText(node: TiptapJSON): string {
  if (typeof node.text === 'string') {
    return toNfc(node.text);
  }
  if (!Array.isArray(node.content)) {
    return '';
  }
  return node.content.map((c) => extractDocText(c)).join(' ');
}

function collectExistingFieldMarkIds(node: TiptapJSON, out: Set<string>): void {
  if (Array.isArray(node.marks)) {
    for (const mark of node.marks) {
      if (mark.type === 'field' && typeof mark.attrs?.fieldId === 'string' && mark.attrs.fieldId) {
        out.add(mark.attrs.fieldId);
      }
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectExistingFieldMarkIds(child, out);
    }
  }
}

function getSignaturePartyField(fields: Field[], partyIndex: number): Field | undefined {
  const roles: FieldRole[] = partyIndex === 0 ? ['owner', 'seller'] : ['tenant', 'buyer'];
  for (const role of roles) {
    const found = fields.find((f) => f.role === role);
    if (found) {
      return found;
    }
  }
  return undefined;
}

/**
 * Counts occurrences of each field in `content`:
 * - Counts inline `field` marks where `display !== 'words'`.
 * - Adds `signatureBlock` party 1 (`owner`/`seller`), party 2 (`tenant`/`buyer`),
 *   and non-blank `witness1`/`witness2` slots.
 */
export function countFieldOccurrences(
  content: TiptapJSON,
  fields: Field[]
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const field of fields) {
    counts[field.id] = 0;
  }

  const fieldIdSet = new Set(fields.map((f) => f.id));

  const walk = (node: TiptapJSON): void => {
    if (node.type === 'signatureBlock') {
      const rawParties = node.attrs?.parties;
      const partyCount = Array.isArray(rawParties) && rawParties.length > 0 ? rawParties.length : 2;
      if (partyCount >= 1) {
        const party1 = getSignaturePartyField(fields, 0);
        if (party1) {
          counts[party1.id] = (counts[party1.id] ?? 0) + 1;
        }
      }
      if (partyCount >= 2) {
        const party2 = getSignaturePartyField(fields, 1);
        if (party2) {
          counts[party2.id] = (counts[party2.id] ?? 0) + 1;
        }
      }
      const w1 = fields.find((f) => f.role === 'witness1');
      if (w1 && w1.value.trim().length > 0) {
        counts[w1.id] = (counts[w1.id] ?? 0) + 1;
      }
      const w2 = fields.find((f) => f.role === 'witness2');
      if (w2 && w2.value.trim().length > 0) {
        counts[w2.id] = (counts[w2.id] ?? 0) + 1;
      }
      return;
    }

    if (node.type === 'text' && Array.isArray(node.marks)) {
      const fieldMark = node.marks.find((m) => m.type === 'field');
      if (fieldMark) {
        const fieldId =
          typeof fieldMark.attrs?.fieldId === 'string' ? fieldMark.attrs.fieldId : '';
        const display = fieldMark.attrs?.display;
        if (fieldId && display !== 'words' && (fieldIdSet.has(fieldId) || fields.length === 0)) {
          counts[fieldId] = (counts[fieldId] ?? 0) + 1;
        }
      }
    }

    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        walk(child);
      }
    }
  };

  walk(content);
  return counts;
}

function getOrCreateRoleField(
  store: DetectedStore,
  role: FieldRole,
  canonicalValue: string
): Field {
  const existing = store.byRole.get(role);
  if (existing) {
    return existing;
  }
  const meta = ROLE_META[role];
  const created: Field = {
    id: meta.idPrefix,
    role,
    label: meta.label,
    kind: meta.kind,
    value: toNfc(canonicalValue),
    confirmed: false,
  };
  store.byRole.set(role, created);
  store.all.push(created);
  return created;
}

function cleanPartyName(rawName: string): string {
  let cleaned = toNfc(rawName).trim();
  while (HONORIFIC_PREFIX_RE.test(cleaned)) {
    cleaned = cleaned.replace(HONORIFIC_PREFIX_RE, '').trim();
  }
  cleaned = cleaned.replace(/[।,.;:]+$/u, '').trim();
  return cleaned;
}

function isValidCapturedName(name: string): boolean {
  if (name.length < 2 || BLANK_PLACEHOLDER_RE.test(name)) {
    return false;
  }
  if (/^[_.\-\s]+$/.test(name)) {
    return false;
  }
  return /\p{L}/u.test(name);
}

function extractPartyMatchesFromText(text: string): Array<{
  role: FieldRole;
  rawName: string;
  start: number;
  end: number;
}> {
  const results: Array<{ role: FieldRole; rawName: string; start: number; end: number }> = [];
  const partyPatterns: Array<{ role: FieldRole; trigger: RegExp }> = [
    {
      role: 'seller',
      trigger:
        /(?:प्रथम\s*पक्ष\s*\(\s*विक्रेता\s*\)|विक्रेता|First\s*Party\s*\(\s*(?:Seller|Vendor)\s*\)|Seller|Vendor)\s*[:\-–—]?\s*/giu,
    },
    {
      role: 'buyer',
      trigger:
        /(?:द्वितीय\s*पक्ष\s*\(\s*(?:क्रेता|खरीदार)\s*\)|क्रेता|खरीदार|Second\s*Party\s*\(\s*(?:Buyer|Purchaser|Vendee)\s*\)|Buyer|Purchaser|Vendee)\s*[:\-–—]?\s*/giu,
    },
    {
      role: 'owner',
      trigger:
        /(?:प्रथम\s*पक्ष\s*(?:\(\s*मकान\s*मालिक\s*\))?|मकान\s*मालिक|First\s*Party\s*(?:\([^)]*(?:Landlord|Owner|Lessor|Licensor)[^)]*\))?|Landlord\s*(?:\/\s*Owner)?|Owner|Lessor|Licensor(?:\s*\(\s*Owner\s*\))?)\s*[:\-–—]?\s*/giu,
    },
    {
      role: 'tenant',
      trigger:
        /(?:द्वितीय\s*पक्ष\s*(?:\(\s*किरायेदार\s*\))?|किरायेदार|Second\s*Party\s*(?:\([^)]*(?:Tenant|Lessee|Licensee|Occupant)[^)]*\))?|Tenant|Lessee|Licensee(?:\s*\(\s*Occupant\s*\))?)\s*[:\-–—]?\s*/giu,
    },
    {
      role: 'witness1',
      trigger: /(?:साक्षी\s*1|Witness\s*1)\s*[:\-–—]\s*/giu,
    },
    {
      role: 'witness2',
      trigger: /(?:साक्षी\s*2|Witness\s*2)\s*[:\-–—]\s*/giu,
    },
  ];

  const occupiedRanges: Array<[number, number]> = [];
  const overlaps = (s: number, e: number): boolean =>
    occupiedRanges.some(([os, oe]) => s < oe && e > os);

  for (const { role, trigger } of partyPatterns) {
    trigger.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = trigger.exec(text)) !== null) {
      const triggerStart = match.index;
      const afterIndex = trigger.lastIndex;
      if (overlaps(triggerStart, afterIndex)) {
        continue;
      }

      const rest = text.slice(afterIndex);
      // Skip grammatical mentions where no name follows (e.g. "मकान मालिक के बैंक खाते", "किरायेदार प्रत्येक माह")
      if (
        /^(?:के\s+|को\s+|का\s+|की\s+|द्वारा\s+|ने\s+|प्रत्येक\s+|मकान\s+|संपत्ति\s+|अपनी\s+|shall\s+|may\s+|has\s+|agrees\s+|or\s+|and\s+)/iu.test(
          rest
        )
      ) {
        continue;
      }

      let afterHonorificOffset = 0;
      let sliced = rest;
      while (HONORIFIC_PREFIX_RE.test(sliced)) {
        const hMatch = HONORIFIC_PREFIX_RE.exec(sliced);
        if (!hMatch) break;
        afterHonorificOffset += hMatch[0].length;
        sliced = sliced.slice(hMatch[0].length);
      }

      const stopMatch =
        /^([^\n,।(₹\d]+?)(?=\s*(?:,|\s+(?:पुत्र|पुत्री|पत्नी|S\/o|W\/o|D\/o|C\/o|निवासी|residing|अपनी|ने|को|द्वारा|का|की|के|से|agrees|has|have|shall|will|paid|deposited)\b|[।(₹\d]|\.(?:\s|$)|$))/iu.exec(
          sliced
        );
      if (!stopMatch) {
        continue;
      }

      const rawCandidate = stopMatch[1].trim();
      const cleaned = cleanPartyName(rawCandidate);
      if (!isValidCapturedName(cleaned)) {
        continue;
      }
      // Reject long clause fragments mistakenly captured after "Tenant ..."
      if (cleaned.split(/\s+/).length > 5) {
        continue;
      }

      const leadingWs = stopMatch[1].length - stopMatch[1].trimStart().length;
      const nameStart = afterIndex + afterHonorificOffset + leadingWs;
      const nameEnd = nameStart + cleaned.length;
      occupiedRanges.push([triggerStart, nameEnd]);
      results.push({
        role,
        rawName: cleaned,
        start: nameStart,
        end: nameEnd,
      });
    }
  }

  return results;
}

function extractPropertyAddressMatch(text: string): {
  address: string;
  start: number;
  end: number;
} | null {
  const triggers: RegExp[] = [
    /(?:अपनी\s+|उक्त\s+)?(?:अचल\s+)?संपत्ति(?:\s+स्थित)?\s*[:\-–—]?\s*/giu,
    /(?:residential\s+)?(?:premises|property)(?:\s+situated)?\s+(?:at|bearing)\s*[:\-–—]?\s*/giu,
    /(?:मकान\s*नं\.?|फ्लैट\s*नं\.?|प्लॉट\s*नं\.?|House\s*No\.?|Flat\s*No\.?|Plot\s*No\.?)\s*/giu,
  ];

  for (let idx = 0; idx < triggers.length; idx += 1) {
    const trigger = triggers[idx];
    trigger.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = trigger.exec(text)) !== null) {
      const includeTriggerPrefix = idx === 2;
      const captureFrom = includeTriggerPrefix ? match.index : trigger.lastIndex;
      const rest = text.slice(captureFrom);

      // Ignore grammatical usage like "संपत्ति का उपयोग" or `"संपत्ति" कहा गया`
      if (
        !includeTriggerPrefix &&
        /^(?:का\s+|की\s+|के\s+|को\s+|में\s+|पर\s+|किसी\s+|["“'])/u.test(rest)
      ) {
        continue;
      }

      const addrMatch =
        /^([^\n।]+?)(?=\s*(?:\((?:जिसे\s+आगे|hereinafter)|[।]|$))/iu.exec(rest);
      if (!addrMatch) {
        continue;
      }
      const rawAddr = addrMatch[1].trim().replace(/[,\s]+$/, '');
      if (rawAddr.length < 6 || BLANK_PLACEHOLDER_RE.test(rawAddr)) {
        continue;
      }
      // Require address-like markers (digit, comma, or location keyword)
      if (
        !/[\d,]/.test(rawAddr) &&
        !/(?:मकान|फ्लैट|प्लॉट|सेक्टर|नगर|विहार|कॉलोनी|रोड|मार्ग|गली|House|Flat|Plot|Sector|Nagar|Road|Street|Apartment|Floor)/iu.test(
          rawAddr
        )
      ) {
        continue;
      }

      const leadingWs = addrMatch[1].length - addrMatch[1].trimStart().length;
      const start = captureFrom + leadingWs;
      return {
        address: toNfc(rawAddr),
        start,
        end: start + rawAddr.length,
      };
    }
  }

  return null;
}

function classifyAmountRole(beforeText: string, afterText: string): FieldRole | null {
  const combinedBefore = beforeText.slice(-80);
  const combinedAfter = afterText.slice(0, 55);

  const matchRole = (snippet: string): FieldRole | null => {
    if (/(?:मासिक\s*किराया|monthly\s*rent|monthly\s*licence\s*fee|monthly\s*compensation)/iu.test(snippet)) {
      return 'monthly_rent';
    }
    if (/(?:सुरक्षा\s*राशि|सिक्योरिटी|जमानत\s*राशि|security\s*deposit|refundable\s*deposit|refundable\s*security)/iu.test(snippet)) {
      return 'security_deposit';
    }
    if (/(?:विक्रय\s*मूल्य|कुल\s*विक्रय|sale\s*price|sale\s*consideration|total\s*consideration)/iu.test(snippet)) {
      return 'sale_price';
    }
    if (/(?:बयाना|अग्रिम\s*राशि|advance|earnest\s*money|token\s*amount)/iu.test(snippet)) {
      return 'advance';
    }
    return null;
  };

  return matchRole(combinedBefore) ?? matchRole(combinedAfter);
}

function classifyDateRole(beforeText: string, afterText: string): FieldRole | null {
  const before = beforeText.slice(-60);
  const after = afterText.slice(0, 30);

  if (/(?:आज\s*दिनांक|दिनांक|dated|executed\s+on|made\s+on|agreement\s+date)/iu.test(before)) {
    return 'agreement_date';
  }
  if (/(?:प्रारंभ|शुरू|अवधि|from|commenc)/iu.test(before) || /^\s*(?:से|to|until|till)\b/iu.test(after)) {
    return 'start_date';
  }
  if (/(?:से|to|until|till|समाप्ति|अंतिम|रजिस्ट्री|expir)\s*$/iu.test(before) || /^\s*(?:तक|until|till)\b/iu.test(after)) {
    return 'end_date';
  }
  return null;
}

function isWholeBoundaryMatch(text: string, start: number, end: number): boolean {
  const prev = start > 0 ? text[start - 1] : '';
  const next = end < text.length ? text[end] : '';
  const wordChar = /[\p{L}\p{N}\p{M}]/u;
  if (prev && wordChar.test(prev)) {
    return false;
  }
  if (next && wordChar.test(next)) {
    return false;
  }
  return true;
}

function findAllPhraseSpans(
  text: string,
  phrase: string,
  fieldId: string,
  display: FieldDisplay,
  requireBoundary: boolean
): SpanTag[] {
  const needle = toNfc(phrase).trim();
  if (needle.length === 0) {
    return [];
  }
  const tags: SpanTag[] = [];
  let fromIndex = 0;
  while (fromIndex <= text.length - needle.length) {
    const idx = text.indexOf(needle, fromIndex);
    if (idx === -1) {
      break;
    }
    const end = idx + needle.length;
    if (!requireBoundary || isWholeBoundaryMatch(text, idx, end)) {
      tags.push({ start: idx, end, fieldId, display });
    }
    fromIndex = idx + needle.length;
  }
  return tags;
}

function scanUnitForFields(text: string, store: DetectedStore, tableLabel?: string): void {
  const normalized = toNfc(text);
  const prefixLabel = tableLabel ? `${toNfc(tableLabel)} ` : '';

  // 1. Parties (unless this is a table row where label is rent/deposit/etc.)
  if (!tableLabel) {
    for (const party of extractPartyMatchesFromText(normalized)) {
      if (store.byRole.has(party.role)) {
        continue;
      }
      const field = getOrCreateRoleField(store, party.role, party.rawName);
      const set = store.surfaceNames.get(field.id) ?? new Set<string>();
      set.add(party.rawName);
      store.surfaceNames.set(field.id, set);
    }

    // 2. Property Address
    if (!store.byRole.has('property_address')) {
      const addr = extractPropertyAddressMatch(normalized);
      if (addr) {
        const field = getOrCreateRoleField(store, 'property_address', addr.address);
        const set = store.addressPhrases.get(field.id) ?? new Set<string>();
        set.add(addr.address);
        store.addressPhrases.set(field.id, set);
      }
    }
  }

  // 3. Amounts
  for (const amt of findAmountTokenMatches(normalized, Boolean(tableLabel))) {
    const beforeText = prefixLabel + normalized.slice(0, amt.fullStart);
    const afterText = normalized.slice(amt.fullEnd);
    const afterSkippingParens = afterText.replace(/^\s*\([^)]*\)\s*/, ' ');
    const role = classifyAmountRole(beforeText, afterSkippingParens);
    if (role) {
      const canonical = String(
        Math.trunc(amt.value) === amt.value ? Math.trunc(amt.value) : amt.value
      );
      const field = getOrCreateRoleField(store, role, canonical);
      store.amountValues.set(field.id, amt.value);
    }
  }

  // 4. Dates (start_date / end_date range pair first, then single dates)
  const dateMatches: Array<{ raw: string; iso: string; start: number; end: number }> = [];
  DATE_TOKEN_RE.lastIndex = 0;
  let dMatch: RegExpExecArray | null;
  while ((dMatch = DATE_TOKEN_RE.exec(normalized)) !== null) {
    const raw = dMatch[0];
    const parsedDate = parseAgreementDate(raw);
    if (!parsedDate) {
      continue;
    }
    dateMatches.push({
      raw,
      iso: toIsoDateString(parsedDate),
      start: dMatch.index,
      end: dMatch.index + raw.length,
    });
  }

  for (let i = 0; i < dateMatches.length; i += 1) {
    const cur = dateMatches[i];
    const next = i + 1 < dateMatches.length ? dateMatches[i + 1] : undefined;
    if (next) {
      const between = normalized.slice(cur.end, next.start).trim();
      if (/^(?:से|to|until|till|–|—|-)$/iu.test(between)) {
        const sField = getOrCreateRoleField(store, 'start_date', cur.iso);
        store.dateIsos.set(sField.id, cur.iso);
        const eField = getOrCreateRoleField(store, 'end_date', next.iso);
        store.dateIsos.set(eField.id, next.iso);
        i += 1;
        continue;
      }
    }

    const beforeText = prefixLabel + normalized.slice(0, cur.start);
    const afterText = normalized.slice(cur.end);
    const role = classifyDateRole(beforeText, afterText);
    if (role) {
      const field = getOrCreateRoleField(store, role, cur.iso);
      store.dateIsos.set(field.id, cur.iso);
    }
  }

  // 5. Rent due day
  const dueDayHiRe =
    /(?:प्रत्येक|हर)\s*(?:माह|महीने)\s*की\s*([0-9\u0966-\u096F]{1,2})\s*(?:तारीख|तिथि)/giu;
  const dueDayEnRe =
    /(?:on\s+or\s+before|by)\s+(?:the\s+)?([0-9]{1,2})(?:st|nd|rd|th)?\s+day\s+of\s+(?:every|each)\s+(?:calendar\s+)?month/giu;
  for (const re of [dueDayHiRe, dueDayEnRe]) {
    re.lastIndex = 0;
    const m = re.exec(normalized);
    if (m && m[1]) {
      const canonical = toLatinDigits(m[1]).trim();
      getOrCreateRoleField(store, 'rent_due_day', canonical);
      break;
    }
  }

  // 6. Notice period
  if (tableLabel && /नोटिस\s*अवधि|notice\s*period/iu.test(tableLabel)) {
    const trimmedVal = normalized.trim();
    if (trimmedVal.length > 0 && !BLANK_PLACEHOLDER_RE.test(trimmedVal)) {
      const field = getOrCreateRoleField(store, 'notice_period', trimmedVal);
      const set = store.noticePhrases.get(field.id) ?? new Set<string>();
      set.add(trimmedVal);
      store.noticePhrases.set(field.id, set);
    }
  } else {
    const noticeHiRe =
      /(([0-9\u0966-\u096F]+|एक|दो|तीन|चार|पाँच|छह|सात|आठ|नौ|दस|ग्यारह|बारह|पंद्रह|तीस)\s*(?:माह|महीने|महीना|दिन|सप्ताह))\s*(?:का|के|की)?\s*(?:लिखित|पूर्व)?\s*नोटिस/giu;
    const noticeEnRe =
      /(([0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|thirty)\s*(?:months?|days?|weeks?))\s*(?:prior\s+)?(?:written\s+)?notice/giu;
    for (const re of [noticeHiRe, noticeEnRe]) {
      re.lastIndex = 0;
      const m = re.exec(normalized);
      if (m && m[1]) {
        const phrase = toNfc(m[1].trim());
        const field = getOrCreateRoleField(store, 'notice_period', phrase);
        const set = store.noticePhrases.get(field.id) ?? new Set<string>();
        set.add(phrase);
        store.noticePhrases.set(field.id, set);
        break;
      }
    }
  }

  // 7. Annual increment
  const incPatterns: RegExp[] = [
    /([0-9\u0966-\u096F]+(?:\.[0-9\u0966-\u096F]+)?)\s*%\s*(?:की\s*)?(?:वृद्धि|बढ़ोतरी|बढ़त)/giu,
    /(?:वृद्धि|बढ़ोतरी|प्रति\s*वर्ष)[^।.\n]{0,30}?([0-9\u0966-\u096F]+(?:\.[0-9\u0966-\u096F]+)?)\s*%/giu,
    /([0-9]+(?:\.[0-9]+)?)\s*%\s*(?:per\s+annum|annual\s+(?:increase|escalation|increment)|increase|escalation|increment)/giu,
    /(?:increase|escalation|increment)[^.\n]{0,30}?([0-9]+(?:\.[0-9]+)?)\s*%/giu,
  ];
  for (const re of incPatterns) {
    re.lastIndex = 0;
    const m = re.exec(normalized);
    if (m && m[1]) {
      const canonical = toLatinDigits(m[1]).trim();
      getOrCreateRoleField(store, 'annual_increment', canonical);
      break;
    }
  }
}

function collectContextSpansForText(
  text: string,
  store: DetectedStore,
  tableLabel?: string
): SpanTag[] {
  const tags: SpanTag[] = [];
  const prefixLabel = tableLabel ? `${toNfc(tableLabel)} ` : '';

  // 1. Names (owner, tenant, seller, buyer, witness1, witness2)
  for (const [fieldId, phrases] of store.surfaceNames.entries()) {
    for (const phrase of phrases) {
      tags.push(...findAllPhraseSpans(text, phrase, fieldId, 'value', true));
    }
  }

  // 2. Property Address
  for (const [fieldId, phrases] of store.addressPhrases.entries()) {
    for (const phrase of phrases) {
      tags.push(...findAllPhraseSpans(text, phrase, fieldId, 'value', false));
    }
  }

  // 3. Notice period phrases
  for (const [fieldId, phrases] of store.noticePhrases.entries()) {
    for (const phrase of phrases) {
      tags.push(...findAllPhraseSpans(text, phrase, fieldId, 'value', true));
    }
  }

  // 4. Amounts + adjacent "(words)"
  for (const amt of findAmountTokenMatches(text, Boolean(tableLabel))) {
    const beforeText = prefixLabel + text.slice(0, amt.fullStart);
    const afterText = text.slice(amt.fullEnd);
    const afterSkippingParens = afterText.replace(/^\s*\([^)]*\)\s*/, ' ');
    const roleHint = classifyAmountRole(beforeText, afterSkippingParens);

    let matchedField: Field | undefined;
    if (roleHint) {
      const candidate = store.byRole.get(roleHint);
      if (candidate && store.amountValues.get(candidate.id) === amt.value) {
        matchedField = candidate;
      }
    }
    if (!matchedField && !roleHint) {
      for (const [fId, val] of store.amountValues.entries()) {
        if (val === amt.value) {
          matchedField = store.all.find((f) => f.id === fId);
          break;
        }
      }
    }
    if (!matchedField) {
      continue;
    }

    tags.push({
      start: amt.numStart,
      end: amt.numEnd,
      fieldId: matchedField.id,
      display: 'value',
    });

    const parenWordsMatch = /^(\s*\()([^)]+)(\))/.exec(afterText);
    if (parenWordsMatch && AMOUNT_WORDS_HINT_RE.test(parenWordsMatch[2])) {
      const wordsStart = amt.fullEnd + parenWordsMatch[1].length;
      const wordsEnd = wordsStart + parenWordsMatch[2].length;
      tags.push({
        start: wordsStart,
        end: wordsEnd,
        fieldId: matchedField.id,
        display: 'words',
      });
    }
  }

  // 5. Dates
  DATE_TOKEN_RE.lastIndex = 0;
  const parsedDatesInText: Array<{ raw: string; iso: string; start: number; end: number }> = [];
  let dMatch: RegExpExecArray | null;
  while ((dMatch = DATE_TOKEN_RE.exec(text)) !== null) {
    const parsedDate = parseAgreementDate(dMatch[0]);
    if (!parsedDate) {
      continue;
    }
    parsedDatesInText.push({
      raw: dMatch[0],
      iso: toIsoDateString(parsedDate),
      start: dMatch.index,
      end: dMatch.index + dMatch[0].length,
    });
  }

  for (let i = 0; i < parsedDatesInText.length; i += 1) {
    const cur = parsedDatesInText[i];
    const next = i + 1 < parsedDatesInText.length ? parsedDatesInText[i + 1] : undefined;
    if (next) {
      const between = text.slice(cur.end, next.start).trim();
      if (/^(?:से|to|until|till|–|—|-)$/iu.test(between)) {
        const sField = store.byRole.get('start_date');
        const eField = store.byRole.get('end_date');
        if (sField && store.dateIsos.get(sField.id) === cur.iso) {
          tags.push({ start: cur.start, end: cur.end, fieldId: sField.id, display: 'value' });
        }
        if (eField && store.dateIsos.get(eField.id) === next.iso) {
          tags.push({ start: next.start, end: next.end, fieldId: eField.id, display: 'value' });
        }
        i += 1;
        continue;
      }
    }

    const beforeText = prefixLabel + text.slice(0, cur.start);
    const afterText = text.slice(cur.end);
    const roleHint = classifyDateRole(beforeText, afterText);
    let matchedDateField: Field | undefined;
    if (roleHint) {
      const candidate = store.byRole.get(roleHint);
      if (candidate && store.dateIsos.get(candidate.id) === cur.iso) {
        matchedDateField = candidate;
      }
    }
    if (!matchedDateField) {
      for (const [fId, iso] of store.dateIsos.entries()) {
        if (iso === cur.iso) {
          matchedDateField = store.all.find((f) => f.id === fId);
          break;
        }
      }
    }
    if (matchedDateField) {
      tags.push({
        start: cur.start,
        end: cur.end,
        fieldId: matchedDateField.id,
        display: 'value',
      });
    }
  }

  // 6. Rent due day (context-bound)
  const dueField = store.byRole.get('rent_due_day');
  if (dueField) {
    const duePatterns: RegExp[] = [
      /((?:प्रत्येक|हर)\s*(?:माह|महीने)\s*की\s*)([0-9\u0966-\u096F]{1,2})(\s*(?:तारीख|तिथि))/giu,
      /((?:on\s+or\s+before|by)\s+(?:the\s+)?)([0-9]{1,2})((?:st|nd|rd|th)?\s+day\s+of\s+(?:every|each)\s+(?:calendar\s+)?month)/giu,
    ];
    for (const re of duePatterns) {
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const dayToken = m[2];
        if (toLatinDigits(dayToken) === dueField.value) {
          const s = m.index + m[1].length;
          tags.push({
            start: s,
            end: s + dayToken.length,
            fieldId: dueField.id,
            display: 'value',
          });
        }
      }
    }
  }

  // 7. Annual increment (context-bound)
  const incField = store.byRole.get('annual_increment');
  if (incField) {
    const incPatterns: RegExp[] = [
      /([0-9\u0966-\u096F]+(?:\.[0-9\u0966-\u096F]+)?)(?=\s*%\s*(?:की\s*)?(?:वृद्धि|बढ़ोतरी|बढ़त|per\s+annum|annual|increase|escalation|increment))/giu,
      /((?:वृद्धि|बढ़ोतरी|प्रति\s*वर्ष|increase|escalation|increment)[^।.\n]{0,30}?)([0-9\u0966-\u096F]+(?:\.[0-9\u0966-\u096F]+)?)(?=\s*%)/giu,
    ];
    for (let pIdx = 0; pIdx < incPatterns.length; pIdx += 1) {
      const re = incPatterns[pIdx];
      re.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        const numToken = pIdx === 0 ? m[1] : m[2];
        const prefixLen = pIdx === 0 ? 0 : m[1].length;
        if (numToken && toLatinDigits(numToken) === incField.value) {
          const s = m.index + prefixLen;
          tags.push({
            start: s,
            end: s + numToken.length,
            fieldId: incField.id,
            display: 'value',
          });
        }
      }
    }
  }

  return tags;
}

function dedupeAndSortSpans(spans: SpanTag[]): SpanTag[] {
  const sorted = [...spans].sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    return b.end - b.start - (a.end - a.start);
  });
  const kept: SpanTag[] = [];
  let cursor = 0;
  for (const span of sorted) {
    if (span.end <= span.start || span.start < cursor) {
      continue;
    }
    kept.push(span);
    cursor = span.end;
  }
  return kept;
}

function applySpansToInlineNodes(
  nodes: TiptapJSON[] | undefined,
  getSpans: (fullText: string) => SpanTag[]
): { nodes: TiptapJSON[] | undefined; appliedCount: number } {
  if (!Array.isArray(nodes) || nodes.length === 0) {
    return { nodes, appliedCount: 0 };
  }

  const fullText = extractInlineText(nodes);
  if (fullText.length === 0) {
    return { nodes, appliedCount: 0 };
  }

  const rawSpans = getSpans(fullText);
  if (rawSpans.length === 0) {
    return { nodes, appliedCount: 0 };
  }

  // Track which character offsets belong to already-marked field nodes so we never double-wrap
  const blockedRanges: Array<[number, number]> = [];
  let probeOffset = 0;
  for (const child of nodes) {
    if (child.type === 'hardBreak') {
      probeOffset += 1;
    } else if (typeof child.text === 'string') {
      const len = toNfc(child.text).length;
      const hasField = Array.isArray(child.marks) && child.marks.some((m) => m.type === 'field');
      if (hasField) {
        blockedRanges.push([probeOffset, probeOffset + len]);
      }
      probeOffset += len;
    } else {
      const len = extractInlineText(child.content).length;
      probeOffset += len;
    }
  }

  const unblockedSpans = rawSpans.filter(
    (s) => !blockedRanges.some(([bs, be]) => s.start < be && s.end > bs)
  );
  const spans = dedupeAndSortSpans(unblockedSpans);
  if (spans.length === 0) {
    return { nodes, appliedCount: 0 };
  }

  const result: TiptapJSON[] = [];
  let offset = 0;
  let spanIdx = 0;

  for (const child of nodes) {
    if (child.type === 'hardBreak') {
      result.push(child);
      offset += 1;
      continue;
    }
    if (typeof child.text !== 'string') {
      result.push(child);
      offset += extractInlineText(child.content).length;
      continue;
    }

    const text = toNfc(child.text);
    const nodeStart = offset;
    const nodeEnd = offset + text.length;
    offset = nodeEnd;

    const baseMarks: TiptapMark[] = Array.isArray(child.marks)
      ? child.marks.map((m) => ({ ...m, ...(m.attrs ? { attrs: { ...m.attrs } } : {}) }))
      : [];

    let localPos = 0;
    while (spanIdx < spans.length && spans[spanIdx].end <= nodeStart) {
      spanIdx += 1;
    }

    let cursor = spanIdx;
    while (cursor < spans.length && spans[cursor].start < nodeEnd) {
      const span = spans[cursor];
      const sliceStart = Math.max(0, span.start - nodeStart);
      const sliceEnd = Math.min(text.length, span.end - nodeStart);

      if (sliceStart > localPos) {
        const prefixText = text.slice(localPos, sliceStart);
        if (prefixText.length > 0) {
          result.push({
            type: 'text',
            text: prefixText,
            ...(baseMarks.length > 0 ? { marks: baseMarks.map((m) => ({ ...m })) } : {}),
          });
        }
      }

      if (sliceEnd > sliceStart) {
        const coveredText = text.slice(sliceStart, sliceEnd);
        const nextMarks: TiptapMark[] = [
          ...baseMarks.map((m) => ({ ...m })),
          { type: 'field', attrs: { fieldId: span.fieldId, display: span.display } },
        ];
        result.push({
          type: 'text',
          text: coveredText,
          marks: nextMarks,
        });
        localPos = sliceEnd;
      }

      if (span.end <= nodeEnd) {
        cursor += 1;
      } else {
        break;
      }
    }
    spanIdx = cursor;

    if (localPos < text.length) {
      const tailText = text.slice(localPos);
      if (tailText.length > 0) {
        result.push({
          type: 'text',
          text: tailText,
          ...(baseMarks.length > 0 ? { marks: baseMarks.map((m) => ({ ...m })) } : {}),
        });
      }
    }
  }

  return { nodes: result, appliedCount: spans.length };
}

/**
 * Scans a Tiptap JSON document using rule-based Hindi and English patterns (no AI),
 * wraps detected occurrences (and amount-in-words phrases) with `field` marks,
 * and returns the updated document, detected `Field[]`, and `countsByFieldId`.
 */
export function detectFieldsInDoc(
  content: TiptapJSON,
  options?: DetectFieldsOptions
): DetectFieldsResult {
  const nfcContent = normalizeNodeTextNfc(content);
  const existingFields = options?.existingFields;

  if (existingFields && existingFields.length > 0) {
    const markedIds = new Set<string>();
    collectExistingFieldMarkIds(nfcContent, markedIds);
    const hasMatchingTemplateMarks = existingFields.some((f) => markedIds.has(f.id));
    if (markedIds.size > 0 && hasMatchingTemplateMarks) {
      const normalizedExisting = existingFields.map((f) => ({
        ...f,
        label: toNfc(f.label),
        value: toNfc(f.value),
      }));
      return {
        content: nfcContent,
        fields: normalizedExisting,
        countsByFieldId: countFieldOccurrences(nfcContent, normalizedExisting),
      };
    }
  }

  const store: DetectedStore = {
    byRole: new Map(),
    all: [],
    surfaceNames: new Map(),
    amountValues: new Map(),
    dateIsos: new Map(),
    noticePhrases: new Map(),
    addressPhrases: new Map(),
  };

  // Pass 1: Scan document structure to discover fields and canonical values
  const scanNode = (node: TiptapJSON): void => {
    if (node.type === 'paragraph' || node.type === 'heading') {
      scanUnitForFields(extractInlineText(node.content), store);
      return;
    }
    if (node.type === 'table') {
      const rows = Array.isArray(node.content) ? node.content : [];
      for (const row of rows) {
        if (row.type !== 'tableRow') continue;
        const cells = Array.isArray(row.content) ? row.content : [];
        if (cells.length >= 2) {
          const labelText = extractDocText(cells[0]).trim();
          for (let cIdx = 1; cIdx < cells.length; cIdx += 1) {
            scanUnitForFields(extractDocText(cells[cIdx]), store, labelText);
          }
        } else {
          for (const cell of cells) {
            scanUnitForFields(extractDocText(cell), store);
          }
        }
      }
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        scanNode(child);
      }
    }
  };
  scanNode(nfcContent);

  // Pass 2: Wrap occurrences with `field` marks across paragraphs, headings, clauses, and tables
  const wrapNode = (node: TiptapJSON, tableLabel?: string): TiptapJSON => {
    if (node.type === 'paragraph' || node.type === 'heading') {
      const wrapped = applySpansToInlineNodes(node.content, (fullText) =>
        collectContextSpansForText(fullText, store, tableLabel)
      );
      return {
        ...node,
        ...(wrapped.nodes ? { content: wrapped.nodes } : {}),
      };
    }

    if (node.type === 'table') {
      const rows = Array.isArray(node.content) ? node.content : [];
      return {
        ...node,
        content: rows.map((row) => {
          if (row.type !== 'tableRow') return wrapNode(row);
          const cells = Array.isArray(row.content) ? row.content : [];
          const rowLabel = cells.length >= 2 ? extractDocText(cells[0]).trim() : undefined;
          return {
            ...row,
            content: cells.map((cell, cIdx) =>
              wrapNode(cell, cIdx >= 1 ? rowLabel : undefined)
            ),
          };
        }),
      };
    }

    if (Array.isArray(node.content)) {
      return {
        ...node,
        content: node.content.map((child) => wrapNode(child, tableLabel)),
      };
    }

    return node;
  };

  const markedContent = wrapNode(nfcContent);
  const countsByFieldId = countFieldOccurrences(markedContent, store.all);

  return {
    content: markedContent,
    fields: store.all,
    countsByFieldId,
  };
}

function normalizeFieldValueForSave(field: Field): string {
  const trimmed = toNfc(field.value).trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (field.kind === 'amount') {
    const parsed = parseAmountValue(trimmed);
    if (parsed !== null) {
      return String(Math.trunc(parsed) === parsed ? Math.trunc(parsed) : parsed);
    }
  }
  if (field.kind === 'date') {
    const iso = toIsoDateString(trimmed);
    if (iso) {
      return iso;
    }
  }
  if (field.kind === 'percent') {
    const stripped = toLatinDigits(trimmed).replace(/%/g, '').trim();
    if (/^\d+(?:\.\d+)?$/.test(stripped)) {
      return stripped;
    }
  }
  return trimmed;
}

function isSignatureRoleInNode(role: FieldRole, partyCount: number): boolean {
  if ((role === 'owner' || role === 'seller') && partyCount >= 1) {
    return true;
  }
  if ((role === 'tenant' || role === 'buyer') && partyCount >= 2) {
    return true;
  }
  return role === 'witness1' || role === 'witness2';
}

/**
 * Applies field value edits to every matching `field` mark (`value`, `words`, `date_long`)
 * in `content`, preserving existing date/amount-words style cues, normalizing canonical values,
 * marking updated fields `confirmed: true`, and returning exact `updatedPlaces`.
 */
export function applyFieldUpdates(
  content: TiptapJSON,
  nextFields: Field[],
  changedFieldIds: string[],
  docLang: Lang
): ApplyFieldUpdatesResult {
  const changedSet = new Set(changedFieldIds);
  const normalizedFields: Field[] = nextFields.map((field) => {
    const normalizedValue = normalizeFieldValueForSave(field);
    return {
      ...field,
      label: toNfc(field.label),
      value: normalizedValue,
      confirmed: changedSet.has(field.id) ? true : field.confirmed,
    };
  });

  const fieldMap = new Map<string, Field>(normalizedFields.map((f) => [f.id, f]));
  const effectiveLang: Lang =
    docLang || detectLanguage(extractDocText(content));
  let updatedPlaces = 0;

  const visit = (node: TiptapJSON): TiptapJSON => {
    if (node.type === 'signatureBlock') {
      const rawParties = node.attrs?.parties;
      const partyCount =
        Array.isArray(rawParties) && rawParties.length > 0 ? rawParties.length : 2;
      for (const fId of changedSet) {
        const f = fieldMap.get(fId);
        if (f && isSignatureRoleInNode(f.role, partyCount)) {
          updatedPlaces += 1;
        }
      }
      return deepClone(node);
    }

    if (node.type === 'text' && Array.isArray(node.marks)) {
      const fieldMark = node.marks.find((m) => m.type === 'field');
      const fieldId =
        fieldMark && typeof fieldMark.attrs?.fieldId === 'string'
          ? fieldMark.attrs.fieldId
          : '';
      if (fieldMark && fieldId && changedSet.has(fieldId)) {
        const field = fieldMap.get(fieldId);
        if (field) {
          const rawDisplay = fieldMark.attrs?.display;
          const display: FieldDisplay =
            rawDisplay === 'words' || rawDisplay === 'date_long' ? rawDisplay : 'value';
          const existingText = toNfc(node.text ?? '');
          let nextText: string;

          if (field.value.length === 0) {
            nextText = '________';
          } else if (display === 'words') {
            nextText = AMOUNT_WORDS_HINT_RE.test(existingText)
              ? formatAmountWordsWithStyle(field.value, existingText, effectiveLang)
              : numberToIndianWords(field.value, effectiveLang, { includeCurrency: true });
          } else if (display === 'date_long') {
            nextText = formatAgreementDate(field.value, 'date_long', effectiveLang);
          } else if (field.kind === 'amount') {
            nextText = formatIndianAmount(field.value) || field.value;
          } else if (field.kind === 'date') {
            nextText = formatAgreementDate(field.value, existingText, effectiveLang);
          } else {
            nextText = field.value;
          }

          if (display !== 'words') {
            updatedPlaces += 1;
          }

          return {
            ...node,
            text: toNfc(nextText),
            marks: node.marks.map((m) => ({
              ...m,
              ...(m.attrs ? { attrs: { ...m.attrs } } : {}),
            })),
          };
        }
      }
    }

    const cloned: TiptapJSON = { ...node };
    if (node.attrs) {
      cloned.attrs = { ...node.attrs };
    }
    if (Array.isArray(node.marks)) {
      cloned.marks = node.marks.map((m) => ({
        ...m,
        ...(m.attrs ? { attrs: { ...m.attrs } } : {}),
      }));
    }
    if (Array.isArray(node.content)) {
      cloned.content = node.content.map((child) => visit(child));
    }
    return cloned;
  };

  const updatedContent = visit(normalizeNodeTextNfc(content));

  return {
    content: updatedContent,
    fields: normalizedFields,
    updatedPlaces,
  };
}

/**
 * Wraps a user-selected phrase in the document as a `field` mark and adds/updates the
 * corresponding `Field` in `fields`.
 */
export function markSelectedTextAsField(
  content: TiptapJSON,
  fields: Field[],
  input: MarkSelectedTextInput
): MarkSelectedTextResult {
  const nfcContent = normalizeNodeTextNfc(content);
  const rawPhrase = toNfc(input.phrase).trim();
  const markAll = input.markAllOccurrences ?? true;

  let targetPhrase = rawPhrase;
  let canonicalValue = rawPhrase;
  if (input.kind === 'amount') {
    const parsed = parseAmountValue(rawPhrase);
    if (parsed !== null) {
      canonicalValue = String(Math.trunc(parsed) === parsed ? Math.trunc(parsed) : parsed);
      const numericMatch = /([0-9\u0966-\u096F][0-9\u0966-\u096F,]*(?:\.[0-9\u0966-\u096F]+)?)/.exec(
        rawPhrase
      );
      if (numericMatch) {
        targetPhrase = numericMatch[1];
      }
    }
  } else if (input.kind === 'date') {
    const iso = toIsoDateString(rawPhrase);
    if (iso) {
      canonicalValue = iso;
    }
  } else if (input.kind === 'percent') {
    const stripped = toLatinDigits(rawPhrase).replace(/%/g, '').trim();
    if (/^\d+(?:\.\d+)?$/.test(stripped)) {
      canonicalValue = stripped;
      targetPhrase = rawPhrase.replace(/%$/, '').trim();
    }
  }

  const existingIndex =
    input.role !== 'custom'
      ? fields.findIndex((f) => f.role === input.role && f.value.trim().length === 0)
      : -1;

  let targetField: Field;
  let nextFields: Field[];
  if (existingIndex >= 0) {
    targetField = {
      ...fields[existingIndex],
      label: toNfc(input.label),
      kind: input.kind,
      value: toNfc(canonicalValue),
      confirmed: true,
    };
    nextFields = fields.map((f, idx) => (idx === existingIndex ? targetField : { ...f }));
  } else {
    const baseId = input.role === 'custom' ? `f_custom_${nanoid(6)}` : `${ROLE_META[input.role].idPrefix}_${nanoid(4)}`;
    targetField = {
      id: baseId,
      role: input.role,
      label: toNfc(input.label),
      kind: input.kind,
      value: toNfc(canonicalValue),
      confirmed: true,
    };
    nextFields = [...fields.map((f) => ({ ...f })), targetField];
  }

  if (targetPhrase.length === 0) {
    return {
      content: nfcContent,
      fields: nextFields,
      field: targetField,
      placesMarked: 0,
    };
  }

  let placesMarked = 0;
  const requireBoundary = input.kind === 'name' || input.kind === 'duration';

  const walk = (node: TiptapJSON): TiptapJSON => {
    if (!markAll && placesMarked > 0) {
      return node;
    }
    if (node.type === 'paragraph' || node.type === 'heading') {
      const wrapped = applySpansToInlineNodes(node.content, (fullText) => {
        const found = findAllPhraseSpans(
          fullText,
          targetPhrase,
          targetField.id,
          'value',
          requireBoundary
        );
        if (!markAll && found.length > 0) {
          return [found[0]];
        }
        return found;
      });
      placesMarked += wrapped.appliedCount;
      return {
        ...node,
        ...(wrapped.nodes ? { content: wrapped.nodes } : {}),
      };
    }

    if (Array.isArray(node.content)) {
      return {
        ...node,
        content: node.content.map((child) => walk(child)),
      };
    }

    return node;
  };

  const nextContent = walk(nfcContent);

  return {
    content: nextContent,
    fields: nextFields,
    field: targetField,
    placesMarked,
  };
}

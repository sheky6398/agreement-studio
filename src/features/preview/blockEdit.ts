import { toNfc } from '../../lib/normalize';
import type { Field, TiptapJSON } from '../../model/types';

export interface PreviewBlockInfo {
  blockId: string;
  nodeIndex: number;
  kind: 'heading' | 'paragraph' | 'clause' | 'table' | 'signatureBlock';
  clauseId?: string;
  clauseNumber?: number;
  plainText: string;
  fieldIds: string[];
  canInlineEdit: boolean;
}

const SIGNATURE_PARTY_ROLES = new Set<string>([
  'owner',
  'seller',
  'tenant',
  'buyer',
  'witness1',
  'witness2',
]);

function cloneDoc(content: TiptapJSON): TiptapJSON {
  return JSON.parse(JSON.stringify(content)) as TiptapJSON;
}

function stripTableChunkSuffix(blockId: string): string {
  return blockId.replace(/__part_\d+$/, '');
}

function collectNodeText(node: TiptapJSON): string {
  if (node.type === 'text') {
    return toNfc(node.text ?? '');
  }
  if (node.type === 'hardBreak') {
    return '\n';
  }
  const children = Array.isArray(node.content) ? node.content : [];
  if (node.type === 'clause') {
    return children.map((child) => collectNodeText(child)).join('\n');
  }
  return children.map((child) => collectNodeText(child)).join('');
}

function collectFieldIds(node: TiptapJSON): string[] {
  const seen = new Set<string>();
  const visit = (current: TiptapJSON): void => {
    if (Array.isArray(current.marks)) {
      for (const mark of current.marks) {
        if (mark.type === 'field' && typeof mark.attrs?.fieldId === 'string') {
          const fieldId = mark.attrs.fieldId;
          if (fieldId.length > 0) {
            seen.add(fieldId);
          }
        }
      }
    }
    if (Array.isArray(current.content)) {
      for (const child of current.content) {
        visit(child);
      }
    }
  };
  visit(node);
  return Array.from(seen);
}

function resolveTopNodes(content: TiptapJSON): TiptapJSON[] {
  if (content.type === 'doc') {
    return Array.isArray(content.content) ? content.content : [];
  }
  return [content];
}

function findNodeMatchByBlockId(
  content: TiptapJSON,
  rawBlockId: string
): { node: TiptapJSON; nodeIndex: number; clauseId?: string; clauseNumber?: number } | null {
  const targetId = stripTableChunkSuffix(rawBlockId);
  const topNodes = resolveTopNodes(content);
  let clauseCounter = 0;

  for (let i = 0; i < topNodes.length; i++) {
    const node = topNodes[i];
    const baseId = `block-${i + 1}`;
    if (node.type === 'clause') {
      clauseCounter += 1;
      const clauseId =
        typeof node.attrs?.id === 'string' && node.attrs.id.length > 0
          ? node.attrs.id
          : `clause-${clauseCounter}`;
      if (clauseId === targetId || baseId === targetId) {
        return { node, nodeIndex: i, clauseId, clauseNumber: clauseCounter };
      }
    } else if (baseId === targetId) {
      return { node, nodeIndex: i };
    }
  }
  return null;
}

function resolveKind(nodeType: string): PreviewBlockInfo['kind'] {
  switch (nodeType) {
    case 'heading':
    case 'clause':
    case 'table':
    case 'signatureBlock':
      return nodeType;
    default:
      return 'paragraph';
  }
}

/**
 * Resolves metadata, plain text, and linked field IDs for a clicked preview block.
 */
export function resolvePreviewBlockInfo(
  content: TiptapJSON,
  blockId: string,
  fields: Field[]
): PreviewBlockInfo | null {
  const match = findNodeMatchByBlockId(content, blockId);
  if (!match) {
    return null;
  }

  const kind = resolveKind(match.node.type);
  const validFieldIds = new Set(fields.map((f) => f.id));
  const fieldIds = collectFieldIds(match.node).filter((fid) => validFieldIds.has(fid));

  if (kind === 'signatureBlock') {
    for (const field of fields) {
      if (SIGNATURE_PARTY_ROLES.has(field.role) && !fieldIds.includes(field.id)) {
        fieldIds.push(field.id);
      }
    }
  }

  const plainText = collectNodeText(match.node).trim();
  const canInlineEdit =
    match.node.type === 'paragraph' ||
    match.node.type === 'heading' ||
    match.node.type === 'clause';

  return {
    blockId,
    nodeIndex: match.nodeIndex,
    kind,
    ...(match.clauseId ? { clauseId: match.clauseId } : {}),
    ...(match.clauseNumber !== undefined ? { clauseNumber: match.clauseNumber } : {}),
    plainText,
    fieldIds,
    canInlineEdit,
  };
}

/**
 * Updates the text of an editable block (heading, paragraph, or clause) in TiptapJSON
 * without mutating the input document or losing clause/heading attributes.
 */
export function updatePreviewBlockText(
  content: TiptapJSON,
  blockId: string,
  nextTextRaw: string
): TiptapJSON | null {
  const match = findNodeMatchByBlockId(content, blockId);
  if (!match) {
    return null;
  }

  const normalizedText = toNfc(nextTextRaw).trim();
  const nextDoc = cloneDoc(content);
  const topNodes = resolveTopNodes(nextDoc);
  const targetNode = topNodes[match.nodeIndex];
  if (!targetNode) {
    return null;
  }

  if (targetNode.type === 'clause') {
    const lines = normalizedText.length > 0 ? normalizedText.split(/\r?\n/) : [''];
    const firstAttrs = Array.isArray(targetNode.content) ? targetNode.content[0]?.attrs : undefined;
    targetNode.content = lines.map((line, idx) => ({
      type: 'paragraph',
      ...(idx === 0 && firstAttrs ? { attrs: { ...firstAttrs } } : {}),
      content: line.length > 0 ? [{ type: 'text', text: line }] : [],
    }));
    return nextDoc;
  }

  if (targetNode.type === 'paragraph' || targetNode.type === 'heading') {
    targetNode.content = normalizedText.length > 0 ? [{ type: 'text', text: normalizedText }] : [];
    return nextDoc;
  }

  return null;
}

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { mergeAttributes, Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type ReactNodeViewProps } from '@tiptap/react';
import { useTranslation } from '../../i18n';
import { toNfc } from '../../lib/normalize';
import { containsDevanagari } from '../../lib/transliterate';

const DEFAULT_PARTIES = ['मकान मालिक के हस्ताक्षर', 'किरायेदार के हस्ताक्षर'];

function extractParties(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return DEFAULT_PARTIES.map((p) => toNfc(p));
  }
  const normalized = raw
    .map((item) => toNfc(String(item)).trim())
    .filter((item) => item.length > 0);
  return normalized.length > 0 ? normalized : DEFAULT_PARTIES.map((p) => toNfc(p));
}

function sameStringArray(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, idx) => item === b[idx]);
}

const SignatureBlockView: React.FC<ReactNodeViewProps> = ({
  node,
  selected,
  editor,
  updateAttributes,
}) => {
  const { t } = useTranslation();
  const parties = useMemo(() => extractParties(node.attrs.parties), [node.attrs.parties]);
  const [draftParties, setDraftParties] = useState<string[]>(parties);
  const focusedIdxRef = useRef<number | null>(null);
  const fallbackPartiesRef = useRef<string[]>(parties);

  const partiesKey = parties.join('\u0000');

  useEffect(() => {
    fallbackPartiesRef.current = parties;
    if (focusedIdxRef.current === null) {
      setDraftParties(parties);
    }
  }, [partiesKey, parties]);

  const activeLabels = focusedIdxRef.current !== null ? draftParties : parties;
  const isHindi = activeLabels.some((party) => containsDevanagari(party));
  const witnessPrefix = isHindi ? toNfc('साक्षी') : t('editor.witnessLabel');

  const handlePartyChange = (idx: number, rawValue: string) => {
    const nextValue = toNfc(rawValue);
    const nextDraft = [...draftParties];
    nextDraft[idx] = nextValue;
    setDraftParties(nextDraft);

    if (nextValue.trim().length > 0) {
      const nextCommitted = nextDraft.map((item, itemIdx) => {
        const trimmed = toNfc(item).trim();
        return trimmed.length > 0
          ? trimmed
          : fallbackPartiesRef.current[itemIdx] ?? DEFAULT_PARTIES[itemIdx] ?? '';
      });
      if (!sameStringArray(nextCommitted, parties)) {
        updateAttributes({ parties: nextCommitted });
      }
    }
  };

  const handlePartyBlur = (idx: number) => {
    focusedIdxRef.current = null;
    const nextCommitted = draftParties.map((item, itemIdx) => {
      const trimmed = toNfc(item).trim();
      return trimmed.length > 0
        ? trimmed
        : fallbackPartiesRef.current[itemIdx] ?? DEFAULT_PARTIES[itemIdx] ?? '';
    });
    setDraftParties(nextCommitted);
    if (!sameStringArray(nextCommitted, parties)) {
      updateAttributes({ parties: nextCommitted });
    }
    if (nextCommitted[idx]) {
      fallbackPartiesRef.current = nextCommitted;
    }
  };

  return (
    <NodeViewWrapper
      className={`as-editor-signature${selected ? ' is-selected' : ''}`}
      data-type="signature-block"
      contentEditable={false}
      lang={isHindi ? 'hi' : 'en'}
      aria-label={t('editor.signatureTitle')}
    >
      <div className="as-editor-signature__header">{t('editor.signatureTitle')}</div>
      <div className="as-editor-signature__grid">
        {draftParties.map((party, idx) => (
          <div key={idx} className="as-editor-signature__party">
            <div className="as-editor-signature__line" aria-hidden="true" />
            <input
              type="text"
              className="as-editor-signature__label-input"
              value={party}
              readOnly={!editor.isEditable}
              aria-label={t('editor.signaturePartyAria', { index: idx + 1 })}
              lang={containsDevanagari(party) || isHindi ? 'hi' : 'en'}
              onFocus={() => {
                focusedIdxRef.current = idx;
              }}
              onChange={(e) => handlePartyChange(idx, e.target.value)}
              onBlur={() => handlePartyBlur(idx)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
            />
          </div>
        ))}
      </div>
      <div className="as-editor-signature__witnesses">
        <div className="as-editor-signature__witness">
          <span>{`${witnessPrefix} 1:`}</span>
          <span className="as-editor-signature__blank" aria-hidden="true">
            ________________
          </span>
        </div>
        <div className="as-editor-signature__witness">
          <span>{`${witnessPrefix} 2:`}</span>
          <span className="as-editor-signature__blank" aria-hidden="true">
            ________________
          </span>
        </div>
      </div>
    </NodeViewWrapper>
  );
};

export const SignatureBlockNode = Node.create({
  name: 'signatureBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,

  addAttributes() {
    return {
      parties: {
        default: DEFAULT_PARTIES,
        parseHTML: (element: HTMLElement) => {
          const raw = element.getAttribute('data-parties');
          if (!raw) {
            return DEFAULT_PARTIES;
          }
          try {
            const parsed: unknown = JSON.parse(raw);
            return extractParties(parsed);
          } catch {
            return DEFAULT_PARTIES;
          }
        },
        renderHTML: (attributes: Record<string, unknown>) => ({
          'data-parties': JSON.stringify(extractParties(attributes.parties)),
        }),
      },
    };
  },

  parseHTML() {
    return [
      { tag: 'div[data-type="signature-block"]' },
      { tag: 'div.as-signature-block' },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(HTMLAttributes, {
        'data-type': 'signature-block',
        class: 'as-signature-block',
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(SignatureBlockView, {
      stopEvent: ({ event }) => {
        const target = event.target;
        return target instanceof HTMLElement && Boolean(target.closest('input, textarea'));
      },
    });
  },
});

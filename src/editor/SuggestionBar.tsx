import React from 'react';
import { useTranslation } from '../i18n';

export interface SuggestionBarProps {
  visible: boolean;
  romanBuffer: string;
  candidates: string[];
  onPickCandidate: (candidate: string) => void;
  isFocused?: boolean;
}

export const SuggestionBar: React.FC<SuggestionBarProps> = ({
  visible,
  romanBuffer,
  candidates,
  onPickCandidate,
  isFocused = false,
}) => {
  const { t } = useTranslation();

  if (!visible) {
    return null;
  }

  const trimmed = romanBuffer.trim();
  const topCandidates = candidates.slice(0, 3);

  if (trimmed.length === 0) {
    if (!isFocused) {
      return null;
    }
    return (
      <div
        className="as-suggestion-bar as-suggestion-bar--hint"
        role="status"
        aria-label={t('editor.suggestionsLabel')}
      >
        <span className="as-suggestion-hint-text">{t('editor.romanTypingHint')}</span>
      </div>
    );
  }

  return (
    <div
      className="as-suggestion-bar"
      role="region"
      aria-label={t('editor.suggestionsLabel')}
    >
      <span className="as-suggestion-roman" title={trimmed}>
        {trimmed}
      </span>
      <div className="as-suggestion-chips">
        {topCandidates.map((candidate, index) => (
          <button
            key={`${candidate}-${index}`}
            type="button"
            lang="hi"
            className={`as-suggestion-chip${index === 0 ? ' is-primary' : ''}`}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onPickCandidate(candidate)}
          >
            {candidate}
          </button>
        ))}
      </div>
    </div>
  );
};

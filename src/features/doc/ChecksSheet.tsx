import React from 'react';
import { AlertTriangle, ArrowUpRight, CheckCircle2, XCircle } from 'lucide-react';
import { useTranslation, type TranslationKey } from '../../i18n';
import type { CheckIssue, CheckItemResult, DocumentChecksSummary } from '../../lib';
import { Button, Pill, Sheet } from '../../ui';

export interface ChecksSheetProps {
  open: boolean;
  onClose: () => void;
  summary: DocumentChecksSummary;
  onJumpToIssue: (issue: CheckIssue) => void;
  canOverrideGenerate?: boolean;
  onGenerateAnyway?: () => void;
}

function renderStatusIcon(status: CheckItemResult['status']): React.ReactNode {
  switch (status) {
    case 'pass':
      return <CheckCircle2 size={20} strokeWidth={2.2} aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle size={20} strokeWidth={2.2} aria-hidden="true" />;
    case 'error':
      return <XCircle size={20} strokeWidth={2.2} aria-hidden="true" />;
  }
}

export const ChecksSheet: React.FC<ChecksSheetProps> = ({
  open,
  onClose,
  summary,
  onJumpToIssue,
  canOverrideGenerate = false,
  onGenerateAnyway,
}) => {
  const { t } = useTranslation();

  const handleIssueClick = (issue: CheckIssue): void => {
    onClose();
    onJumpToIssue(issue);
  };

  const showOverrideFooter =
    Boolean(canOverrideGenerate) && summary.errorCount > 0 && Boolean(onGenerateAnyway);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('checks.sheetTitle')}
      footer={
        showOverrideFooter ? (
          <div className="as-checks-override-footer">
            <Button variant="primary" size="md" onClick={onClose}>
              {t('checks.fixIssues')}
            </Button>
            <Button
              variant="outline"
              size="md"
              onClick={() => {
                onClose();
                onGenerateAnyway?.();
              }}
            >
              {t('checks.generateAnyway')}
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="as-checks-sheet">
        {showOverrideFooter ? (
          <p className="as-checks-gate-hint">{t('checks.errorGateDesc')}</p>
        ) : null}
        <div
          className={`as-banner ${
            summary.allPassed
              ? 'as-banner--info'
              : summary.errorCount > 0
                ? 'as-banner--danger'
                : 'as-banner--warning'
          }`}
          role="status"
        >
          <span className="as-banner__icon" aria-hidden="true">
            {summary.allPassed ? (
              <CheckCircle2 size={20} strokeWidth={2.2} />
            ) : summary.errorCount > 0 ? (
              <XCircle size={20} strokeWidth={2.2} />
            ) : (
              <AlertTriangle size={20} strokeWidth={2.2} />
            )}
          </span>
          <div className="as-banner__body">
            <p className="as-banner__title">
              {summary.allPassed
                ? t('checks.allPassedChip')
                : summary.errorCount + summary.warningCount === 1
                  ? t('checks.issueOneChip')
                  : t('checks.issuesManyChip', {
                      count: summary.errorCount + summary.warningCount,
                    })}
            </p>
            <p className="as-banner__desc tabular-nums">
              {summary.allPassed
                ? t('checks.summaryAllPassed')
                : t('checks.summaryIssues', {
                    errors: summary.errorCount,
                    warnings: summary.warningCount,
                  })}
            </p>
          </div>
        </div>

        <ul className="as-checks-list">
          {summary.items.map((item) => {
            const titleText = t(item.titleKey as TranslationKey);
            return (
              <li
                key={item.rule}
                className={`as-checks-item as-checks-item--${item.status}`}
                data-rule={item.rule}
                data-status={item.status}
              >
                <div className="as-checks-item__head">
                  <span className={`as-checks-item__icon as-checks-item__icon--${item.status}`}>
                    {renderStatusIcon(item.status)}
                  </span>
                  <div className="as-checks-item__text">
                    <div className="as-checks-item__title-row">
                      <span className="as-checks-item__title">{titleText}</span>
                      {item.issues.length > 0 ? (
                        <Pill
                          tone={item.status === 'error' ? 'danger' : 'warning'}
                          size="sm"
                          className="tabular-nums"
                        >
                          {item.issues.length}
                        </Pill>
                      ) : null}
                    </div>
                    <p className="as-checks-item__summary">{item.summary}</p>
                  </div>
                </div>

                {item.issues.length > 0 ? (
                  <div className="as-checks-issues">
                    {item.issues.map((issue) => (
                      <button
                        key={issue.id}
                        type="button"
                        className="as-checks-issue-btn"
                        onClick={() => handleIssueClick(issue)}
                      >
                        <span className="as-checks-issue-btn__text">{issue.message}</span>
                        <span className="as-checks-issue-btn__jump">
                          <span>{t('checks.jumpToFix')}</span>
                          <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>
    </Sheet>
  );
};

export default ChecksSheet;

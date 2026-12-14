import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Download,
  FilePlus2,
  FileText,
  LayoutTemplate,
  Search,
  Smartphone,
  Upload,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import {
  getDocCounts,
  listDocs,
  listTemplates,
  type DocCounts,
} from '../../db';
import { useTranslation, type TranslationKey } from '../../i18n';
import { formatRelativeTime } from '../../lib';
import type { AgreementDoc, DocStatus, DocType, Lang, Template, TiptapJSON } from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import {
  AppLogo,
  Button,
  Card,
  EmptyState,
  ListRow,
  Modal,
  Pill,
  Sheet,
  SkeletonCard,
  TextField,
} from '../../ui';
import {
  exportBackupArchive,
  shareOrDownloadBackup,
  shouldShowBackupReminder,
} from '../backup';
import { NewFromTemplateSheet } from '../templates';
import { UploadSheet } from '../upload';

function getGreetingKey(hour: number): TranslationKey {
  if (hour < 12) {
    return 'dashboard.greetingMorning';
  }
  if (hour < 17) {
    return 'dashboard.greetingAfternoon';
  }
  return 'dashboard.greetingEvening';
}

function getDocTypeLabel(
  type: DocType,
  t: (key: TranslationKey) => string
): string {
  switch (type) {
    case 'rent':
      return t('docType.rent');
    case 'sale':
      return t('docType.sale');
    case 'leave_licence':
      return t('docType.leave_licence');
    case 'other':
    default:
      return t('docType.other');
  }
}

function getLangLabel(lang: Lang, t: (key: TranslationKey) => string): string {
  switch (lang) {
    case 'hi':
      return t('common.hindi');
    case 'en':
      return t('common.english');
    case 'mixed':
    default:
      return t('common.mixed');
  }
}

function countClauses(content: TiptapJSON): number {
  const nodes = Array.isArray(content.content) ? content.content : [];
  let count = 0;
  for (const node of nodes) {
    if (node.type === 'clause') {
      count += 1;
    }
  }
  return count;
}

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { t, lang } = useTranslation();

  const settings = useAppStore((state) => state.settings);
  const installPrompt = useAppStore((state) => state.installPrompt);
  const setInstallPrompt = useAppStore((state) => state.setInstallPrompt);
  const addToast = useAppStore((state) => state.addToast);

  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusTab, setStatusTab] = useState<DocStatus>('draft');
  const [recentDocs, setRecentDocs] = useState<AgreementDoc[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [counts, setCounts] = useState<DocCounts>({
    total: 0,
    drafts: 0,
    completed: 0,
    templates: 0,
  });
  const [allDocs, setAllDocs] = useState<AgreementDoc[]>([]);
  const [backingUp, setBackingUp] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  const [templatePickerOpen, setTemplatePickerOpen] = useState<boolean>(false);
  const [uploadSheetOpen, setUploadSheetOpen] = useState<boolean>(false);
  const [iphoneGuideOpen, setIphoneGuideOpen] = useState<boolean>(false);

  const [selectedTemplate, setSelectedTemplate] = useState<Template | null>(null);

  const loadMeta = useCallback(async (): Promise<void> => {
    const [nextCounts, nextTemplates, loadedDocs] = await Promise.all([
      getDocCounts(),
      listTemplates(),
      listDocs(),
    ]);
    setCounts(nextCounts);
    setTemplates(nextTemplates);
    setAllDocs(loadedDocs);
  }, []);

  const loadRecentDocs = useCallback(async (): Promise<void> => {
    const trimmed = searchQuery.trim();
    const matched = await listDocs({
      query: trimmed,
      status: trimmed.length > 0 ? 'all' : statusTab,
      type: 'all',
    });
    setRecentDocs(matched.slice(0, 5));
  }, [searchQuery, statusTab]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        await Promise.all([loadMeta(), loadRecentDocs()]);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [loadMeta, loadRecentDocs]);

  const greetingText = useMemo(() => {
    const hour = new Date().getHours();
    return t(getGreetingKey(hour));
  }, [t]);

  const updateAppSettings = useAppStore((state) => state.updateAppSettings);
  const showBackupBanner = useMemo(
    () => shouldShowBackupReminder(allDocs, settings),
    [allDocs, settings]
  );

  const handleQuickBackup = async (): Promise<void> => {
    if (backingUp) {
      return;
    }
    setBackingUp(true);
    try {
      const archive = await exportBackupArchive();
      const outcome = await shareOrDownloadBackup(
        archive,
        t('backup.shareTitle'),
        t('backup.shareText')
      );
      if (outcome !== 'cancelled') {
        await updateAppSettings({ lastBackupAt: Date.now() });
        addToast({
          id: 'backup-exported',
          message: t('backup.exportedToast', { fileName: archive.fileName }),
          tone: 'success',
        });
      }
    } catch {
      navigate('/settings');
    } finally {
      setBackingUp(false);
    }
  };

  const openNewFromTemplate = (tpl: Template): void => {
    setTemplatePickerOpen(false);
    setSelectedTemplate(tpl);
  };

  const handleInstallApp = async (): Promise<void> => {
    if (!installPrompt) {
      return;
    }
    try {
      await installPrompt.prompt();
      const result = await installPrompt.userChoice;
      if (result.outcome === 'accepted') {
        setInstallPrompt(null);
      }
    } catch {
      setInstallPrompt(null);
    }
  };

  const isSearching = searchQuery.trim().length > 0;

  return (
    <div className="as-page">
      <header className="as-dash-header">
        <AppLogo size={40} decorative={false} />
        <div className="as-dash-header__text">
          <h1 className="as-dash-header__title">{t('app.name')}</h1>
          <div className="as-dash-header__meta">
            <span className="as-dash-header__greeting">{greetingText}</span>
            <span aria-hidden="true">·</span>
            <span>{t('app.tagline')}</span>
          </div>
        </div>
      </header>

      <TextField
        type="search"
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder={t('dashboard.searchPlaceholder')}
        leadingIcon={<Search size={18} strokeWidth={2} />}
        clearable
        inputProps={{ 'aria-label': t('dashboard.searchPlaceholder') }}
      />

      {showBackupBanner ? (
        <div className="as-banner as-banner--warning" role="region" aria-label={t('dashboard.backupBannerTitle')}>
          <span className="as-banner__icon" aria-hidden="true">
            <AlertTriangle size={20} strokeWidth={2} />
          </span>
          <div className="as-banner__body">
            <p className="as-banner__title">{t('dashboard.backupBannerTitle')}</p>
            <p className="as-banner__desc">{t('dashboard.backupBannerDesc')}</p>
            <div className="as-banner__actions">
              <Button
                variant="outline"
                size="sm"
                loading={backingUp}
                onClick={() => void handleQuickBackup()}
              >
                {t('dashboard.backupBannerAction')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {installPrompt ? (
        <div className="as-banner as-banner--primary" role="region" aria-label={t('dashboard.installBannerTitle')}>
          <span className="as-banner__icon" aria-hidden="true">
            <Download size={20} strokeWidth={2} />
          </span>
          <div className="as-banner__body">
            <p className="as-banner__title">{t('dashboard.installBannerTitle')}</p>
            <p className="as-banner__desc">{t('dashboard.installBannerDesc')}</p>
            <div className="as-banner__actions">
              <Button variant="primary" size="sm" onClick={() => void handleInstallApp()}>
                {t('dashboard.installAction')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Smartphone size={16} />}
                onClick={() => setIphoneGuideOpen(true)}
              >
                {t('dashboard.howToInstall')}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <section className="as-action-grid" aria-label={t('dashboard.greeting')}>
        <button
          type="button"
          className="as-action-card as-action-card--primary"
          onClick={() => setTemplatePickerOpen(true)}
        >
          <span className="as-action-card__icon" aria-hidden="true">
            <FilePlus2 size={22} strokeWidth={2} />
          </span>
          <span className="as-action-card__title">{t('dashboard.createNew')}</span>
          <span className="as-action-card__desc">{t('dashboard.createNewDesc')}</span>
        </button>

        <button
          type="button"
          className="as-action-card"
          onClick={() => setUploadSheetOpen(true)}
        >
          <span className="as-action-card__icon" aria-hidden="true">
            <Upload size={22} strokeWidth={2} />
          </span>
          <span className="as-action-card__title">{t('dashboard.uploadExisting')}</span>
          <span className="as-action-card__desc">{t('dashboard.uploadExistingDesc')}</span>
        </button>
      </section>

      <section className="as-stats-grid" aria-label={t('dashboard.recentDocuments')}>
        <button
          type="button"
          className="as-stat-tile"
          onClick={() => navigate('/documents?status=draft')}
        >
          <span className="as-stat-tile__value tabular-nums">{counts.drafts}</span>
          <span className="as-stat-tile__label">{t('dashboard.statsDrafts')}</span>
        </button>

        <button
          type="button"
          className="as-stat-tile"
          onClick={() => navigate('/documents?status=completed')}
        >
          <span className="as-stat-tile__value tabular-nums">{counts.completed}</span>
          <span className="as-stat-tile__label">{t('dashboard.statsCompleted')}</span>
        </button>

        <button
          type="button"
          className="as-stat-tile"
          onClick={() => navigate('/templates')}
        >
          <span className="as-stat-tile__value tabular-nums">{counts.templates}</span>
          <span className="as-stat-tile__label">{t('dashboard.statsTemplates')}</span>
        </button>
      </section>

      <section className="as-section" aria-labelledby="dash-recent-heading">
        <div className="as-section-head">
          <h2 id="dash-recent-heading" className="as-section-head__title">
            {t('dashboard.recentDocuments')}
          </h2>
          <button
            type="button"
            className="as-section-head__link"
            onClick={() => navigate('/documents')}
          >
            <span>{t('dashboard.viewAll')}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        {!isSearching ? (
          <div className="as-segmented" role="group" aria-label={t('dashboard.recentDocuments')}>
            <button
              type="button"
              className={`as-segmented__btn${statusTab === 'draft' ? ' as-segmented__btn--active' : ''}`}
              aria-pressed={statusTab === 'draft'}
              onClick={() => setStatusTab('draft')}
            >
              {t('dashboard.filterDrafts')}
            </button>
            <button
              type="button"
              className={`as-segmented__btn${statusTab === 'completed' ? ' as-segmented__btn--active' : ''}`}
              aria-pressed={statusTab === 'completed'}
              onClick={() => setStatusTab('completed')}
            >
              {t('dashboard.filterCompleted')}
            </button>
          </div>
        ) : null}

        {loading ? (
          <SkeletonCard rows={3} />
        ) : recentDocs.length > 0 ? (
          <Card padding="none">
            {recentDocs.map((doc, idx) => (
              <ListRow
                key={doc.id}
                divider={idx < recentDocs.length - 1}
                leading={<FileText size={20} strokeWidth={2} />}
                title={doc.title}
                subtitle={`${getDocTypeLabel(doc.type, t)} · ${formatRelativeTime(doc.updatedAt, lang)}`}
                meta={
                  <Pill tone={doc.status === 'completed' ? 'success' : 'warning'} size="sm" dot>
                    {doc.status === 'completed' ? t('common.completed') : t('common.draft')}
                  </Pill>
                }
                onClick={() => navigate(`/doc/${doc.id}`)}
              />
            ))}
          </Card>
        ) : isSearching ? (
          <Card padding="sm">
            <EmptyState
              icon={<Search size={24} />}
              title={t('documents.filteredEmptyTitle')}
              description={t('documents.filteredEmptyDesc')}
              actionLabel={t('documents.clearFilters')}
              onAction={() => setSearchQuery('')}
            />
          </Card>
        ) : (
          <Card padding="sm">
            <EmptyState
              icon={<FileText size={24} />}
              title={t('dashboard.recentEmptyTitle')}
              description={t('dashboard.recentEmptyDesc')}
              actionLabel={t('dashboard.createNew')}
              onAction={() => setTemplatePickerOpen(true)}
            />
          </Card>
        )}
      </section>

      <section className="as-section" aria-labelledby="dash-templates-heading">
        <div className="as-section-head">
          <h2 id="dash-templates-heading" className="as-section-head__title">
            {t('dashboard.savedTemplates')}
          </h2>
          <button
            type="button"
            className="as-section-head__link"
            onClick={() => navigate('/templates')}
          >
            <span>{t('dashboard.browseTemplates')}</span>
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="as-template-strip" role="list">
          {templates.map((tpl) => {
            const clausesCount = countClauses(tpl.content);
            return (
              <button
                key={tpl.id}
                type="button"
                role="listitem"
                className="as-template-tile"
                onClick={() => openNewFromTemplate(tpl)}
              >
                <div className="as-template-tile__head">
                  <span className="as-template-tile__icon" aria-hidden="true">
                    <LayoutTemplate size={18} strokeWidth={2} />
                  </span>
                  <Pill tone={tpl.builtIn ? 'primary' : 'neutral'} size="sm">
                    {tpl.builtIn ? t('templates.builtInBadge') : t('templates.customBadge')}
                  </Pill>
                </div>
                <div className="as-template-tile__title">{tpl.name}</div>
                <div className="as-template-tile__meta tabular-nums">
                  {getLangLabel(tpl.lang, t)} · {t('templates.clausesCount', { count: clausesCount })}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <Sheet
        open={templatePickerOpen}
        onClose={() => setTemplatePickerOpen(false)}
        title={t('dashboard.createNew')}
      >
        <div className="as-sheet-list">
          <p className="as-sheet-doc-label">{t('templates.subtitle')}</p>
          <Card padding="none">
            {templates.map((tpl, idx) => (
              <ListRow
                key={tpl.id}
                divider={idx < templates.length - 1}
                leading={<LayoutTemplate size={20} strokeWidth={2} />}
                title={tpl.name}
                subtitle={`${getDocTypeLabel(tpl.type, t)} · ${getLangLabel(tpl.lang, t)}`}
                meta={
                  <Pill tone={tpl.builtIn ? 'primary' : 'neutral'} size="sm">
                    {tpl.builtIn ? t('templates.builtInBadge') : t('templates.customBadge')}
                  </Pill>
                }
                onClick={() => openNewFromTemplate(tpl)}
              />
            ))}
          </Card>
        </div>
      </Sheet>

      <UploadSheet open={uploadSheetOpen} onClose={() => setUploadSheetOpen(false)} />

      <NewFromTemplateSheet
        template={selectedTemplate}
        onClose={() => setSelectedTemplate(null)}
        formId="dash-new-from-template-form"
      />

      <Modal
        open={iphoneGuideOpen}
        onClose={() => setIphoneGuideOpen(false)}
        title={t('settings.iphoneInstallTitle')}
        footer={
          <Button variant="primary" size="sm" onClick={() => setIphoneGuideOpen(false)}>
            {t('common.close')}
          </Button>
        }
      >
        <ol className="as-steps-list">
          <li className="as-steps-list__item">{t('settings.iphoneStep1')}</li>
          <li className="as-steps-list__item">{t('settings.iphoneStep2')}</li>
          <li className="as-steps-list__item">{t('settings.iphoneStep3')}</li>
        </ol>
      </Modal>
    </div>
  );
};

export default DashboardPage;

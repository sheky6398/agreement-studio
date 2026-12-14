import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Download,
  FileCheck2,
  HardDrive,
  Info,
  Languages,
  Ruler,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_PAGE_SETTINGS, resolveDefaultPageSettings } from '../../db';
import { translate, useTranslation } from '../../i18n';
import {
  formatBytes,
  formatShortDate,
  getStorageInfo,
  type StorageEstimateInfo,
} from '../../lib';
import type {
  AppLanguage,
  Lang,
  NumberingStyle,
  PageMarginsMm,
  Settings,
  TypingMode,
} from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import { Button, Card, Modal, Pill, SkeletonCard } from '../../ui';
import {
  exportBackupArchive,
  parseBackupArchive,
  RestoreModal,
  shareOrDownloadBackup,
  type ParsedBackupArchive,
} from '../backup';

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const { t, lang } = useTranslation();

  const settings = useAppStore((state) => state.settings);
  const updateAppSettings = useAppStore((state) => state.updateAppSettings);
  const installPrompt = useAppStore((state) => state.installPrompt);
  const setInstallPrompt = useAppStore((state) => state.setInstallPrompt);
  const addToast = useAppStore((state) => state.addToast);

  const [storageInfo, setStorageInfo] = useState<StorageEstimateInfo | null>(null);
  const [storageLoading, setStorageLoading] = useState<boolean>(true);
  const [iphoneModalOpen, setIphoneModalOpen] = useState<boolean>(false);

  const defaultsResolved = resolveDefaultPageSettings(settings);
  const [margins, setMargins] = useState<PageMarginsMm>(defaultsResolved.marginMm);
  const [fontSizePt, setFontSizePt] = useState<number>(defaultsResolved.fontSizePt);
  const [stampGapMm, setStampGapMm] = useState<number>(
    defaultsResolved.stampPaperTopGapMm ?? DEFAULT_PAGE_SETTINGS.stampPaperTopGapMm ?? 0
  );

  const [backingUp, setBackingUp] = useState<boolean>(false);
  const [readingBackup, setReadingBackup] = useState<boolean>(false);
  const [parsedRestoreArchive, setParsedRestoreArchive] = useState<ParsedBackupArchive | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const refreshStorage = async (): Promise<void> => {
    try {
      const info = await getStorageInfo();
      setStorageInfo(info);
    } finally {
      setStorageLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const info = await getStorageInfo();
        if (active) {
          setStorageInfo(info);
        }
      } finally {
        if (active) {
          setStorageLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const resolved = resolveDefaultPageSettings(settings);
    setMargins(resolved.marginMm);
    setFontSizePt(resolved.fontSizePt);
    setStampGapMm(resolved.stampPaperTopGapMm ?? 0);
  }, [settings]);

  const handleSettingChange = async (patch: Partial<Settings>): Promise<void> => {
    try {
      const updated = await updateAppSettings(patch);
      addToast({
        id: 'settings-saved',
        message: translate(updated.appLanguage, 'settings.savedToast'),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const clampNum = (value: number, min: number, max: number): number =>
    Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : min;

  const handleSavePageDefaults = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    await handleSettingChange({
      defaultPageMarginsMm: {
        top: clampNum(margins.top, 5, 60),
        right: clampNum(margins.right, 5, 60),
        bottom: clampNum(margins.bottom, 5, 60),
        left: clampNum(margins.left, 5, 60),
      },
      defaultFontSizePt: clampNum(fontSizePt, 10, 16),
      defaultStampPaperTopGapMm: clampNum(stampGapMm, 0, 120),
    });
  };

  const handleBackupNow = async (): Promise<void> => {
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
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      setBackingUp(false);
    }
  };

  const handlePickRestoreFile = async (
    event: React.ChangeEvent<HTMLInputElement>
  ): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    setReadingBackup(true);
    try {
      const parsed = await parseBackupArchive(file);
      setParsedRestoreArchive(parsed);
    } catch {
      addToast({
        message: t('backup.invalidFileToast'),
        tone: 'danger',
      });
    } finally {
      setReadingBackup(false);
    }
  };

  const handleInstallApp = async (): Promise<void> => {
    if (!installPrompt) {
      return;
    }
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setInstallPrompt(null);
      }
    } catch {
      setInstallPrompt(null);
    }
  };

  const appLangOptions: Array<{ value: AppLanguage; label: string }> = [
    { value: 'en', label: t('settings.appLanguageEn') },
    { value: 'hi', label: t('settings.appLanguageHi') },
  ];

  const docLangOptions: Array<{ value: Lang; label: string }> = [
    { value: 'en', label: t('common.english') },
    { value: 'hi', label: t('common.hindi') },
    { value: 'mixed', label: t('common.mixed') },
  ];

  const numberingOptions: Array<{ value: NumberingStyle; label: string }> = [
    { value: 'latin', label: t('settings.numberingLatin') },
    { value: 'devanagari', label: t('settings.numberingDevanagari') },
  ];

  const typingOptions: Array<{ value: TypingMode; label: string }> = [
    { value: 'roman_to_hindi', label: t('settings.typingRomanToHindi') },
    { value: 'direct', label: t('settings.typingDirect') },
  ];

  const usedFormatted = storageInfo ? formatBytes(storageInfo.usedBytes) : '0 B';
  const quotaFormatted =
    storageInfo && storageInfo.quotaBytes > 0
      ? formatBytes(storageInfo.quotaBytes)
      : '—';
  const percentVal = storageInfo ? storageInfo.percentUsed : 0;

  return (
    <div className="as-page">
      <header className="as-page-header">
        <h1 className="as-heading">{t('settings.title')}</h1>
      </header>

      <section className="as-section" aria-labelledby="settings-lang-heading">
        <div className="as-section-head">
          <h2 id="settings-lang-heading" className="as-section-head__title">
            {t('settings.languageSection')}
          </h2>
          <Languages size={18} className="as-muted" aria-hidden="true" />
        </div>

        <Card padding="md">
          <div className="as-settings-card-body">
            <div className="as-option-group">
              <span className="as-option-label">{t('settings.appLanguage')}</span>
              <div
                className="as-option-grid as-option-grid--2"
                role="group"
                aria-label={t('settings.appLanguage')}
              >
                {appLangOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`as-option-btn${settings.appLanguage === opt.value ? ' as-option-btn--active' : ''}`}
                    aria-pressed={settings.appLanguage === opt.value}
                    onClick={() => void handleSettingChange({ appLanguage: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="as-option-group">
              <span className="as-option-label">{t('settings.defaultDocLang')}</span>
              <div
                className="as-option-grid as-option-grid--3"
                role="group"
                aria-label={t('settings.defaultDocLang')}
              >
                {docLangOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`as-option-btn${settings.defaultDocLang === opt.value ? ' as-option-btn--active' : ''}`}
                    aria-pressed={settings.defaultDocLang === opt.value}
                    onClick={() => void handleSettingChange({ defaultDocLang: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="as-option-group">
              <span className="as-option-label">{t('settings.numberingStyle')}</span>
              <div
                className="as-option-grid as-option-grid--2"
                role="group"
                aria-label={t('settings.numberingStyle')}
              >
                {numberingOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`as-option-btn${settings.numbering === opt.value ? ' as-option-btn--active' : ''}`}
                    aria-pressed={settings.numbering === opt.value}
                    onClick={() => void handleSettingChange({ numbering: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="as-option-group">
              <span className="as-option-label">{t('settings.typingMode')}</span>
              <div
                className="as-option-grid as-option-grid--2"
                role="group"
                aria-label={t('settings.typingMode')}
              >
                {typingOptions.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className={`as-option-btn${settings.typingMode === opt.value ? ' as-option-btn--active' : ''}`}
                    aria-pressed={settings.typingMode === opt.value}
                    onClick={() => void handleSettingChange({ typingMode: opt.value })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </Card>
      </section>

      <section className="as-section" aria-labelledby="settings-page-defaults-heading">
        <div className="as-section-head">
          <h2 id="settings-page-defaults-heading" className="as-section-head__title">
            {t('settings.pageDefaultsSection')}
          </h2>
          <Ruler size={18} className="as-muted" aria-hidden="true" />
        </div>

        <Card padding="md">
          <form className="as-settings-card-body" onSubmit={(e) => void handleSavePageDefaults(e)}>
            <div className="as-page-settings-grid">
              <div className="as-field-group">
                <label className="as-field-label" htmlFor="set-margin-top">
                  {t('pageSettings.marginTop')}
                </label>
                <div className="as-input-wrap">
                  <input
                    id="set-margin-top"
                    type="number"
                    min={5}
                    max={60}
                    inputMode="numeric"
                    className="as-input tabular-nums"
                    value={margins.top}
                    onChange={(e) =>
                      setMargins((prev) => ({ ...prev, top: Number(e.target.value) || 0 }))
                    }
                  />
                </div>
              </div>

              <div className="as-field-group">
                <label className="as-field-label" htmlFor="set-margin-right">
                  {t('pageSettings.marginRight')}
                </label>
                <div className="as-input-wrap">
                  <input
                    id="set-margin-right"
                    type="number"
                    min={5}
                    max={60}
                    inputMode="numeric"
                    className="as-input tabular-nums"
                    value={margins.right}
                    onChange={(e) =>
                      setMargins((prev) => ({ ...prev, right: Number(e.target.value) || 0 }))
                    }
                  />
                </div>
              </div>

              <div className="as-field-group">
                <label className="as-field-label" htmlFor="set-margin-bottom">
                  {t('pageSettings.marginBottom')}
                </label>
                <div className="as-input-wrap">
                  <input
                    id="set-margin-bottom"
                    type="number"
                    min={5}
                    max={60}
                    inputMode="numeric"
                    className="as-input tabular-nums"
                    value={margins.bottom}
                    onChange={(e) =>
                      setMargins((prev) => ({ ...prev, bottom: Number(e.target.value) || 0 }))
                    }
                  />
                </div>
              </div>

              <div className="as-field-group">
                <label className="as-field-label" htmlFor="set-margin-left">
                  {t('pageSettings.marginLeft')}
                </label>
                <div className="as-input-wrap">
                  <input
                    id="set-margin-left"
                    type="number"
                    min={5}
                    max={60}
                    inputMode="numeric"
                    className="as-input tabular-nums"
                    value={margins.left}
                    onChange={(e) =>
                      setMargins((prev) => ({ ...prev, left: Number(e.target.value) || 0 }))
                    }
                  />
                </div>
              </div>
            </div>

            <div className="as-page-settings-grid">
              <div className="as-field-group">
                <label className="as-field-label" htmlFor="set-font-size">
                  {t('pageSettings.fontSizeLabel')}
                </label>
                <div className="as-input-wrap">
                  <input
                    id="set-font-size"
                    type="number"
                    min={10}
                    max={16}
                    inputMode="numeric"
                    className="as-input tabular-nums"
                    value={fontSizePt}
                    onChange={(e) => setFontSizePt(Number(e.target.value) || 12)}
                  />
                </div>
              </div>

              <div className="as-field-group">
                <label className="as-field-label" htmlFor="set-stamp-gap">
                  {t('pageSettings.stampGapLabel')}
                </label>
                <div className="as-input-wrap">
                  <input
                    id="set-stamp-gap"
                    type="number"
                    min={0}
                    max={120}
                    inputMode="numeric"
                    className="as-input tabular-nums"
                    value={stampGapMm}
                    onChange={(e) => setStampGapMm(Number(e.target.value) || 0)}
                  />
                </div>
              </div>
            </div>

            <Button type="submit" variant="outline" size="sm">
              {t('settings.savePageDefaults')}
            </Button>
          </form>
        </Card>
      </section>

      <section className="as-section" aria-labelledby="settings-storage-heading">
        <div className="as-section-head">
          <h2 id="settings-storage-heading" className="as-section-head__title">
            {t('settings.storageSection')}
          </h2>
          <HardDrive size={18} className="as-muted" aria-hidden="true" />
        </div>

        {storageLoading ? (
          <SkeletonCard rows={2} />
        ) : (
          <Card padding="md">
            <div className="as-settings-card-body">
              <div className="as-storage-head">
                <span className="as-option-label">{t('settings.storageUsed')}</span>
                <Pill tone={storageInfo?.persisted ? 'success' : 'neutral'} size="sm" dot>
                  {storageInfo?.persisted
                    ? t('settings.persistentActive')
                    : t('settings.persistentInactive')}
                </Pill>
              </div>

              <div
                className="as-storage-bar"
                role="progressbar"
                aria-label={t('settings.storageUsed')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(percentVal)}
              >
                <div
                  className={`as-storage-bar__fill${storageInfo?.isNearQuota ? ' as-storage-bar__fill--warn' : ''}`}
                  style={{ width: `${Math.min(100, Math.max(percentVal > 0 ? 4 : 0, percentVal))}%` }}
                />
              </div>

              <p className="as-storage-detail tabular-nums">
                {t('settings.storageUsageDetail', {
                  used: usedFormatted,
                  quota: quotaFormatted,
                  percent: percentVal,
                })}
              </p>

              {storageInfo?.isNearQuota ? (
                <div className="as-banner as-banner--warning" role="alert">
                  <span className="as-banner__icon" aria-hidden="true">
                    <AlertTriangle size={18} strokeWidth={2} />
                  </span>
                  <div className="as-banner__body">
                    <p className="as-banner__desc">{t('settings.storageNearQuota')}</p>
                  </div>
                </div>
              ) : null}
            </div>
          </Card>
        )}
      </section>

      <section className="as-section" aria-labelledby="settings-backup-heading">
        <div className="as-section-head">
          <h2 id="settings-backup-heading" className="as-section-head__title">
            {t('settings.backupSection')}
          </h2>
          <Archive size={18} className="as-muted" aria-hidden="true" />
        </div>

        <Card padding="md">
          <div className="as-settings-card-body">
            <p className="as-storage-detail">
              {settings.lastBackupAt !== undefined
                ? t('settings.lastBackupAt', {
                    time: formatShortDate(settings.lastBackupAt, lang),
                  })
                : t('settings.lastBackupNever')}
            </p>

            <div className="as-button-row">
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Download size={16} />}
                loading={backingUp}
                onClick={() => void handleBackupNow()}
              >
                {t('settings.backupNow')}
              </Button>
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Upload size={16} />}
                loading={readingBackup}
                onClick={() => restoreInputRef.current?.click()}
              >
                {t('settings.restoreBackup')}
              </Button>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".asbackup,.zip,application/zip"
                aria-label={t('settings.restoreBackup')}
                className="as-sr-only"
                onChange={(e) => void handlePickRestoreFile(e)}
              />
            </div>
          </div>
        </Card>
      </section>

      <section className="as-section" aria-labelledby="settings-install-heading">
        <div className="as-section-head">
          <h2 id="settings-install-heading" className="as-section-head__title">
            {t('settings.installSection')}
          </h2>
          <Smartphone size={18} className="as-muted" aria-hidden="true" />
        </div>

        <Card padding="md">
          <div className="as-settings-card-body">
            <p className="as-storage-detail">
              {installPrompt
                ? t('settings.installAvailableDesc')
                : t('settings.installInstalledOrBrowser')}
            </p>

            <div className="as-button-stack">
              {installPrompt ? (
                <Button
                  variant="primary"
                  size="md"
                  fullWidth
                  leftIcon={<Download size={18} />}
                  onClick={() => void handleInstallApp()}
                >
                  {t('settings.installApp')}
                </Button>
              ) : null}

              <Button
                variant="outline"
                size="sm"
                fullWidth
                leftIcon={<Smartphone size={16} />}
                onClick={() => setIphoneModalOpen(true)}
              >
                {t('settings.iphoneInstallButton')}
              </Button>
            </div>
          </div>
        </Card>
      </section>

      <section className="as-section" aria-labelledby="settings-about-heading">
        <div className="as-section-head">
          <h2 id="settings-about-heading" className="as-section-head__title">
            {t('settings.aboutSection')}
          </h2>
          <Info size={18} className="as-muted" aria-hidden="true" />
        </div>

        <Card padding="md">
          <div className="as-settings-card-body">
            <div className="as-privacy-box">
              <ShieldCheck size={20} className="as-privacy-box__icon" aria-hidden="true" />
              <div>
                <p className="as-privacy-box__title">{t('settings.aboutPrivacyTitle')}</p>
                <p className="as-privacy-box__desc">{t('settings.aboutPrivacyDesc')}</p>
              </div>
            </div>

            <p className="as-storage-detail tabular-nums">{t('settings.aboutVersion')}</p>

            <Button
              variant="outline"
              size="sm"
              fullWidth
              leftIcon={<FileCheck2 size={16} />}
              onClick={() => navigate('/dev/pdf-test')}
            >
              {t('settings.pdfEngineTest')}
            </Button>
          </div>
        </Card>
      </section>

      <Modal
        open={iphoneModalOpen}
        onClose={() => setIphoneModalOpen(false)}
        title={t('settings.iphoneInstallTitle')}
        footer={
          <Button variant="primary" size="sm" onClick={() => setIphoneModalOpen(false)}>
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

      <RestoreModal
        open={parsedRestoreArchive !== null}
        onClose={() => setParsedRestoreArchive(null)}
        archive={parsedRestoreArchive}
        onRestored={() => void refreshStorage()}
      />
    </div>
  );
};

export default SettingsPage;

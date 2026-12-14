import React, { useEffect, useId, useState } from 'react';
import { useTranslation } from '../../i18n';
import { toNfc } from '../../lib/normalize';
import type { NumberingStyle, PageSettings } from '../../model/types';
import { Button, Sheet } from '../../ui';

export interface PageSettingsSheetProps {
  open: boolean;
  onClose: () => void;
  pageSettings: PageSettings;
  onSave: (nextSettings: Partial<PageSettings>) => Promise<void> | void;
}

function clampNumber(raw: string, min: number, max: number, fallback: number): number {
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

const DEFAULT_FOOTER_LATIN = 'Page {n} of {total}';
const DEFAULT_FOOTER_DEVANAGARI = 'पृष्ठ {n} / {total}';

export const PageSettingsSheet: React.FC<PageSettingsSheetProps> = ({
  open,
  onClose,
  pageSettings,
  onSave,
}) => {
  const { t } = useTranslation();
  const baseId = useId();

  const [topMm, setTopMm] = useState<string>(String(pageSettings.marginMm.top));
  const [rightMm, setRightMm] = useState<string>(String(pageSettings.marginMm.right));
  const [bottomMm, setBottomMm] = useState<string>(String(pageSettings.marginMm.bottom));
  const [leftMm, setLeftMm] = useState<string>(String(pageSettings.marginMm.left));
  const [fontSizePt, setFontSizePt] = useState<string>(String(pageSettings.fontSizePt));
  const [stampGapMm, setStampGapMm] = useState<string>(
    String(pageSettings.stampPaperTopGapMm ?? 0)
  );
  const [numbering, setNumbering] = useState<NumberingStyle>(pageSettings.numbering);
  const [headerText, setHeaderText] = useState<string>(pageSettings.header ?? '');
  const [footerText, setFooterText] = useState<string>(
    pageSettings.footer ??
      (pageSettings.numbering === 'devanagari' ? DEFAULT_FOOTER_DEVANAGARI : DEFAULT_FOOTER_LATIN)
  );
  const [saving, setSaving] = useState<boolean>(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setTopMm(String(pageSettings.marginMm.top));
    setRightMm(String(pageSettings.marginMm.right));
    setBottomMm(String(pageSettings.marginMm.bottom));
    setLeftMm(String(pageSettings.marginMm.left));
    setFontSizePt(String(pageSettings.fontSizePt));
    setStampGapMm(String(pageSettings.stampPaperTopGapMm ?? 0));
    setNumbering(pageSettings.numbering);
    setHeaderText(pageSettings.header ?? '');
    setFooterText(
      pageSettings.footer ??
        (pageSettings.numbering === 'devanagari'
          ? DEFAULT_FOOTER_DEVANAGARI
          : DEFAULT_FOOTER_LATIN)
    );
  }, [open, pageSettings]);

  const applyPreset = (top: number, right: number, bottom: number, left: number): void => {
    setTopMm(String(top));
    setRightMm(String(right));
    setBottomMm(String(bottom));
    setLeftMm(String(left));
  };

  const handleNumberingChange = (nextStyle: NumberingStyle): void => {
    setNumbering(nextStyle);
    const trimmedFooter = toNfc(footerText).trim();
    if (
      trimmedFooter === '' ||
      trimmedFooter === DEFAULT_FOOTER_LATIN ||
      trimmedFooter === toNfc(DEFAULT_FOOTER_DEVANAGARI)
    ) {
      setFooterText(
        nextStyle === 'devanagari' ? toNfc(DEFAULT_FOOTER_DEVANAGARI) : DEFAULT_FOOTER_LATIN
      );
    }
  };

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (saving) {
      return;
    }
    setSaving(true);
    try {
      const nextHeader = toNfc(headerText).trim();
      const nextFooter = toNfc(footerText).trim();
      const nextSettings: Partial<PageSettings> = {
        size: 'A4',
        marginMm: {
          top: clampNumber(topMm, 5, 50, pageSettings.marginMm.top),
          right: clampNumber(rightMm, 5, 50, pageSettings.marginMm.right),
          bottom: clampNumber(bottomMm, 5, 50, pageSettings.marginMm.bottom),
          left: clampNumber(leftMm, 5, 50, pageSettings.marginMm.left),
        },
        fontSizePt: clampNumber(fontSizePt, 10, 16, pageSettings.fontSizePt),
        stampPaperTopGapMm: clampNumber(
          stampGapMm,
          0,
          120,
          pageSettings.stampPaperTopGapMm ?? 0
        ),
        numbering,
        header: nextHeader.length > 0 ? nextHeader : undefined,
        footer:
          nextFooter.length > 0
            ? nextFooter
            : numbering === 'devanagari'
              ? toNfc(DEFAULT_FOOTER_DEVANAGARI)
              : DEFAULT_FOOTER_LATIN,
      };
      await onSave(nextSettings);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const isStandardPreset =
    topMm === '20' && rightMm === '18' && bottomMm === '20' && leftMm === '18';
  const isNarrowPreset =
    topMm === '12' && rightMm === '12' && bottomMm === '12' && leftMm === '12';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('pageSettings.title')}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="as-page-settings-form"
            loading={saving}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        id="as-page-settings-form"
        className="as-page-settings-form"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <div className="as-page-settings-section">
          <span className="as-field-label">{t('pageSettings.presetsLabel')}</span>
          <div className="as-page-settings-presets">
            <Button
              variant={isStandardPreset ? 'primary' : 'outline'}
              size="sm"
              aria-pressed={isStandardPreset}
              onClick={() => applyPreset(20, 18, 20, 18)}
            >
              {t('pageSettings.presetStandard')}
            </Button>
            <Button
              variant={isNarrowPreset ? 'primary' : 'outline'}
              size="sm"
              aria-pressed={isNarrowPreset}
              onClick={() => applyPreset(12, 12, 12, 12)}
            >
              {t('pageSettings.presetNarrow')}
            </Button>
          </div>
        </div>

        <div className="as-page-settings-margins">
          <div className="as-field-group">
            <label htmlFor={`${baseId}-top`} className="as-field-label">
              {t('pageSettings.marginTop')}
            </label>
            <div className="as-input-wrap">
              <input
                id={`${baseId}-top`}
                type="number"
                inputMode="numeric"
                min={5}
                max={50}
                className="as-input tabular-nums"
                value={topMm}
                onChange={(e) => setTopMm(e.target.value)}
              />
            </div>
          </div>

          <div className="as-field-group">
            <label htmlFor={`${baseId}-right`} className="as-field-label">
              {t('pageSettings.marginRight')}
            </label>
            <div className="as-input-wrap">
              <input
                id={`${baseId}-right`}
                type="number"
                inputMode="numeric"
                min={5}
                max={50}
                className="as-input tabular-nums"
                value={rightMm}
                onChange={(e) => setRightMm(e.target.value)}
              />
            </div>
          </div>

          <div className="as-field-group">
            <label htmlFor={`${baseId}-bottom`} className="as-field-label">
              {t('pageSettings.marginBottom')}
            </label>
            <div className="as-input-wrap">
              <input
                id={`${baseId}-bottom`}
                type="number"
                inputMode="numeric"
                min={5}
                max={50}
                className="as-input tabular-nums"
                value={bottomMm}
                onChange={(e) => setBottomMm(e.target.value)}
              />
            </div>
          </div>

          <div className="as-field-group">
            <label htmlFor={`${baseId}-left`} className="as-field-label">
              {t('pageSettings.marginLeft')}
            </label>
            <div className="as-input-wrap">
              <input
                id={`${baseId}-left`}
                type="number"
                inputMode="numeric"
                min={5}
                max={50}
                className="as-input tabular-nums"
                value={leftMm}
                onChange={(e) => setLeftMm(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="as-page-settings-pair">
          <div className="as-field-group">
            <label htmlFor={`${baseId}-font`} className="as-field-label">
              {t('pageSettings.fontSizeLabel')}
            </label>
            <div className="as-input-wrap">
              <input
                id={`${baseId}-font`}
                type="number"
                inputMode="numeric"
                min={10}
                max={16}
                className="as-input tabular-nums"
                value={fontSizePt}
                onChange={(e) => setFontSizePt(e.target.value)}
              />
            </div>
          </div>

          <div className="as-field-group">
            <label htmlFor={`${baseId}-stamp`} className="as-field-label">
              {t('pageSettings.stampGapLabel')}
            </label>
            <div className="as-input-wrap">
              <input
                id={`${baseId}-stamp`}
                type="number"
                inputMode="numeric"
                min={0}
                max={120}
                className="as-input tabular-nums"
                value={stampGapMm}
                onChange={(e) => setStampGapMm(e.target.value)}
              />
            </div>
          </div>
        </div>
        <p className="as-field-helper">{t('pageSettings.stampGapHint')}</p>

        <div className="as-page-settings-section">
          <span className="as-field-label">{t('pageSettings.numberingLabel')}</span>
          <div className="as-segmented" role="group" aria-label={t('pageSettings.numberingLabel')}>
            <button
              type="button"
              className={`as-segmented__btn${numbering === 'latin' ? ' as-segmented__btn--active' : ''}`}
              aria-pressed={numbering === 'latin'}
              onClick={() => handleNumberingChange('latin')}
            >
              {t('docView.numberingLatin')}
            </button>
            <button
              type="button"
              className={`as-segmented__btn${numbering === 'devanagari' ? ' as-segmented__btn--active' : ''}`}
              aria-pressed={numbering === 'devanagari'}
              onClick={() => handleNumberingChange('devanagari')}
            >
              {t('docView.numberingDevanagari')}
            </button>
          </div>
        </div>

        <div className="as-field-group">
          <label htmlFor={`${baseId}-header`} className="as-field-label">
            {t('pageSettings.headerLabel')}
          </label>
          <div className="as-input-wrap">
            <input
              id={`${baseId}-header`}
              type="text"
              className="as-input"
              placeholder={t('pageSettings.headerPlaceholder')}
              value={headerText}
              onChange={(e) => setHeaderText(e.target.value)}
            />
          </div>
        </div>

        <div className="as-field-group">
          <label htmlFor={`${baseId}-footer`} className="as-field-label">
            {t('pageSettings.footerLabel')}
          </label>
          <div className="as-input-wrap">
            <input
              id={`${baseId}-footer`}
              type="text"
              className="as-input"
              placeholder={t('pageSettings.footerPlaceholder')}
              value={footerText}
              onChange={(e) => setFooterText(e.target.value)}
            />
          </div>
          <p className="as-field-helper">{t('pageSettings.footerHint')}</p>
        </div>
      </form>
    </Sheet>
  );
};

export default PageSettingsSheet;

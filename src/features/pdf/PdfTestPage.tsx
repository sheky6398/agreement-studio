import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Printer,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_PAGE_SETTINGS } from '../../db/settings';
import { toNfc } from '../../lib/normalize';
import { formatBytes } from '../../lib/storage';
import { docToBlocks, type RenderedBlock } from '../../model/docToHtml';
import type { NumberingStyle, PageSettings } from '../../model/types';
import {
  PrintLayout,
  ensureDocumentFontsLoaded,
  generatePdfFromPages,
  getEmbeddedFontCount,
  paginateBlocksInDom,
  type GeneratedPdfResult,
} from '../../pdf';
import { createSection7SampleDoc } from '../../templates/builtInTemplates';
import { Button, Card, IconButton, Pill } from '../../ui';

const MAX_ACCEPTANCE_BYTES = 1.5 * 1024 * 1024;

const CONJUNCT_TEST_BLOCK: RenderedBlock = {
  id: 'dev-hindi-conjunct-test',
  kind: 'paragraph',
  html: toNfc(
    '<div class="as-conjunct-test-box" lang="hi">' +
      '<div class="as-conjunct-test-title">देवनागरी संयुक्ताक्षर परीक्षण (Hindi Conjunct Check)</div>' +
      '<div>' +
      '<strong>क्ष</strong> (सुरक्षा), <strong>त्र</strong> (पत्र), <strong>श्र</strong> (श्रीराम), ' +
      '<strong>द्ध</strong> (शुद्ध), <strong>कि</strong> (किरायानामा), <strong>क्र</strong> (विक्रय), ' +
      '<strong>प्र</strong> (प्रथम), <strong>र्क</strong> (संपर्क / शर्त), <strong>ज्ञ</strong> (प्रतिज्ञ), ' +
      '<strong>द्व</strong> (द्वितीय), <strong>त्त</strong> (उत्तम / संपत्ति), <strong>न्त</strong> (अन्त / अंत), ' +
      '<strong>ह्म</strong> (ब्राह्मण)' +
      '</div>' +
      '</div>'
  ),
};

export const PdfTestPage: React.FC = () => {
  const navigate = useNavigate();
  const captureContainerRef = useRef<HTMLDivElement>(null);

  const [numbering, setNumbering] = useState<NumberingStyle>('latin');
  const [includeConjunctBlock, setIncludeConjunctBlock] = useState<boolean>(true);
  const [fontsLoadedTick, setFontsLoadedTick] = useState<number>(0);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [pdfResult, setPdfResult] = useState<GeneratedPdfResult | null>(null);

  useEffect(() => {
    let active = true;
    void ensureDocumentFontsLoaded().then(() => {
      if (active) {
        setFontsLoadedTick((prev) => prev + 1);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const sampleDoc = useMemo(() => createSection7SampleDoc(), []);

  const pageSettings: PageSettings = useMemo(
    () => ({
      ...DEFAULT_PAGE_SETTINGS,
      numbering,
      footer: numbering === 'devanagari' ? 'पृष्ठ {n} / {total}' : 'Page {n} of {total}',
    }),
    [numbering]
  );

  const blocks = useMemo(() => {
    const baseBlocks = docToBlocks(sampleDoc.content, {
      fields: sampleDoc.fields,
      numbering,
      showFieldUnderlines: false,
      docLang: 'hi',
    });

    if (!includeConjunctBlock) {
      return baseBlocks;
    }

    return [...baseBlocks, CONJUNCT_TEST_BLOCK];
  }, [sampleDoc, numbering, includeConjunctBlock]);

  const pages = useMemo(() => {
    // Re-measure whenever fonts finish loading or blocks/settings update.
    void fontsLoadedTick;
    return paginateBlocksInDom(blocks, pageSettings);
  }, [blocks, pageSettings, fontsLoadedTick]);

  const handleGeneratePdf = async (): Promise<void> => {
    const container = captureContainerRef.current;
    if (!container) {
      setErrorMessage('Capture container is not mounted yet.');
      return;
    }

    const pageNodes = Array.from(container.querySelectorAll<HTMLElement>('.as-a4-page'));
    if (pageNodes.length === 0) {
      setErrorMessage('No A4 pages available to capture.');
      return;
    }

    setIsGenerating(true);
    setErrorMessage(null);
    setProgress({ done: 0, total: pageNodes.length });

    try {
      const result = await generatePdfFromPages(pageNodes, {
        title: toNfc('किरायानामा - Section 7 Hindi PDF Test'),
        author: 'Agreement Studio',
        onProgress: (done, total) => setProgress({ done, total }),
      });
      setPdfResult(result);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to generate test PDF.';
      setErrorMessage(message);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadPdf = (): void => {
    if (!pdfResult) {
      return;
    }
    const url = URL.createObjectURL(pdfResult.blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Kirayanama_Hindi_Test_${numbering}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePrint = (): void => {
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  const underLimit = pdfResult ? pdfResult.sizeBytes < MAX_ACCEPTANCE_BYTES : false;
  const embeddedFontCount = getEmbeddedFontCount();

  return (
    <div className="as-page as-page--no-nav" style={{ minWidth: 0 }}>
      <header
        className="no-print"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          width: '100%',
          minWidth: 0,
        }}
      >
        <IconButton
          aria-label="Back to Home"
          variant="surface"
          size="md"
          icon={<ArrowLeft size={20} />}
          onClick={() => navigate('/')}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1
            style={{
              margin: 0,
              fontSize: '20px',
              lineHeight: 1.25,
              fontWeight: 700,
              color: 'var(--color-text, #151B2E)',
            }}
          >
            Hindi A4 PDF Engine Test
          </h1>
          <p
            style={{
              margin: '2px 0 0',
              fontSize: '13px',
              color: 'var(--color-text-secondary, #6A7390)',
            }}
          >
            Section 7 Rent Agreement · Dev Verification (/dev/pdf-test)
          </p>
        </div>
        <Pill tone="primary" size="sm">
          {pages.length} {pages.length === 1 ? 'page' : 'pages'}
        </Pill>
      </header>

      <Card className="no-print" padding="md">
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <Button
              variant={numbering === 'latin' ? 'primary' : 'outline'}
              size="sm"
              aria-pressed={numbering === 'latin'}
              onClick={() => setNumbering('latin')}
            >
              1, 2, 3 (Latin)
            </Button>
            <Button
              variant={numbering === 'devanagari' ? 'primary' : 'outline'}
              size="sm"
              aria-pressed={numbering === 'devanagari'}
              onClick={() => setNumbering('devanagari')}
            >
              १, २, ३ (Devanagari)
            </Button>
            <Button
              variant={includeConjunctBlock ? 'primary' : 'outline'}
              size="sm"
              aria-pressed={includeConjunctBlock}
              onClick={() => setIncludeConjunctBlock((prev) => !prev)}
            >
              {includeConjunctBlock ? 'Conjunct Block: On' : 'Conjunct Block: Off'}
            </Button>
          </div>

          <Button
            variant="primary"
            size="md"
            fullWidth
            loading={isGenerating}
            leftIcon={<FileText size={20} />}
            onClick={() => void handleGeneratePdf()}
          >
            {isGenerating && progress
              ? `Generating page ${progress.done} of ${progress.total}...`
              : 'Generate Test PDF'}
          </Button>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
              gap: '10px',
            }}
          >
            <Button
              variant="success"
              size="sm"
              disabled={!pdfResult || isGenerating}
              leftIcon={<Download size={18} />}
              onClick={handleDownloadPdf}
            >
              Download PDF
            </Button>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<Printer size={18} />}
              onClick={handlePrint}
            >
              Print (Vector)
            </Button>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '10px 12px',
                borderRadius: '12px',
                backgroundColor: 'var(--color-danger-soft, #FDECEC)',
                color: 'var(--color-danger, #D32F2F)',
                fontSize: '13px',
                fontWeight: 600,
              }}
            >
              <AlertTriangle size={18} />
              <span>{errorMessage}</span>
            </div>
          ) : null}
        </div>
      </Card>

      {pdfResult ? (
        <Card className="no-print" padding="md">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '8px',
                flexWrap: 'wrap',
              }}
            >
              <strong style={{ fontSize: '15px', color: 'var(--color-text, #151B2E)' }}>
                Generated PDF Diagnostics
              </strong>
              <Pill
                tone={underLimit ? 'success' : 'warning'}
                size="sm"
                icon={underLimit ? <CheckCircle2 size={14} /> : <AlertTriangle size={14} />}
              >
                {underLimit ? 'Under 1.5 MB' : 'Over 1.5 MB'}
              </Pill>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
                gap: '10px',
                fontSize: '13px',
              }}
            >
              <div>
                <div style={{ color: 'var(--color-text-secondary, #6A7390)' }}>Pages</div>
                <div style={{ fontWeight: 700 }}>{pdfResult.pageCount}</div>
              </div>
              <div>
                <div style={{ color: 'var(--color-text-secondary, #6A7390)' }}>PDF Size</div>
                <div style={{ fontWeight: 700 }}>{formatBytes(pdfResult.sizeBytes)}</div>
              </div>
              <div>
                <div style={{ color: 'var(--color-text-secondary, #6A7390)' }}>Generation Time</div>
                <div style={{ fontWeight: 700 }}>{pdfResult.durationMs} ms</div>
              </div>
              <div>
                <div style={{ color: 'var(--color-text-secondary, #6A7390)' }}>Embedded Fonts</div>
                <div style={{ fontWeight: 700 }}>{embeddedFontCount} / 9 woff2</div>
              </div>
            </div>
          </div>
        </Card>
      ) : null}

      <section aria-label="A4 Live DOM Preview" style={{ width: '100%', minWidth: 0 }}>
        <div
          className="no-print"
          style={{
            marginBottom: '8px',
            fontSize: '13px',
            fontWeight: 600,
            color: 'var(--color-text-secondary, #6A7390)',
          }}
        >
          A4 DOM Preview (also used by Print)
        </div>
        <PrintLayout pages={pages} settings={pageSettings} mode="preview" lang="hi" />
      </section>

      {pdfResult && pdfResult.pageDataUrls.length > 0 ? (
        <section
          className="no-print"
          aria-label="Captured Rasterized JPEG Pages"
          style={{ width: '100%', minWidth: 0 }}
        >
          <div
            style={{
              marginBottom: '8px',
              fontSize: '13px',
              fontWeight: 600,
              color: 'var(--color-text-secondary, #6A7390)',
            }}
          >
            Captured JPEG Rasterization ({pdfResult.pageDataUrls.length} pages @ 2.5x)
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {pdfResult.pageDataUrls.map((dataUrl, idx) => (
              <Card key={`captured-page-${idx + 1}`} padding="sm">
                <div
                  style={{
                    fontSize: '12px',
                    fontWeight: 600,
                    color: 'var(--color-text-secondary, #6A7390)',
                    marginBottom: '8px',
                  }}
                >
                  Captured Page {idx + 1} of {pdfResult.pageDataUrls.length}
                </div>
                <img
                  src={dataUrl}
                  alt={`Captured PDF Page ${idx + 1}`}
                  style={{
                    width: '100%',
                    height: 'auto',
                    display: 'block',
                    borderRadius: '6px',
                    border: '1px solid var(--color-border, #E6E9F2)',
                  }}
                />
              </Card>
            ))}
          </div>
        </section>
      ) : null}

      {/* Off-viewport unscaled 794x1123 capture target for html-to-image */}
      <PrintLayout
        pages={pages}
        settings={pageSettings}
        mode="capture"
        containerRef={captureContainerRef}
        lang="hi"
      />
    </div>
  );
};

export default PdfTestPage;

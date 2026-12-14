import React, { useEffect, useRef, useState } from 'react';
import type { Lang, PageSettings } from '../model/types';
import {
  A4_HEIGHT_PX,
  A4_WIDTH_PX,
  formatPageFooter,
  mmToPx,
  type PaginatedPage,
} from './paginate';
import './print.css';

export interface PrintLayoutProps {
  pages: PaginatedPage[];
  settings: PageSettings;
  mode: 'preview' | 'capture';
  /** Ref attached to the outer wrapper containing `.as-a4-page` nodes */
  containerRef?: React.RefObject<HTMLDivElement>;
  /** Optional explicit preview scale override (between 0.1 and 1.5) */
  scale?: number;
  /** Optional document language attribute for OpenType shaping hints */
  lang?: Lang;
  className?: string;
  onBlockClick?: (blockId: string) => void;
}

function getInitialScale(): number {
  if (typeof window === 'undefined') {
    return 1;
  }
  const available = Math.max(220, window.innerWidth - 64);
  return Math.min(1, available / A4_WIDTH_PX);
}

function getHtmlLangAttribute(lang?: Lang): string | undefined {
  if (lang === 'hi') {
    return 'hi';
  }
  if (lang === 'en') {
    return 'en';
  }
  return undefined;
}

export const PrintLayout: React.FC<PrintLayoutProps> = ({
  pages,
  settings,
  mode,
  containerRef,
  scale: explicitScale,
  lang,
  className,
  onBlockClick,
}) => {
  const internalStageRef = useRef<HTMLDivElement>(null);
  const resolvedStageRef = containerRef ?? internalStageRef;
  const [autoScale, setAutoScale] = useState<number>(getInitialScale);

  useEffect(() => {
    if (mode !== 'preview' || explicitScale !== undefined) {
      return;
    }

    const stageEl = resolvedStageRef.current;
    if (!stageEl) {
      return;
    }

    const updateScale = (): void => {
      const style = typeof window !== 'undefined' ? window.getComputedStyle(stageEl) : null;
      const paddingLeft = style ? parseFloat(style.paddingLeft || '0') || 0 : 0;
      const paddingRight = style ? parseFloat(style.paddingRight || '0') || 0 : 0;
      const innerWidth = stageEl.clientWidth - paddingLeft - paddingRight;
      const viewportCap =
        typeof window !== 'undefined' ? Math.max(220, window.innerWidth - 64) : A4_WIDTH_PX;
      const clampedWidth = innerWidth > 0 ? Math.min(innerWidth, viewportCap) : viewportCap;
      setAutoScale(Math.min(1, clampedWidth / A4_WIDTH_PX));
    };

    updateScale();

    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(updateScale) : null;
    observer?.observe(stageEl);

    if (typeof window !== 'undefined') {
      window.addEventListener('resize', updateScale);
    }

    return () => {
      observer?.disconnect();
      if (typeof window !== 'undefined') {
        window.removeEventListener('resize', updateScale);
      }
    };
  }, [mode, explicitScale, resolvedStageRef]);

  const effectiveScale = mode === 'capture' ? 1 : explicitScale ?? autoScale;
  const topPx = mmToPx(settings.marginMm.top);
  const rightPx = mmToPx(settings.marginMm.right);
  const bottomPx = mmToPx(settings.marginMm.bottom);
  const leftPx = mmToPx(settings.marginMm.left);
  const htmlLang = getHtmlLangAttribute(lang);
  const hasHeader = Boolean(settings.header && settings.header.trim().length > 0);

  const pageInlineStyle: React.CSSProperties & Record<'--doc-font-size-pt', string> = {
    width: `${A4_WIDTH_PX}px`,
    height: `${A4_HEIGHT_PX}px`,
    paddingTop: `${topPx}px`,
    paddingRight: `${rightPx}px`,
    paddingBottom: `${bottomPx}px`,
    paddingLeft: `${leftPx}px`,
    '--doc-font-size-pt': String(settings.fontSizePt),
    ...(mode === 'preview' ? { transform: `scale(${effectiveScale})` } : {}),
  };

  const renderPageNode = (page: PaginatedPage): React.ReactNode => {
    const footerText = formatPageFooter(
      settings.footer,
      page.pageNumber,
      page.totalPages,
      settings.numbering
    );

    const pageElement = (
      <section
        key={`page-${page.pageNumber}`}
        className={`as-a4-page as-a4-page--${mode}`}
        data-page-number={page.pageNumber}
        data-total-pages={page.totalPages}
        lang={htmlLang}
        style={pageInlineStyle}
      >
        {page.pageNumber === 1 && page.stampPaperGapPx > 0 ? (
          <div
            className="as-a4-stamp-gap"
            style={{ height: `${page.stampPaperGapPx}px` }}
            aria-hidden="true"
          />
        ) : null}

        {hasHeader ? <header className="as-a4-header">{settings.header}</header> : null}

        <main className="as-a4-body">
          {page.blocks.map((block) => (
            <div
              key={block.id}
              className={`as-doc-block as-doc-block--${block.kind}`}
              data-block-id={block.id}
              data-block-kind={block.kind}
              onClick={onBlockClick ? () => onBlockClick(block.id) : undefined}
              dangerouslySetInnerHTML={{ __html: block.html }}
            />
          ))}
        </main>

        <footer className="as-a4-footer">
          <span className="as-a4-footer-text">{footerText}</span>
        </footer>
      </section>
    );

    if (mode === 'capture') {
      return pageElement;
    }

    const slotWidth = Math.round(A4_WIDTH_PX * effectiveScale);
    const slotHeight = Math.round(A4_HEIGHT_PX * effectiveScale);

    return (
      <div
        key={`slot-${page.pageNumber}`}
        className="as-a4-page-slot"
        style={{ width: `${slotWidth}px`, height: `${slotHeight}px` }}
      >
        {pageElement}
      </div>
    );
  };

  if (mode === 'capture') {
    return (
      <div
        ref={resolvedStageRef}
        className={className ? `as-a4-capture-host ${className}` : 'as-a4-capture-host'}
        aria-hidden="true"
      >
        {pages.map((page) => renderPageNode(page))}
      </div>
    );
  }

  return (
    <div
      ref={resolvedStageRef}
      className={className ? `as-a4-stage ${className}` : 'as-a4-stage'}
      data-testid="print-layout-preview"
    >
      {pages.map((page) => renderPageNode(page))}
    </div>
  );
};

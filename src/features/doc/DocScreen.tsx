import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  FileCheck2,
  FileText,
  Hash,
  History,
  Info,
  MoreVertical,
  PencilLine,
  Search,
  SlidersHorizontal,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  autosaveWorkingVersion,
  commitDetailsVersion,
  commitEditSessionVersion,
  commitFindReplaceVersion,
  deleteDoc,
  duplicateDoc,
  getDoc,
  getLatestVersion,
  getVersion,
  renameDoc,
  restoreExactVersionSnapshot,
  updateDocPageSettings,
  updateDocStatus,
} from '../../db';
import { AgreementEditor, type AgreementEditorHandle } from '../../editor';
import { useTranslation, type TranslationKey } from '../../i18n';
import {
  applyFieldUpdates,
  detectFieldsInDoc,
  formatClauseNumber,
  markSelectedTextAsField,
  runDocumentChecks,
  toNfc,
  type CheckIssue,
  type MarkSelectedTextInput,
} from '../../lib';
import { docToBlocks } from '../../model/docToHtml';
import type {
  AgreementDoc,
  DocEditorTab,
  DocStatus,
  Field,
  Lang,
  NumberingStyle,
  PageSettings,
  TiptapJSON,
  Version,
} from '../../model/types';
import { paginateBlocks } from '../../pdf';
import { useAppStore } from '../../store/useAppStore';
import {
  Button,
  Card,
  EmptyState,
  IconButton,
  Modal,
  Pill,
  Sheet,
  SkeletonCard,
  TextField,
} from '../../ui';
import { DetailsTab } from '../details';
import { FindTab, type FindReplaceSnapshot } from '../find';
import {
  PageSettingsSheet,
  PreviewTab,
  updatePreviewBlockText,
  type PreviewTabHandle,
} from '../preview';
import { SaveAsTemplateModal } from '../templates';
import { ChecksSheet } from './ChecksSheet';

const AUTOSAVE_DELAY_MS = 2000;
const HIGHLIGHT_DURATION_MS = 4000;

type SaveState = 'idle' | 'saving' | 'saved';

function parseTabQueryParam(search: string): DocEditorTab {
  const params = new URLSearchParams(search);
  const tab = params.get('tab');
  if (tab === 'details' || tab === 'edit' || tab === 'find' || tab === 'preview') {
    return tab;
  }
  return 'preview';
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

export const DocScreen: React.FC = () => {
  const { id, jobId } = useParams<{ id?: string; jobId?: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const settings = useAppStore((state) => state.settings);
  const addToast = useAppStore((state) => state.addToast);

  const [doc, setDoc] = useState<AgreementDoc | null>(null);
  const [version, setVersion] = useState<Version | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeTab, setActiveTab] = useState<DocEditorTab>(() =>
    parseTabQueryParam(location.search)
  );
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [canUndo, setCanUndo] = useState<boolean>(false);

  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [renameOpen, setRenameOpen] = useState<boolean>(false);
  const [renameValue, setRenameValue] = useState<string>('');
  const [renameError, setRenameError] = useState<string>('');
  const [renaming, setRenaming] = useState<boolean>(false);

  const [deleteOpen, setDeleteOpen] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [checksOpen, setChecksOpen] = useState<boolean>(false);
  const [checksForGenerate, setChecksForGenerate] = useState<boolean>(false);
  const [pageSettingsOpen, setPageSettingsOpen] = useState<boolean>(false);
  const [saveTemplateOpen, setSaveTemplateOpen] = useState<boolean>(false);
  const [highlightedFieldIds, setHighlightedFieldIds] = useState<string[]>([]);
  const [focusedFieldId, setFocusedFieldId] = useState<string | null>(null);
  const [findUndoState, setFindUndoState] = useState<{
    docId: string;
    preReplaceSnapshot: FindReplaceSnapshot;
  } | null>(null);
  const [pendingScrollTarget, setPendingScrollTarget] = useState<{
    clauseId?: string;
    clauseNumber?: number;
  } | null>(null);

  const editorRef = useRef<AgreementEditorHandle | null>(null);
  const previewRef = useRef<PreviewTabHandle | null>(null);
  const editDirtyRef = useRef<boolean>(false);
  const latestContentRef = useRef<TiptapJSON | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const saveGenerationRef = useRef<number>(0);
  const committingRef = useRef<boolean>(false);
  const findUndoingRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);

  const docRef = useRef<AgreementDoc | null>(doc);
  const versionRef = useRef<Version | null>(version);
  const activeTabRef = useRef<DocEditorTab>(activeTab);

  docRef.current = doc;
  versionRef.current = version;
  activeTabRef.current = activeTab;

  const clearAutosaveTimer = useCallback((): void => {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
  }, []);

  const clearHighlightTimer = useCallback((): void => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
  }, []);

  const triggerHighlights = useCallback(
    (fieldIds: string[]): void => {
      clearHighlightTimer();
      setHighlightedFieldIds(fieldIds);
      if (fieldIds.length > 0) {
        highlightTimerRef.current = window.setTimeout(() => {
          highlightTimerRef.current = null;
          if (mountedRef.current) {
            setHighlightedFieldIds([]);
          }
        }, HIGHLIGHT_DURATION_MS);
      }
    },
    [clearHighlightTimer]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearAutosaveTimer();
      clearHighlightTimer();
    };
  }, [clearAutosaveTimer, clearHighlightTimer]);

  const loadDocument = useCallback(async (): Promise<void> => {
    if (!id) {
      setDoc(null);
      setVersion(null);
      return;
    }
    const foundDoc = await getDoc(id);
    if (!foundDoc) {
      setDoc(null);
      setVersion(null);
      return;
    }
    let foundVersion = await getLatestVersion(foundDoc.id);
    if (!foundVersion && foundDoc.currentVersionId) {
      foundVersion = await getVersion(foundDoc.currentVersionId);
    }
    setDoc(foundDoc);
    setVersion(foundVersion ?? null);
  }, [id]);

  useEffect(() => {
    let active = true;
    clearAutosaveTimer();
    clearHighlightTimer();
    editDirtyRef.current = false;
    latestContentRef.current = null;
    editorRef.current = null;
    saveGenerationRef.current += 1;
    setHighlightedFieldIds([]);
    setFocusedFieldId(null);
    setChecksOpen(false);
    setChecksForGenerate(false);
    setPageSettingsOpen(false);
    setSaveTemplateOpen(false);
    setFindUndoState(null);
    setPendingScrollTarget(null);
    setSaveState('idle');
    setCanUndo(false);
    setActiveTab(parseTabQueryParam(location.search));
    setLoading(true);

    void (async () => {
      try {
        await loadDocument();
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [id, loadDocument, clearAutosaveTimer, clearHighlightTimer, location.search]);

  useEffect(() => {
    if (activeTab !== 'edit' || !pendingScrollTarget || !doc) {
      return;
    }

    const scrollTarget = pendingScrollTarget;
    let attempts = 0;
    let timerId: number | null = null;

    const tryScroll = (): void => {
      if (!mountedRef.current || activeTabRef.current !== 'edit') {
        return;
      }
      let targetEl: Element | null = null;
      if (scrollTarget.clauseId) {
        targetEl = document.querySelector(`[data-clause-id="${scrollTarget.clauseId}"]`);
      }
      if (!targetEl && scrollTarget.clauseNumber !== undefined) {
        const formatted = formatClauseNumber(
          scrollTarget.clauseNumber,
          doc.pageSettings.numbering
        );
        targetEl =
          document.querySelector(`[data-clause-number="${formatted}"]`) ??
          document.querySelector(`[data-clause-number="${scrollTarget.clauseNumber}"]`);
      }

      if (targetEl) {
        if (typeof (targetEl as HTMLElement).scrollIntoView === 'function') {
          (targetEl as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        setPendingScrollTarget(null);
        return;
      }

      attempts += 1;
      if (attempts < 4) {
        timerId = window.setTimeout(tryScroll, 50);
      } else {
        setPendingScrollTarget(null);
      }
    };

    timerId = window.setTimeout(tryScroll, 0);
    return () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, [activeTab, pendingScrollTarget, doc]);

  const commitEditSessionIfDirty = useCallback(async (): Promise<void> => {
    if (activeTabRef.current !== 'edit' || committingRef.current) {
      return;
    }

    // Flush any pending 350ms editor debounce before checking editDirtyRef.
    editorRef.current?.flush();
    clearAutosaveTimer();

    if (!editDirtyRef.current) {
      return;
    }

    const currentDoc = docRef.current;
    const currentVersion = versionRef.current;
    if (!currentDoc || !currentVersion) {
      return;
    }

    const contentToCommit =
      editorRef.current?.getJSON() ?? latestContentRef.current ?? currentVersion.content;

    committingRef.current = true;
    editDirtyRef.current = false;
    saveGenerationRef.current += 1;

    try {
      const committed = await commitEditSessionVersion(
        currentDoc.id,
        contentToCommit,
        currentVersion.fields
      );
      latestContentRef.current = null;
      if (mountedRef.current) {
        setDoc(committed.doc);
        setVersion(committed.version);
        setSaveState('idle');
      }
      addToast({
        id: 'doc-version-saved',
        message: t('editor.savedVersion', { version: committed.version.number }),
        tone: 'success',
      });
    } catch {
      editDirtyRef.current = true;
      if (mountedRef.current) {
        addToast({
          message: t('common.error'),
          tone: 'danger',
        });
      }
    } finally {
      committingRef.current = false;
    }
  }, [addToast, clearAutosaveTimer, t]);

  const handleEditorReady = useCallback((api: AgreementEditorHandle): void => {
    editorRef.current = api;
    setCanUndo(api.canUndo());
  }, []);

  const syncCanUndo = useCallback((): void => {
    window.setTimeout(() => {
      if (!mountedRef.current || activeTabRef.current !== 'edit') {
        return;
      }
      const nextCanUndo = editorRef.current?.canUndo() ?? false;
      setCanUndo((prev) => (prev === nextCanUndo ? prev : nextCanUndo));
    }, 0);
  }, []);

  const handleEditorContentChange = useCallback(
    (nextContent: TiptapJSON): void => {
      latestContentRef.current = nextContent;
      editDirtyRef.current = true;
      setCanUndo(editorRef.current?.canUndo() ?? false);
      setSaveState((prev) => (prev === 'saved' ? 'idle' : prev));

      clearAutosaveTimer();
      const activeDoc = docRef.current;
      const activeVersion = versionRef.current;
      if (!activeDoc || !activeVersion) {
        return;
      }

      autosaveTimerRef.current = window.setTimeout(() => {
        autosaveTimerRef.current = null;
        const currentDoc = docRef.current;
        const currentVersion = versionRef.current;
        const contentToSave = latestContentRef.current;
        if (!currentDoc || !currentVersion || !contentToSave || !editDirtyRef.current) {
          return;
        }

        const gen = saveGenerationRef.current;
        setSaveState('saving');
        void autosaveWorkingVersion(currentDoc.id, contentToSave, currentVersion.fields)
          .then((result) => {
            if (!mountedRef.current || saveGenerationRef.current !== gen) {
              return;
            }
            setDoc(result.doc);
            setVersion(result.version);
            setSaveState('saved');
          })
          .catch(() => {
            if (mountedRef.current && saveGenerationRef.current === gen) {
              setSaveState('idle');
              addToast({
                message: t('common.error'),
                tone: 'danger',
              });
            }
          });
      }, AUTOSAVE_DELAY_MS);
    },
    [addToast, clearAutosaveTimer, t]
  );

  const handleBack = async (): Promise<void> => {
    if (activeTabRef.current === 'edit') {
      await commitEditSessionIfDirty();
    }
    const idx =
      typeof window !== 'undefined' &&
      typeof window.history.state === 'object' &&
      window.history.state !== null &&
      'idx' in window.history.state
        ? Number((window.history.state as { idx?: unknown }).idx ?? 0)
        : 0;
    if (idx > 0) {
      navigate(-1);
    } else {
      navigate('/documents');
    }
  };

  const handleUndoFindReplace = async (
    overrideState?: { docId: string; preReplaceSnapshot: FindReplaceSnapshot }
  ): Promise<void> => {
    const target = overrideState ?? findUndoState;
    if (!target || findUndoingRef.current) {
      return;
    }
    if (docRef.current && docRef.current.id !== target.docId) {
      return;
    }

    findUndoingRef.current = true;
    try {
      const { preReplaceSnapshot } = target;
      const restoreLabel = `Restored from v${preReplaceSnapshot.versionNumber}`;
      const restored = await restoreExactVersionSnapshot(
        target.docId,
        restoreLabel,
        preReplaceSnapshot.content,
        preReplaceSnapshot.fields
      );
      if (mountedRef.current) {
        setDoc(restored.doc);
        setVersion(restored.version);
        clearHighlightTimer();
        setHighlightedFieldIds([]);
        setFindUndoState(null);
      }
      addToast({
        id: 'find-replace-undone',
        message: t('find.undoneToast', { version: restored.version.number }),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      findUndoingRef.current = false;
    }
  };

  const handleTopBarUndo = (): void => {
    if (activeTab === 'edit') {
      if (!editorRef.current?.canUndo()) {
        return;
      }
      editorRef.current.undo();
      setCanUndo(editorRef.current.canUndo());
      return;
    }
    if (
      (activeTab === 'find' || activeTab === 'preview') &&
      findUndoState &&
      doc &&
      findUndoState.docId === doc.id
    ) {
      void handleUndoFindReplace();
    }
  };

  const checksSummary = useMemo(() => {
    if (!doc || !version) {
      return null;
    }
    return runDocumentChecks({
      doc,
      content: version.content,
      fields: version.fields,
    });
  }, [doc, version]);

  const pageCount = useMemo(() => {
    if (!doc || !version) {
      return 1;
    }
    const blocks = docToBlocks(version.content, {
      fields: version.fields,
      numbering: doc.pageSettings.numbering,
      showFieldUnderlines: true,
      docLang: doc.lang,
    });
    const pages = paginateBlocks(blocks, doc.pageSettings);
    return Math.max(1, pages.length);
  }, [doc, version]);

  const handleToggleStatus = async (): Promise<void> => {
    if (!doc) {
      return;
    }
    const nextStatus: DocStatus = doc.status === 'completed' ? 'draft' : 'completed';
    const updated = await updateDocStatus(doc.id, nextStatus);
    if (updated) {
      setDoc(updated);
      addToast({
        id: 'doc-status-updated',
        message: t('docView.statusUpdatedToast'),
        tone: 'success',
      });
    }
  };

  const handleToggleNumbering = async (): Promise<void> => {
    if (!doc) {
      return;
    }
    const nextNumbering: NumberingStyle =
      doc.pageSettings.numbering === 'latin' ? 'devanagari' : 'latin';
    setMenuOpen(false);
    try {
      const updated = await updateDocPageSettings(doc.id, { numbering: nextNumbering });
      if (updated) {
        setDoc(updated);
        addToast({
          id: 'doc-numbering-updated',
          message: t('docView.numberingToggle', {
            style:
              nextNumbering === 'devanagari'
                ? t('docView.numberingDevanagari')
                : t('docView.numberingLatin'),
          }),
          tone: 'success',
        });
      }
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const handleOpenRename = (): void => {
    if (!doc) {
      return;
    }
    setMenuOpen(false);
    setRenameValue(doc.title);
    setRenameError('');
    setRenameOpen(true);
  };

  const handleSubmitRename = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!doc) {
      return;
    }
    const cleaned = toNfc(renameValue).trim();
    if (cleaned.length === 0) {
      setRenameError(t('documents.renameRequired'));
      return;
    }
    setRenaming(true);
    try {
      const updated = await renameDoc(doc.id, cleaned);
      if (updated) {
        setDoc(updated);
      }
      setRenameOpen(false);
      addToast({
        message: t('documents.renamedToast'),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      setRenaming(false);
    }
  };

  const handleDuplicate = async (): Promise<void> => {
    if (!doc) {
      return;
    }
    setMenuOpen(false);
    if (activeTabRef.current === 'edit') {
      await commitEditSessionIfDirty();
    }
    try {
      const copy = await duplicateDoc(doc.id);
      addToast({
        message: t('documents.duplicatedToast', { title: copy.title }),
        tone: 'success',
      });
      navigate(`/doc/${copy.id}`);
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const handleConfirmDelete = async (): Promise<void> => {
    if (!doc) {
      return;
    }
    setDeleting(true);
    clearAutosaveTimer();
    editDirtyRef.current = false;
    try {
      await deleteDoc(doc.id);
      setDeleteOpen(false);
      addToast({
        message: t('documents.deletedToast'),
        tone: 'success',
      });
      navigate('/documents', { replace: true });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleTabSelect = async (tab: DocEditorTab): Promise<void> => {
    if (tab === activeTab) {
      return;
    }
    if (activeTab === 'edit') {
      await commitEditSessionIfDirty();
    }
    if (tab === 'edit' || tab === 'details') {
      clearHighlightTimer();
      setHighlightedFieldIds([]);
      setFindUndoState(null);
    }
    setCanUndo(false);
    setSaveState('idle');
    setActiveTab(tab);
  };

  const handleFindReplaceApplied = async (
    nextContent: TiptapJSON,
    nextFields: Field[],
    updatedFieldIds: string[],
    preReplaceSnapshot: FindReplaceSnapshot
  ): Promise<void> => {
    if (!doc) {
      return;
    }
    try {
      const committed = await commitFindReplaceVersion(doc.id, nextContent, nextFields);
      setDoc(committed.doc);
      setVersion(committed.version);
      if (updatedFieldIds.length > 0) {
        triggerHighlights(updatedFieldIds);
      }

      const undoPayload = {
        docId: doc.id,
        preReplaceSnapshot,
      };
      setFindUndoState(undoPayload);

      const count = preReplaceSnapshot.replacedCount;
      const message =
        count === 1
          ? t('find.replacedOneToast', { version: committed.version.number })
          : t('find.replacedManyToast', {
              count,
              version: committed.version.number,
            });

      addToast({
        id: 'find-replace-applied',
        message,
        tone: 'success',
        actionLabel: t('common.undo'),
        onAction: () => {
          void handleUndoFindReplace(undoPayload);
        },
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const handleJumpToIssue = (issue: CheckIssue): void => {
    setChecksOpen(false);
    if (issue.targetTab === 'details') {
      setFocusedFieldId(issue.fieldId ?? null);
      void handleTabSelect('details');
      return;
    }
    if (issue.clauseId || issue.clauseNumber !== undefined) {
      setPendingScrollTarget({
        clauseId: issue.clauseId,
        clauseNumber: issue.clauseNumber,
      });
    }
    void handleTabSelect('edit');
  };

  const handleOpenSaveAsTemplate = async (): Promise<void> => {
    setMenuOpen(false);
    if (activeTabRef.current === 'edit') {
      await commitEditSessionIfDirty();
    }
    setSaveTemplateOpen(true);
  };

  const handleApplyDetails = async (
    nextFields: Field[],
    changedFieldIds: string[],
    valueEditCount: number
  ): Promise<void> => {
    if (!doc || !version) {
      return;
    }
    try {
      const updated = applyFieldUpdates(
        version.content,
        nextFields,
        changedFieldIds,
        doc.lang
      );
      const committed = await commitDetailsVersion(
        doc.id,
        updated.content,
        updated.fields
      );
      setDoc(committed.doc);
      setVersion(committed.version);
      if (valueEditCount > 0) {
        triggerHighlights(changedFieldIds);
      }
      setActiveTab('preview');

      const message =
        valueEditCount > 0
          ? t('details.appliedToast', {
              detailsText:
                valueEditCount === 1
                  ? t('details.detailOne')
                  : t('details.detailMany', { count: valueEditCount }),
              placesText:
                updated.updatedPlaces === 1
                  ? t('details.placeOne')
                  : t('details.placeMany', { count: updated.updatedPlaces }),
              version: committed.version.number,
            })
          : t('details.confirmedToast', { version: committed.version.number });

      addToast({
        id: 'details-applied',
        message,
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const handleScanDetails = async (): Promise<void> => {
    if (!doc || !version) {
      return;
    }
    try {
      if (version.fields.length === 0) {
        const detected = detectFieldsInDoc(version.content, { docLang: doc.lang });
        if (detected.fields.length === 0) {
          addToast({
            id: 'details-scan-empty',
            message: t('details.scanNoNewToast'),
            tone: 'info',
          });
          return;
        }
        const committed = await commitDetailsVersion(
          doc.id,
          detected.content,
          detected.fields
        );
        setDoc(committed.doc);
        setVersion(committed.version);
        addToast({
          id: 'details-scanned',
          message: t('details.scannedToast', { count: detected.fields.length }),
          tone: 'success',
        });
        return;
      }

      const detected = detectFieldsInDoc(version.content, { docLang: doc.lang });
      const existingRoles = new Set(version.fields.map((f) => f.role));
      const newFieldsToAdd = detected.fields.filter(
        (f) => f.role !== 'custom' && !existingRoles.has(f.role) && f.value.trim().length > 0
      );

      if (newFieldsToAdd.length === 0) {
        addToast({
          id: 'details-scan-empty',
          message: t('details.scanNoNewToast'),
          tone: 'info',
        });
        return;
      }

      let nextContent = version.content;
      let nextFields = version.fields;
      for (const item of newFieldsToAdd) {
        const marked = markSelectedTextAsField(nextContent, nextFields, {
          phrase: item.value,
          role: item.role,
          label: item.label,
          kind: item.kind,
          markAllOccurrences: true,
        });
        nextContent = marked.content;
        nextFields = marked.fields;
      }

      const committed = await commitDetailsVersion(doc.id, nextContent, nextFields);
      setDoc(committed.doc);
      setVersion(committed.version);
      addToast({
        id: 'details-scanned',
        message: t('details.scannedToast', { count: newFieldsToAdd.length }),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const handleAddDetail = async (input: MarkSelectedTextInput): Promise<void> => {
    if (!doc || !version) {
      return;
    }
    try {
      const marked = markSelectedTextAsField(version.content, version.fields, input);
      const committed = await commitDetailsVersion(
        doc.id,
        marked.content,
        marked.fields
      );
      setDoc(committed.doc);
      setVersion(committed.version);
      if (marked.placesMarked > 0) {
        triggerHighlights([marked.field.id]);
      }
      addToast({
        id: 'detail-added',
        message: t('details.addedDetailToast', { version: committed.version.number }),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const handleSavePageSettings = async (nextSettings: Partial<PageSettings>): Promise<void> => {
    if (!doc) {
      return;
    }
    try {
      const updated = await updateDocPageSettings(doc.id, nextSettings);
      if (updated) {
        setDoc(updated);
        addToast({
          id: 'page-settings-saved',
          message: t('pageSettings.savedToast'),
          tone: 'success',
        });
      }
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const handleSaveInlineBlockEdit = async (
    blockId: string,
    nextText: string
  ): Promise<void> => {
    if (!doc || !version) {
      return;
    }
    const nextContent = updatePreviewBlockText(version.content, blockId, nextText);
    if (!nextContent) {
      return;
    }
    try {
      const committed = await commitEditSessionVersion(
        doc.id,
        nextContent,
        version.fields
      );
      setDoc(committed.doc);
      setVersion(committed.version);
      addToast({
        id: 'preview-block-saved',
        message: t('preview.blockSavedToast', { version: committed.version.number }),
        tone: 'success',
      });
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    }
  };

  const handleOpenChecks = (options?: { forGenerate?: boolean }): void => {
    setChecksForGenerate(Boolean(options?.forGenerate));
    setChecksOpen(true);
  };

  const handleJumpToEditFromPreview = (target?: {
    clauseId?: string;
    clauseNumber?: number;
  }): void => {
    if (target && (target.clauseId || target.clauseNumber !== undefined)) {
      setPendingScrollTarget(target);
    }
    void handleTabSelect('edit');
  };

  const handleJumpToDetailsFromPreview = (fieldId?: string): void => {
    setFocusedFieldId(fieldId ?? null);
    void handleTabSelect('details');
  };

  const handlePdfGenerated = (nextDoc: AgreementDoc, nextVersion: Version): void => {
    setDoc(nextDoc);
    setVersion(nextVersion);
  };

  if (jobId && !id) {
    return (
      <div className="as-page as-page--no-nav">
        <header className="as-page-header__row">
          <IconButton
            aria-label={t('common.back')}
            variant="surface"
            size="md"
            icon={<ArrowLeft size={20} />}
            onClick={() => void handleBack()}
          />
          <h1 className="as-title" style={{ flex: 1 }}>
            {t('upload.sheetTitle')}
          </h1>
        </header>

        <Card padding="sm">
          <EmptyState
            icon={<Info size={24} />}
            title={t('upload.sheetTitle')}
            description={t('upload.phase3Notice')}
            actionLabel={t('docView.backToDocuments')}
            onAction={() => navigate('/documents')}
            secondaryActionLabel={t('nav.templates')}
            onSecondaryAction={() => navigate('/templates')}
          />
        </Card>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="as-page as-page--no-nav">
        <SkeletonCard rows={2} />
        <SkeletonCard rows={6} />
      </div>
    );
  }

  if (!doc || !version) {
    return (
      <div className="as-page as-page--no-nav">
        <header className="as-page-header__row">
          <IconButton
            aria-label={t('common.back')}
            variant="surface"
            size="md"
            icon={<ArrowLeft size={20} />}
            onClick={() => void handleBack()}
          />
          <h1 className="as-title" style={{ flex: 1 }}>
            {t('nav.documents')}
          </h1>
        </header>

        <Card padding="sm">
          <EmptyState
            icon={<FileText size={24} />}
            title={t('docView.notFoundTitle')}
            description={t('docView.notFoundDesc')}
            actionLabel={t('docView.backToDocuments')}
            onAction={() => navigate('/documents')}
          />
        </Card>
      </div>
    );
  }

  const pagesLabel =
    pageCount === 1
      ? t('common.page')
      : t('common.pages', { count: pageCount });
  const versionLabel = t('common.version', { version: version.number });
  const subtitleText = t('docView.subtitle', {
    lang: getLangLabel(doc.lang, t),
    pages: pagesLabel,
    version: versionLabel,
  });

  const canFindUndo =
    (activeTab === 'find' || activeTab === 'preview') &&
    findUndoState !== null &&
    findUndoState.docId === doc.id;
  const isTopBarUndoEnabled = activeTab === 'edit' ? canUndo : canFindUndo;

  const currentNumberingLabel =
    doc.pageSettings.numbering === 'devanagari'
      ? t('docView.numberingDevanagari')
      : t('docView.numberingLatin');
  const nextNumberingLabel =
    doc.pageSettings.numbering === 'latin'
      ? t('docView.numberingDevanagari')
      : t('docView.numberingLatin');

  const tabItems: Array<{
    key: DocEditorTab;
    label: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'details',
      label: t('docView.tabDetails'),
      icon: <SlidersHorizontal size={20} strokeWidth={2} aria-hidden="true" />,
    },
    {
      key: 'edit',
      label: t('docView.tabEdit'),
      icon: <PencilLine size={20} strokeWidth={2} aria-hidden="true" />,
    },
    {
      key: 'find',
      label: t('docView.tabFind'),
      icon: <Search size={20} strokeWidth={2} aria-hidden="true" />,
    },
    {
      key: 'preview',
      label: t('docView.tabPreview'),
      icon: <Eye size={20} strokeWidth={2} aria-hidden="true" />,
    },
  ];

  return (
    <div className={`as-doc-page${activeTab === 'edit' ? ' as-doc-page--edit' : ''}`}>
      <header className="as-doc-topbar no-print">
        <div className="as-doc-topbar__row">
          <IconButton
            aria-label={t('common.back')}
            variant="ghost"
            size="sm"
            icon={<ArrowLeft size={20} strokeWidth={2} />}
            onClick={() => void handleBack()}
          />

          <div className="as-doc-topbar__titles">
            <button
              type="button"
              className="as-doc-topbar__title-btn"
              onClick={handleOpenRename}
            >
              <span className="as-doc-topbar__title-text">{doc.title}</span>
              <Edit3 size={14} className="as-muted" aria-hidden="true" />
            </button>
            <div className="as-doc-topbar__subtitle-row">
              <p className="as-doc-topbar__subtitle tabular-nums">{subtitleText}</p>
              {activeTab === 'edit' && saveState !== 'idle' ? (
                <span
                  role="status"
                  className={`as-doc-save-badge as-doc-save-badge--${saveState}`}
                >
                  {saveState === 'saving' ? t('editor.saving') : t('editor.saved')}
                </span>
              ) : null}
            </div>
          </div>

          <div className="as-doc-topbar__actions">
            <IconButton
              aria-label={t('docView.undo')}
              variant="ghost"
              size="sm"
              icon={<Undo2 size={20} strokeWidth={2} />}
              disabled={!isTopBarUndoEnabled}
              onClick={handleTopBarUndo}
            />

            <IconButton
              aria-label={t('docView.moreMenu')}
              variant="ghost"
              size="sm"
              icon={<MoreVertical size={20} strokeWidth={2} />}
              onClick={() => setMenuOpen(true)}
            />
          </div>
        </div>

        <div className="as-doc-topbar__status-row">
          <Pill
            tone={doc.status === 'completed' ? 'success' : 'warning'}
            size="sm"
            dot
          >
            {doc.status === 'completed' ? t('common.completed') : t('common.draft')}
          </Pill>

          <Button
            variant="outline"
            size="sm"
            leftIcon={<CheckCircle2 size={16} />}
            onClick={() => void handleToggleStatus()}
          >
            {doc.status === 'completed'
              ? t('docView.markDraft')
              : t('docView.markCompleted')}
          </Button>
        </div>
      </header>

      <main className={`as-doc-body${activeTab === 'edit' ? ' as-doc-body--edit' : ''}`}>
        {activeTab === 'edit' ? (
          <div
            className="as-doc-edit-pane"
            onInput={syncCanUndo}
            onKeyUp={syncCanUndo}
            onClick={syncCanUndo}
          >
            <AgreementEditor
              key={doc.id}
              initialContent={version.content}
              fields={version.fields}
              docLang={doc.lang}
              numbering={doc.pageSettings.numbering}
              typingMode={settings.typingMode}
              onContentChange={handleEditorContentChange}
              onEditorReady={handleEditorReady}
            />
          </div>
        ) : activeTab === 'find' ? (
          <FindTab
            doc={doc}
            version={version}
            onReplaceApplied={handleFindReplaceApplied}
          />
        ) : activeTab === 'details' ? (
          <DetailsTab
            doc={doc}
            version={version}
            focusedFieldId={focusedFieldId}
            onClearFocusedField={() => setFocusedFieldId(null)}
            onApplyUpdates={handleApplyDetails}
            onScanDetails={handleScanDetails}
            onAddDetail={handleAddDetail}
          />
        ) : (
          <PreviewTab
            ref={previewRef}
            doc={doc}
            version={version}
            checksSummary={checksSummary}
            highlightedFieldIds={highlightedFieldIds}
            onOpenChecks={handleOpenChecks}
            onOpenPageSettings={() => setPageSettingsOpen(true)}
            onJumpToEdit={handleJumpToEditFromPreview}
            onJumpToDetails={handleJumpToDetailsFromPreview}
            onSaveInlineBlockEdit={handleSaveInlineBlockEdit}
            onPdfGenerated={handlePdfGenerated}
          />
        )}
      </main>

      <div
        className="as-doc-bottom-tabs no-print"
        role="tablist"
        aria-label={doc.title}
      >
        {tabItems.map((item) => {
          const isActive = activeTab === item.key;
          return (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`as-doc-bottom-tab${isActive ? ' as-doc-bottom-tab--active' : ''}`}
              onClick={() => void handleTabSelect(item.key)}
            >
              <span className="as-doc-bottom-tab__icon">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <Sheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        title={t('docView.moreMenu')}
      >
        <div className="as-sheet-list">
          <p className="as-sheet-doc-label">{doc.title}</p>

          <button
            type="button"
            className="as-sheet-action-btn"
            onClick={handleOpenRename}
          >
            <Edit3 size={18} strokeWidth={2} aria-hidden="true" />
            <span>{t('common.rename')}</span>
          </button>

          <button
            type="button"
            className="as-sheet-action-btn as-sheet-action-btn--split"
            onClick={() => void handleToggleNumbering()}
          >
            <span className="as-sheet-action-btn__lead">
              <Hash size={18} strokeWidth={2} aria-hidden="true" />
              <span>{t('docView.numberingToggle', { style: currentNumberingLabel })}</span>
            </span>
            <Pill tone="primary" size="sm">
              {nextNumberingLabel}
            </Pill>
          </button>

          <button
            type="button"
            className="as-sheet-action-btn"
            onClick={() => {
              setMenuOpen(false);
              void handleToggleStatus();
            }}
          >
            <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
            <span>
              {doc.status === 'completed'
                ? t('docView.markDraft')
                : t('docView.markCompleted')}
            </span>
          </button>

          <button
            type="button"
            className="as-sheet-action-btn"
            onClick={() => {
              setMenuOpen(false);
              setPageSettingsOpen(true);
            }}
          >
            <SlidersHorizontal size={18} strokeWidth={2} aria-hidden="true" />
            <span>{t('preview.pageSettings')}</span>
          </button>

          <button
            type="button"
            className="as-sheet-action-btn"
            onClick={() => {
              setMenuOpen(false);
              navigate(`/doc/${doc.id}/versions`);
            }}
          >
            <History size={18} strokeWidth={2} aria-hidden="true" />
            <span>{t('versions.title')}</span>
          </button>

          <button
            type="button"
            className="as-sheet-action-btn"
            onClick={() => void handleOpenSaveAsTemplate()}
          >
            <BookmarkPlus size={18} strokeWidth={2} aria-hidden="true" />
            <span>{t('templates.saveAsTemplateAction')}</span>
          </button>

          <button
            type="button"
            className="as-sheet-action-btn"
            onClick={() => void handleDuplicate()}
          >
            <Copy size={18} strokeWidth={2} aria-hidden="true" />
            <span>{t('common.duplicate')}</span>
          </button>

          <button
            type="button"
            className="as-sheet-action-btn"
            onClick={() => {
              setMenuOpen(false);
              navigate('/dev/pdf-test');
            }}
          >
            <FileCheck2 size={18} strokeWidth={2} aria-hidden="true" />
            <span>{t('settings.pdfEngineTest')}</span>
          </button>

          <button
            type="button"
            className="as-sheet-action-btn as-sheet-action-btn--danger"
            onClick={() => {
              setMenuOpen(false);
              setDeleteOpen(true);
            }}
          >
            <Trash2 size={18} strokeWidth={2} aria-hidden="true" />
            <span>{t('common.delete')}</span>
          </button>
        </div>
      </Sheet>

      <Modal
        open={renameOpen}
        onClose={() => {
          setRenameOpen(false);
          setRenameError('');
        }}
        title={t('documents.renameTitle')}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRenameOpen(false);
                setRenameError('');
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              size="sm"
              type="submit"
              form="doc-view-rename-form"
              loading={renaming}
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form
          id="doc-view-rename-form"
          className="as-form-stack"
          onSubmit={(e) => void handleSubmitRename(e)}
        >
          <TextField
            label={t('documents.renameLabel')}
            placeholder={t('documents.renamePlaceholder')}
            value={renameValue}
            onChange={(val) => {
              setRenameValue(val);
              if (renameError) {
                setRenameError('');
              }
            }}
            error={renameError}
            clearable
            required
            autoFocus
          />
        </form>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title={t('documents.deleteConfirmTitle')}
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              autoFocus
              onClick={() => setDeleteOpen(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              {t('documents.deleteConfirmButton')}
            </Button>
          </>
        }
      >
        <p className="as-modal-copy">
          {t('documents.deleteConfirmBody', { title: doc.title })}
        </p>
      </Modal>

      {checksSummary ? (
        <ChecksSheet
          open={checksOpen}
          onClose={() => {
            setChecksOpen(false);
            setChecksForGenerate(false);
          }}
          summary={checksSummary}
          onJumpToIssue={handleJumpToIssue}
          canOverrideGenerate={checksForGenerate}
          onGenerateAnyway={() => {
            void previewRef.current?.generatePdf(true);
          }}
        />
      ) : null}

      <PageSettingsSheet
        open={pageSettingsOpen}
        onClose={() => setPageSettingsOpen(false)}
        pageSettings={doc.pageSettings}
        onSave={handleSavePageSettings}
      />

      <SaveAsTemplateModal
        open={saveTemplateOpen}
        onClose={() => setSaveTemplateOpen(false)}
        docId={doc.id}
        defaultName={doc.title}
        content={version.content}
        fields={version.fields}
      />
    </div>
  );
};

export default DocScreen;

import React, { useEffect, useState } from 'react';
import { createTemplateFromDoc } from '../../db';
import { useTranslation } from '../../i18n';
import { toNfc } from '../../lib';
import type { Field, Template, TiptapJSON } from '../../model/types';
import { useAppStore } from '../../store/useAppStore';
import { Button, Modal, TextField } from '../../ui';

export interface SaveAsTemplateModalProps {
  open: boolean;
  onClose: () => void;
  docId: string | null;
  defaultName: string;
  content?: TiptapJSON;
  fields?: Field[];
  onSaved?: (template: Template) => void;
}

export const SaveAsTemplateModal: React.FC<SaveAsTemplateModalProps> = ({
  open,
  onClose,
  docId,
  defaultName,
  content,
  fields,
  onSaved,
}) => {
  const { t } = useTranslation();
  const addToast = useAppStore((state) => state.addToast);

  const [templateName, setTemplateName] = useState<string>('');
  const [nameError, setNameError] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);

  useEffect(() => {
    if (open) {
      setTemplateName(toNfc(defaultName));
      setNameError('');
      setSaving(false);
    }
  }, [open, defaultName]);

  const handleSubmit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    if (!docId || saving) {
      return;
    }

    const cleaned = toNfc(templateName).trim();
    if (cleaned.length === 0) {
      setNameError(t('templates.templateNameRequired'));
      return;
    }

    setSaving(true);
    try {
      const created = await createTemplateFromDoc(docId, cleaned, content, fields);
      addToast({
        id: 'saved-as-template',
        message: t('templates.savedAsTemplateToast'),
        tone: 'success',
      });
      onSaved?.(created);
      onClose();
    } catch {
      addToast({
        message: t('common.error'),
        tone: 'danger',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        setNameError('');
        onClose();
      }}
      title={t('templates.saveModalTitle')}
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setNameError('');
              onClose();
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            size="sm"
            type="submit"
            form="save-as-template-form"
            loading={saving}
          >
            {t('common.save')}
          </Button>
        </>
      }
    >
      <form
        id="save-as-template-form"
        className="as-form-stack"
        onSubmit={(e) => void handleSubmit(e)}
      >
        <p className="as-modal-copy">{t('templates.saveModalDesc')}</p>
        <TextField
          label={t('templates.templateNameLabel')}
          placeholder={t('templates.templateNamePlaceholder')}
          value={templateName}
          onChange={(val) => {
            setTemplateName(val);
            if (nameError) {
              setNameError('');
            }
          }}
          error={nameError}
          clearable
          required
          autoFocus
        />
      </form>
    </Modal>
  );
};

export default SaveAsTemplateModal;

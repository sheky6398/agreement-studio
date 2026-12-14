import React from 'react';
import { Lock } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from '../../i18n';
import { useImportStore } from '../../store/useImportStore';
import { Button, Modal } from '../../ui';

export interface OriginalSafeModalProps {
  open: boolean;
  jobId: string;
  docId: string;
}

export const OriginalSafeModal: React.FC<OriginalSafeModalProps> = ({
  open,
  jobId,
  docId,
}) => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const dismissOriginalSafe = useImportStore((state) => state.dismissOriginalSafe);

  const handleOpenEditor = (): void => {
    dismissOriginalSafe(jobId);
    navigate(`/doc/${docId}?tab=edit`);
  };

  return (
    <Modal
      open={open}
      onClose={handleOpenEditor}
      title={t('originalSafe.title')}
      footer={
        <Button variant="primary" size="md" fullWidth onClick={handleOpenEditor}>
          {t('originalSafe.openEditor')}
        </Button>
      }
    >
      <div className="as-original-safe">
        <div className="as-original-safe__icon" aria-hidden="true">
          <Lock size={28} strokeWidth={2} />
        </div>
        <p className="as-modal-copy">{t('originalSafe.body')}</p>
      </div>
    </Modal>
  );
};

export default OriginalSafeModal;

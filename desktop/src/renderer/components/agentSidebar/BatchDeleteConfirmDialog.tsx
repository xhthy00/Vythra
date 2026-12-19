import { ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import React from 'react';

import { i18nService } from '../../services/i18n';
import DeleteConfirmDialog from '../common/DeleteConfirmDialog';

interface BatchDeleteConfirmDialogProps {
  count: number;
  onDelete: () => Promise<void>;
  onClose: () => void;
  onCancel: () => void;
  onSubmit?: () => void;
}

const BatchDeleteConfirmDialog: React.FC<BatchDeleteConfirmDialogProps> = ({
  count,
  onDelete,
  onClose,
  onCancel,
  onSubmit,
}) => (
  <DeleteConfirmDialog
    title={i18nService.t('batchDeleteConfirmTitle')}
    description={i18nService.t('batchDeleteConfirmMessage').replace('{count}', String(count))}
    confirmLabel={i18nService.t('batchDeleteConfirmAction')}
    busyLabel={i18nService.t('deletingTask')}
    cancelLabel={i18nService.t('cancel')}
    closeLabel={i18nService.t('close')}
    errorFallback={i18nService.t('deleteTaskFailed')}
    acknowledgeLabel={i18nService.t('batchDeleteAcknowledgement')}
    className="max-w-[440px]"
    onConfirm={onDelete}
    onClose={onClose}
    onCancel={onCancel}
    onSubmit={onSubmit}
  >
    <div className="mt-3.5 flex items-start gap-2 rounded-2xl border border-warning/25 bg-warning/10 px-4 py-3">
      <ExclamationTriangleIcon
        aria-hidden="true"
        className="mt-[3px] h-4 w-4 shrink-0 text-warning"
      />
      <p className="text-sm leading-[22px] text-foreground">
        {i18nService.t('batchDeleteWarning')}
      </p>
    </div>
  </DeleteConfirmDialog>
);

export default BatchDeleteConfirmDialog;

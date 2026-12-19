import React, { useEffect, useRef } from 'react';

import { i18nService } from '../../services/i18n';
import { store } from '../../store';
import { sameAccountContext } from '../../store/accountSessionBoundary';
import DeleteConfirmDialog from '../common/DeleteConfirmDialog';

interface AgentTaskDeleteDialogProps {
  taskTitle: string;
  onDelete: () => Promise<void>;
  onClose: () => void;
  onSubmit?: () => void;
  onCancel?: () => void;
}

const AgentTaskDeleteDialog: React.FC<AgentTaskDeleteDialogProps> = ({
  taskTitle,
  onDelete,
  onClose,
  onSubmit,
  onCancel,
}) => {
  const account = useRef(store.getState().auth);
  const active = useRef(true);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    active.current = true;
    const checkAccount = () => {
      if (active.current && !sameAccountContext(account.current, store.getState().auth)) {
        active.current = false;
        close.current();
      }
    };
    const unsubscribe = store.subscribe(checkAccount);
    checkAccount();
    return () => {
      active.current = false;
      unsubscribe();
    };
  }, []);

  const current = () =>
    active.current && sameAccountContext(account.current, store.getState().auth);
  const displayedTitle = taskTitle.trim() || i18nService.t('deleteTaskUntitled');

  return (
    <DeleteConfirmDialog
      title={i18nService.t('deleteTaskConfirmTitle')}
      description={i18nService.t('deleteTaskConfirmMessage')}
      confirmLabel={i18nService.t('deleteTaskConfirmAction')}
      busyLabel={i18nService.t('deletingTask')}
      cancelLabel={i18nService.t('cancel')}
      closeLabel={i18nService.t('close')}
      errorFallback={i18nService.t('deleteTaskFailed')}
      className="max-w-[420px]"
      canConfirm={current}
      onConfirm={async () => {
        if (current()) await onDelete();
      }}
      onSubmit={() => {
        if (current()) onSubmit?.();
      }}
      onCancel={() => {
        if (current()) onCancel?.();
      }}
      onClose={onClose}
    >
      <div className="mt-3.5 rounded-2xl border border-border bg-surface-raised px-4 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs text-secondary">{i18nService.t('deleteTaskTargetLabel')}</span>
          <span className="shrink-0 text-xs font-medium text-destructive">
            {i18nService.t('deleteTaskPermanentReminder')}
          </span>
        </div>
        <p
          className="mt-1.5 line-clamp-2 break-words text-sm font-semibold leading-6 text-foreground"
          title={displayedTitle}
        >
          {displayedTitle}
        </p>
        <p className="mt-1 text-xs leading-5 text-secondary">
          {i18nService.t('deleteTaskTargetImpact')}
        </p>
      </div>
    </DeleteConfirmDialog>
  );
};

export default AgentTaskDeleteDialog;

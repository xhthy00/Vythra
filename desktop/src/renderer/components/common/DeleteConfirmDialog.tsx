import { ExclamationTriangleIcon, XMarkIcon } from '@heroicons/react/24/outline';
import React, { useEffect, useId, useRef, useState } from 'react';

import Modal from './Modal';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export interface DeleteConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  busyLabel: string;
  cancelLabel: string;
  closeLabel: string;
  errorFallback: string;
  acknowledgeLabel?: string;
  className?: string;
  children?: React.ReactNode;
  /** Prevent a confirmation from starting after its originating context became stale. */
  canConfirm?: () => boolean;
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
  onCancel?: () => void;
  onSubmit?: () => void;
}

/**
 * Shared destructive confirmation used by task and bulk-task deletion.
 * It owns the irreversible-action copy, async lifecycle, error state and focus
 * contract while callers describe the object and consequences in `children`.
 */
const DeleteConfirmDialog: React.FC<DeleteConfirmDialogProps> = ({
  title,
  description,
  confirmLabel,
  busyLabel,
  cancelLabel,
  closeLabel,
  errorFallback,
  acknowledgeLabel,
  className = '',
  children,
  canConfirm,
  onConfirm,
  onClose,
  onCancel,
  onSubmit,
}) => {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const pending = useRef(false);
  const active = useRef(true);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descriptionId = useId();
  const needsAcknowledgement = acknowledgeLabel !== undefined;

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    if (document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
    cancelButtonRef.current?.focus();
    return () => {
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target?.isConnected) {
        target.focus({ preventScroll: true });
      }
    };
  }, []);

  const dismiss = () => {
    if (pending.current || !active.current) return;
    onCancel?.();
    onClose();
  };

  const confirm = async () => {
    if (
      pending.current ||
      !active.current ||
      (needsAcknowledgement && !acknowledged) ||
      canConfirm?.() === false
    ) {
      return;
    }
    pending.current = true;
    setDeleting(true);
    setError(null);
    try {
      onSubmit?.();
      await onConfirm();
      if (active.current) onClose();
    } catch (failure) {
      if (active.current) {
        setError(failure instanceof Error && failure.message ? failure.message : errorFallback);
      }
    } finally {
      if (active.current) {
        pending.current = false;
        setDeleting(false);
      }
    }
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const focusable = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    );
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <Modal
      onClose={dismiss}
      onEscape={dismiss}
      overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-black/35 px-4 py-6 backdrop-blur-[2px] animate-fade-in motion-reduce:animate-none"
      className={`mx-4 w-full overflow-hidden rounded-[28px] bg-surface text-surface-foreground shadow-modal animate-fade-in motion-reduce:animate-none ${className}`}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        onKeyDown={handleKeyDown}
        className="p-6 outline-none"
      >
        <div className="flex items-start justify-between gap-3">
          <h2
            id={titleId}
            className="flex min-w-0 items-start gap-2 text-base font-medium leading-6 text-foreground"
          >
            <ExclamationTriangleIcon
              aria-hidden="true"
              className="mt-[3px] h-[18px] w-[18px] shrink-0 text-warning"
            />
            <span className="min-w-0 break-words">{title}</span>
          </h2>
          <button
            type="button"
            disabled={deleting}
            onClick={dismiss}
            aria-label={closeLabel}
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface-raised hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <XMarkIcon aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>

        <p id={descriptionId} className="mt-2.5 text-sm leading-[22px] text-secondary">
          {description}
        </p>

        {children}

        {acknowledgeLabel !== undefined && (
          <label className="mt-3.5 flex items-start gap-2 text-sm leading-[22px] text-foreground">
            <input
              type="checkbox"
              checked={acknowledged}
              disabled={deleting}
              onChange={event => setAcknowledged(event.target.checked)}
              className="mt-[3px] h-4 w-4 shrink-0 cursor-pointer accent-destructive disabled:cursor-not-allowed"
            />
            <span>{acknowledgeLabel}</span>
          </label>
        )}

        {error && (
          <p role="alert" className="mt-3 break-words text-sm leading-5 text-destructive">
            {error}
          </p>
        )}

        <div className="mt-6 flex items-center justify-end gap-2">
          <button
            ref={cancelButtonRef}
            type="button"
            disabled={deleting}
            onClick={dismiss}
            className="inline-flex h-9 min-w-[60px] items-center justify-center rounded-xl border border-input bg-transparent px-3.5 text-sm text-foreground transition-colors hover:bg-surface-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={deleting || (needsAcknowledgement && !acknowledged)}
            aria-busy={deleting}
            onClick={() => {
              void confirm();
            }}
            className="inline-flex h-9 min-w-[88px] items-center justify-center rounded-xl bg-destructive px-4 text-sm font-medium text-destructive-foreground transition-colors hover:bg-destructive/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {deleting ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default DeleteConfirmDialog;

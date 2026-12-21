import { CpuChipIcon, ExclamationTriangleIcon } from '@heroicons/react/24/outline';
import { useMemo, useState } from 'react';

import {
  CuaApprovalDecision,
  type CuaApprovalDisplay,
  type CuaApprovalRequest,
} from '../../../../shared/computerUse/native';
import { coworkService } from '../../../services/cowork';
import { i18nService } from '../../../services/i18n';
import type { CoworkPermissionRequest, CoworkPermissionResult } from '../../../types/cowork';

interface CuaApprovalDockProps {
  sessionId: string;
  permissions: CoworkPermissionRequest[];
}

const t = (key: string) => i18nService.t(key);

function localizedCopy(
  display: CuaApprovalDisplay | undefined,
  field: keyof CuaApprovalDisplay,
  fallback: string,
): string {
  const language = i18nService.getLanguage();
  const copy = display?.[field];
  return copy?.[language] ?? copy?.[language === 'zh' ? 'en' : 'zh'] ?? copy?.en ?? fallback;
}

/**
 * Local-only rendering for DSH's structured `approval` intent. This card
 * deliberately offers no free-text, skip, or option-order-based controls.
 */
export default function CuaApprovalDock({ sessionId, permissions }: CuaApprovalDockProps) {
  const requests = useMemo(
    () => permissions.filter(
      (permission) => permission.sessionId === sessionId && permission.cuaApproval !== undefined,
    ),
    [permissions, sessionId],
  );
  const active = requests[0];
  if (!active?.cuaApproval) return null;
  return (
    <CuaApprovalCard
      key={active.requestId}
      requestId={active.requestId}
      approval={active.cuaApproval}
      queueCount={requests.length}
    />
  );
}

export function CuaApprovalCard({
  requestId,
  approval,
  queueCount,
  onRespond,
}: {
  requestId: string;
  approval: CuaApprovalRequest;
  queueCount: number;
  onRespond?: (requestId: string, result: CoworkPermissionResult) => Promise<boolean | void> | boolean | void;
}) {
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = localizedCopy(approval.display, 'question', approval.question);
  const detail = localizedCopy(approval.display, 'detail', approval.detail);
  const allowLabel = localizedCopy(approval.display, 'approve', t('cuaApprovalAllow'));

  const respond = async (decision: (typeof CuaApprovalDecision)[keyof typeof CuaApprovalDecision]) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const resultPayload: CoworkPermissionResult = {
        behavior: 'allow',
        updatedInput: {
          cuaApprovalAction: decision,
          cuaApprovalRemember: approval.allowRemember && remember,
        },
      };
      const result = await (onRespond
        ? onRespond(requestId, resultPayload)
        : coworkService.respondToPermission(requestId, resultPayload));
      if (result === false) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="rounded-2xl border border-border bg-surface p-4 shadow-subtle"
      aria-label={t('cuaApprovalTitle')}
      aria-busy={busy}
    >
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/15 text-amber-700 dark:text-amber-300">
          <CpuChipIcon className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-secondary">{t('cuaApprovalTitle')}</span>
            {approval.subjectName && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-raised px-2 py-0.5 text-xs font-medium text-foreground">
                {approval.subjectIcon && (
                  <img
                    src={approval.subjectIcon}
                    alt=""
                    aria-hidden="true"
                    className="h-3.5 w-3.5 rounded-sm object-contain"
                  />
                )}
                {approval.subjectName}
              </span>
            )}
          </div>
          <h2 className="mt-1 text-sm font-semibold leading-5 text-foreground">{title}</h2>
          <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-secondary">{detail}</p>
        </div>
      </div>

      {approval.allowRemember && (
        <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-secondary">
          <input
            type="checkbox"
            checked={remember}
            disabled={busy}
            onChange={(event) => setRemember(event.target.checked)}
            className="h-3.5 w-3.5 rounded border-border"
          />
          {t('cuaApprovalRemember')}
        </label>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void respond(CuaApprovalDecision.Allow)}
          className="inline-flex h-8 items-center justify-center rounded-lg bg-action px-3 text-xs font-medium text-action-foreground transition-colors hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? t('cuaApprovalSubmitting') : allowLabel}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void respond(CuaApprovalDecision.Deny)}
          className="inline-flex h-8 items-center justify-center rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground transition-colors hover:bg-surface-raised disabled:cursor-not-allowed disabled:opacity-50"
        >
          {t('cuaApprovalDeny')}
        </button>
        {queueCount > 1 && (
          <span className="ml-auto text-xs text-secondary">
            {t('cuaApprovalQueue').replace('{count}', String(queueCount - 1))}
          </span>
        )}
      </div>
      {failed && (
        <p role="alert" className="mt-2 flex items-center gap-1 text-xs text-red-600 dark:text-red-400">
          <ExclamationTriangleIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('cuaApprovalFailed')}
        </p>
      )}
    </section>
  );
}

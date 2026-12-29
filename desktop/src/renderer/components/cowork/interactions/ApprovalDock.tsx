import { useMemo, useRef, useState } from 'react';

import type { DshApprovalAdvice } from '../../../../shared/dshEngine/auxiliarySettings';
import { isDshApprovalRequestId } from '../../../../shared/dshEngine/hostConstants';
import { coworkService } from '../../../services/cowork';
import { i18nService } from '../../../services/i18n';
import type { CoworkPermissionRequest, CoworkPermissionResult } from '../../../types/cowork';
import ApprovalCard from './ApprovalCard';
import {
  ApprovalCardVariant,
  getSessionApprovalDockRequests,
} from './approvalDockModel';
import { readInteractionDraft, saveInteractionDraft } from './interactionDraft';

interface ApprovalDockProps {
  sessionId: string;
  permissions: CoworkPermissionRequest[];
  onRespond?: (
    requestId: string,
    result: CoworkPermissionResult,
  ) => void | boolean | Promise<boolean>;
}

/**
 * Inline approval queue rendered above the session prompt input.
 * Keeps the conversation transcript scrollable while reviewing tool/command
 * permissions (including destructive actions), matching DSH, Codex, and
 * Claude Code.
 */
export default function ApprovalDock({
  sessionId,
  permissions,
  onRespond,
}: ApprovalDockProps) {
  const arrival = useRef(new Map<string, number>());

  const requests = useMemo(() => {
    const matched = getSessionApprovalDockRequests(permissions, sessionId);
    for (const permission of matched) {
      const key = `${permission.sessionId}:${permission.requestId}`;
      if (arrival.current.has(key)) continue;
      const storageKey = `approval-arrival:${key}`;
      const saved = readInteractionDraft<{ at: number }>(storageKey);
      const at = saved && Number.isFinite(saved.at)
        ? saved.at
        : Date.now() + arrival.current.size / 1000;
      arrival.current.set(key, at);
      saveInteractionDraft(storageKey, { at });
    }
    return [...matched].sort((a, b) => (
      (arrival.current.get(`${a.sessionId}:${a.requestId}`) ?? 0)
      - (arrival.current.get(`${b.sessionId}:${b.requestId}`) ?? 0)
    ));
  }, [permissions, sessionId]);

  const active = requests[0];
  if (!active) return null;

  const handleRespond = (result: CoworkPermissionResult) => (
    onRespond
      ? onRespond(active.requestId, result)
      : coworkService.respondToPermission(active.requestId, result)
  );

  return (
    <>
    {isDshApprovalRequestId(active.requestId) && active.toolUseId && (
      <ApprovalAdvice key={active.requestId} sessionId={sessionId} requestId={active.requestId} />
    )}
    <ApprovalCard
      key={active.requestId}
      permission={active}
      variant={ApprovalCardVariant.Dock}
      queueCount={requests.length}
      onRespond={handleRespond}
    />
    </>
  );
}

function ApprovalAdvice({ sessionId, requestId }: { sessionId: string; requestId: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [advice, setAdvice] = useState<DshApprovalAdvice | null>(null);
  const pending = useRef(false);
  const request = async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const result = await window.electron?.cowork?.getApprovalAdvice?.(sessionId, requestId);
      setAdvice(result ?? null);
      setFailed(!result);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
      {!advice && <button type="button" className="underline hover:text-foreground disabled:opacity-50" disabled={busy}
        onClick={() => void request()}>{i18nService.t(busy ? 'auxiliaryReviewPending' : failed ? 'retry' : 'auxiliaryReviewRequest')}</button>}
      {failed && <span role="status">{i18nService.t('auxiliaryReviewUnavailable')}</span>}
      {advice && <p role="status">
        {i18nService.t(advice.decision === 'allow' ? 'auxiliaryReviewSuggestAllow' : 'auxiliaryReviewSuggestDeny')}
        {' · '}{i18nService.t(advice.risk === 'low' ? 'auxiliaryReviewLow' : advice.risk === 'medium' ? 'auxiliaryReviewMedium' : 'auxiliaryReviewHigh')}
        {advice.reason && <span>{' · '}{advice.reason}</span>}
      </p>}
    </div>
  );
}

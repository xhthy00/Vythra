import { CpuChipIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState } from 'react';

import type { CuaSessionAppView } from '../../../../shared/computerUse/native';
import { i18nService } from '../../../services/i18n';

const t = (key: string) => i18nService.t(key);

/**
 * Lightweight read of DSH's in-memory application activity for this session.
 * The authoritative stream lives in the DSH Host; polling keeps the Vythra
 * renderer integration small and disappears as soon as no app is tracked.
 */
export default function CuaActivityBar({ sessionId }: { sessionId: string | null }) {
  const [apps, setApps] = useState<CuaSessionAppView[]>([]);

  useEffect(() => {
    if (!sessionId) {
      setApps([]);
      return undefined;
    }
    setApps([]);
    let cancelled = false;
    const read = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const result = await window.electron.dshHost.getComputerUseSessionApps(sessionId);
        if (!cancelled && result.ok) setApps(result.apps ?? []);
      } catch {
        // Activity is decorative; failures must not disrupt the conversation.
      }
    };
    void read();
    const timer = window.setInterval(() => { void read(); }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [sessionId]);

  const visible = useMemo(
    () => apps.filter((app) => app.status === 'running' || app.status === 'done'),
    [apps],
  );
  if (visible.length === 0) return null;
  const names = [...new Set(visible.map((app) => app.appName))].join('、');
  const running = visible.some((app) => app.status === 'running');

  return (
    <div
      className="mb-2 flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-secondary"
      title={t('cuaActivityTitle')}
    >
      <CpuChipIcon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
      <span className="min-w-0 truncate">
        {t(running ? 'cuaActivityRunning' : 'cuaActivityDone').replace('{apps}', names)}
      </span>
    </div>
  );
}

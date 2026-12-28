import { useCallback, useEffect, useRef, useState } from 'react';

import { coworkService } from '../../services/cowork';
import { i18nService } from '../../services/i18n';

export function useDshQueueResume(sessionId: string | undefined, enabled: boolean, accountGeneration: number) {
  const key = enabled && sessionId ? JSON.stringify([sessionId, accountGeneration]) : null;
  const liveKey = useRef(key);
  liveKey.current = key;
  const [queue, setQueue] = useState<{ key: string; cursor: number } | null>(null);
  const [resuming, setResuming] = useState(false);
  const inFlight = useRef<{ key: string; cursor: number } | null>(null);
  const resumed = useRef<{ key: string; cursor: number } | null>(null);

  useEffect(() => {
    if (!key || !sessionId) {
      setQueue(null);
      return;
    }
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      const value = await coworkService.inspectQueue(sessionId).catch(() => null);
      if (disposed) return;
      const used = resumed.current;
      setQueue(value && (used?.key !== key || used.cursor !== value.cursor) ? { key, cursor: value.cursor } : null);
      timer = setTimeout(() => void refresh(), 1_500);
    };
    void refresh();
    return () => { disposed = true; clearTimeout(timer); };
  }, [key, sessionId]);

  const available = !!key && queue?.key === key;
  const resume = useCallback(async () => {
    if (!available || !queue || !sessionId || inFlight.current || liveKey.current !== queue.key) return;
    if (resumed.current?.key === queue.key && resumed.current.cursor === queue.cursor) return;
    inFlight.current = queue;
    setResuming(true);
    try {
      if (await coworkService.resumeQueue(sessionId, queue.cursor)) {
        resumed.current = queue;
        setQueue(current => current?.key === queue.key && current.cursor === queue.cursor ? null : current);
      } else if (liveKey.current === queue.key) {
        window.dispatchEvent(new CustomEvent('app:showToast', { detail: i18nService.t('coworkResumeQueueFailed') }));
      }
    } catch {
      if (liveKey.current === queue.key) {
        window.dispatchEvent(new CustomEvent('app:showToast', { detail: i18nService.t('coworkResumeQueueFailed') }));
      }
    } finally {
      inFlight.current = null;
      setResuming(false);
    }
  }, [available, queue, sessionId]);
  return { available, resuming, resume };
}

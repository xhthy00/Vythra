import {
  ArrowLeftIcon,
  ArrowPathIcon,
  ExclamationTriangleIcon,
  PuzzlePieceIcon,
} from '@heroicons/react/24/outline';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { dshHostService } from '@/services/dshHost';
import { i18nService } from '@/services/i18n';

import { DSH_ECOSYSTEM_PARTITION } from '../../../shared/dshEngine/hostConstants';
import { MANAGEMENT_PAGE_TITLE_TEXT } from '../common/managementTypography';
import ComposeIcon from '../icons/ComposeIcon';
import SidebarToggleIcon from '../icons/SidebarToggleIcon';
import { MAC_TRAFFIC_LIGHT_INSET_CLASS } from '../window/windowZoom';
import { buildWorkbenchEmbedHash, buildWorkbenchEmbedUrl } from './workbenchEmbedUrl';

interface WorkbenchWebviewElement extends HTMLElement {
  reload?: () => void;
  executeJavaScript?: (code: string) => Promise<unknown>;
}

interface WorkbenchWebviewFailLoadEvent extends Event {
  errorCode?: number;
  errorDescription?: string;
  isMainFrame?: boolean;
}

export type WorkbenchPanelFailureCode = 'panel-missing' | 'panel-foreign';

type WorkbenchHostPhase =
  | 'resolving-host'
  | 'loading-web'
  | 'selecting-panel'
  | 'ready'
  | 'host-unavailable'
  | 'load-failed'
  | 'panel-missing'
  | 'panel-foreign'
  | 'ready-timeout';

const POLL_INTERVAL_MS = 150;
const WATCH_INTERVAL_MS = 1000;
const READY_TIMEOUT_MS = 12_000;

const readDocumentTheme = (): 'light' | 'dark' =>
  typeof document !== 'undefined' && document.documentElement.classList.contains('dark')
    ? 'dark'
    : 'light';

export interface WorkbenchAppHostProps {
  packageName: string;
  panelKey: string;
  title: string;
  icon?: string;
  isSidebarCollapsed?: boolean;
  onToggleSidebar?: () => void;
  onNewChat?: () => void;
  updateBadge?: React.ReactNode;
  onBack: () => void;
  onPanelFailure?: (failure: { packageName: string; code: WorkbenchPanelFailureCode }) => void;
  onManagePlugins?: () => void;
}

export const WorkbenchAppHost: React.FC<WorkbenchAppHostProps> = ({
  packageName,
  panelKey,
  title,
  icon,
  isSidebarCollapsed,
  onToggleSidebar,
  onNewChat,
  updateBadge,
  onBack,
  onPanelFailure,
  onManagePlugins,
}) => {
  const t = (key: string) => i18nService.t(key);
  const isMac = window.electron.platform === 'darwin';
  const isWindows = window.electron.platform === 'win32';

  const [theme, setTheme] = useState<'light' | 'dark'>(readDocumentTheme);
  const [phase, setPhase] = useState<WorkbenchHostPhase>('resolving-host');
  const [webviewUrl, setWebviewUrl] = useState<string | null>(null);
  const [mountKey, setMountKey] = useState(0);
  const [webviewNode, setWebviewNode] = useState<WorkbenchWebviewElement | null>(null);

  const webviewRef = useRef<WorkbenchWebviewElement | null>(null);
  const generationRef = useRef(0);
  const onPanelFailureRef = useRef(onPanelFailure);
  onPanelFailureRef.current = onPanelFailure;

  const target = { panelKey, packageName, theme };
  const targetRef = useRef(target);
  targetRef.current = target;

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const syncTheme = () => setTheme(readDocumentTheme());
    syncTheme();
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  const resolveHostUrl = useCallback(async () => {
    const generation = ++generationRef.current;
    setPhase('resolving-host');
    setWebviewUrl(null);
    try {
      const res = await dshHostService.getWebUrl();
      if (generation !== generationRef.current) return;
      if (!res?.ok || !res.url) {
        setPhase('host-unavailable');
        return;
      }
      setWebviewUrl(buildWorkbenchEmbedUrl(res.url, targetRef.current));
      setMountKey(prev => prev + 1);
      setPhase('loading-web');
    } catch {
      if (generation !== generationRef.current) return;
      setPhase('host-unavailable');
    }
  }, []);

  useEffect(() => {
    void resolveHostUrl();
    return () => {
      generationRef.current += 1;
    };
  }, [packageName, panelKey, resolveHostUrl]);

  const handleWebviewRef = useCallback((node: WorkbenchWebviewElement | null) => {
    if (webviewRef.current === node) return;
    webviewRef.current = node;
    setWebviewNode(node);
  }, []);

  useEffect(() => {
    if (!webviewNode) return undefined;

    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let watchTimer: ReturnType<typeof setInterval> | null = null;
    let timeoutTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const stopWaiting = () => {
      if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      if (timeoutTimer !== null) {
        clearTimeout(timeoutTimer);
        timeoutTimer = null;
      }
    };

    const stopAll = () => {
      stopWaiting();
      if (watchTimer !== null) {
        clearInterval(watchTimer);
        watchTimer = null;
      }
    };

    const readEmbedState = async (): Promise<string> => {
      if (!webviewNode.executeJavaScript) return '';
      try {
        const value = await webviewNode.executeJavaScript(
          "document.documentElement.dataset.vythraWorkbenchState || ''",
        );
        return typeof value === 'string' ? value : '';
      } catch {
        // The page may still be navigating; the next poll retries.
        return '';
      }
    };

    const handleState = (state: string) => {
      if (cancelled) return;
      if (state === 'ready') {
        stopWaiting();
        setPhase('ready');
        // Keep watching: the application may be disabled or replaced while
        // the panel is open, and the embed client reports that afterwards.
        if (watchTimer === null) watchTimer = setInterval(poll, WATCH_INTERVAL_MS);
        return;
      }
      if (state === 'missing' || state === 'foreign') {
        stopAll();
        const code: WorkbenchPanelFailureCode = state === 'foreign' ? 'panel-foreign' : 'panel-missing';
        setPhase(code);
        onPanelFailureRef.current?.({ packageName: targetRef.current.packageName, code });
        return;
      }
      // An empty or transient `selecting` marker only matters while waiting.
      if (pollTimer !== null || timeoutTimer !== null) setPhase('selecting-panel');
    };

    const poll = () => {
      void readEmbedState().then(handleState);
    };

    const handleDomReady = () => {
      if (cancelled) return;
      setPhase('selecting-panel');
      stopAll();
      pollTimer = setInterval(poll, POLL_INTERVAL_MS);
      timeoutTimer = setTimeout(() => {
        if (cancelled) return;
        stopWaiting();
        setPhase('ready-timeout');
      }, READY_TIMEOUT_MS);
      poll();
    };

    const handleFailLoad = (event: Event) => {
      const failEvent = event as WorkbenchWebviewFailLoadEvent;
      // ERR_ABORTED (-3) fires during normal auth redirects; subframes are irrelevant.
      if (failEvent.errorCode === -3 || failEvent.isMainFrame === false) return;
      stopAll();
      setPhase('load-failed');
    };

    webviewNode.addEventListener('dom-ready', handleDomReady);
    webviewNode.addEventListener('did-fail-load', handleFailLoad);
    return () => {
      cancelled = true;
      stopAll();
      webviewNode.removeEventListener('dom-ready', handleDomReady);
      webviewNode.removeEventListener('did-fail-load', handleFailLoad);
    };
  }, [webviewNode]);

  // Theme changes switch the embed target in place instead of reloading.
  useEffect(() => {
    if (phase !== 'ready' || !webviewNode?.executeJavaScript) return;
    const nextHash = `#${buildWorkbenchEmbedHash({ panelKey, packageName, theme })}`;
    void webviewNode
      .executeJavaScript(
        `if (window.location.hash !== ${JSON.stringify(nextHash)}) { window.location.hash = ${JSON.stringify(nextHash)}; }`,
      )
      .catch(() => {
        // Ignore transient execution errors during navigation or teardown.
      });
  }, [packageName, panelKey, phase, theme, webviewNode]);

  const handleReload = () => {
    if (webviewRef.current && webviewUrl && phase === 'ready') {
      setPhase('loading-web');
      webviewRef.current.reload?.();
      return;
    }
    void resolveHostUrl();
  };

  const showLoading = phase === 'resolving-host' || phase === 'loading-web' || phase === 'selecting-panel';
  const errorKey = phase === 'host-unavailable'
    ? 'workbenchHostUnavailable'
    : phase === 'panel-missing'
      ? 'workbenchPanelMissing'
      : phase === 'panel-foreign'
        ? 'workbenchPanelForeign'
        : phase === 'ready-timeout'
          ? 'workbenchReadyTimeout'
          : phase === 'load-failed'
            ? 'workbenchLoadFailed'
            : null;

  return (
    <div data-skin-management-page="true" className="relative z-10 flex h-full flex-col bg-background">
      <div className="draggable flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
        <div className="flex min-w-0 items-center gap-2.5 h-8">
          {isSidebarCollapsed && !isWindows && (
            <div className={`non-draggable flex items-center gap-1 ${isMac ? MAC_TRAFFIC_LIGHT_INSET_CLASS : ''}`}>
              <button
                type="button"
                onClick={onToggleSidebar}
                aria-label={t('expand')}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface-raised"
              >
                <SidebarToggleIcon className="h-4 w-4" isCollapsed={true} />
              </button>
              <button
                type="button"
                onClick={onNewChat}
                aria-label={t('newChat')}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface-raised"
              >
                <ComposeIcon className="h-4 w-4" />
              </button>
              {updateBadge}
            </div>
          )}

          <button
            type="button"
            onClick={onBack}
            className="non-draggable inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs text-secondary transition-colors hover:bg-surface-raised hover:text-foreground"
          >
            <ArrowLeftIcon className="h-3.5 w-3.5 shrink-0" />
            <span>{t('workbenchBack')}</span>
          </button>

          <div className="flex min-w-0 items-center gap-2">
            {icon ? (
              <img src={icon} alt="" className="h-[18px] w-[18px] shrink-0 rounded object-contain" />
            ) : (
              <PuzzlePieceIcon className="h-[18px] w-[18px] shrink-0 text-secondary" />
            )}
            <h1 className={`truncate ${MANAGEMENT_PAGE_TITLE_TEXT} font-semibold text-foreground`}>
              {title}
            </h1>
          </div>
        </div>

        <div className="non-draggable flex shrink-0 items-center gap-1">
          {onManagePlugins && (
            <button
              type="button"
              onClick={onManagePlugins}
              className="inline-flex h-7 items-center rounded-lg px-2 text-xs text-secondary transition-colors hover:bg-surface-raised hover:text-foreground"
            >
              {t('workbenchManagePlugins')}
            </button>
          )}
          <button
            type="button"
            onClick={handleReload}
            title={t('workbenchReload')}
            aria-label={t('workbenchReload')}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-secondary transition-colors hover:bg-surface-raised hover:text-foreground"
          >
            <ArrowPathIcon className={`h-4 w-4 ${showLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="relative flex-1 min-h-0 bg-background">
        {webviewUrl && !errorKey && (
          React.createElement('webview', {
            key: mountKey,
            ref: handleWebviewRef,
            src: webviewUrl,
            partition: DSH_ECOSYSTEM_PARTITION,
            className: 'h-full w-full',
            allowpopups: 'true',
          })
        )}

        {showLoading && !errorKey && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-background">
            <ArrowPathIcon className="h-5 w-5 animate-spin text-secondary" />
            <p className="text-xs text-secondary">{t('workbenchLoading')}</p>
          </div>
        )}

        {errorKey && (
          <div className="flex h-full flex-col items-center justify-center px-6 text-center">
            <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-amber-400/15 text-amber-600 dark:text-amber-400">
              <ExclamationTriangleIcon className="h-5 w-5" />
            </span>
            <h2 className="mt-3 text-sm font-medium text-foreground">{t('workbenchLoadFailed')}</h2>
            <p className="mt-1 max-w-md text-xs text-secondary">{t(errorKey)}</p>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void resolveHostUrl()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-action px-3.5 text-xs font-medium text-action-foreground transition-colors hover:bg-action-hover"
              >
                <ArrowPathIcon className="h-3.5 w-3.5" />
                {t('workbenchRetry')}
              </button>
              <button
                type="button"
                onClick={onBack}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-raised"
              >
                {t('workbenchBack')}
              </button>
              {onManagePlugins && (
                <button
                  type="button"
                  onClick={onManagePlugins}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border px-3.5 text-xs font-medium text-foreground transition-colors hover:bg-surface-raised"
                >
                  {t('workbenchManagePlugins')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

import './sessionPanel.css';

import { ArrowTopRightOnSquareIcon, EllipsisHorizontalIcon } from '@heroicons/react/24/outline';
import { type CSSProperties, type RefObject, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

import { copyTextToClipboard } from '../../services/clipboard';
import { i18nService } from '../../services/i18n';
import { formatTaskWorkspaceDisplay, type TaskWorkspaceDisplay } from '../agentSidebar/taskHoverCard';
import CopyIcon from '../icons/CopyIcon';
import FolderOpenIcon from '../icons/FolderOpenIcon';
import { buildSessionPanelActivityParts } from './sessionPanelActivity';
import { useSessionPanelOrder } from './sessionPanelOrder';
import { SessionPanelToggle } from './SessionPanelToggle';
import { type PanelOptions, SessionSections, useSessionPanelExtensions } from './SessionSections';
import { useSessionTasks } from './SessionTasks';

const PINNED_KEY = 'vythra:sessionEnvironmentPinned';
// Match Harness' 40px transcript clearance and 8px inset. Use existing
// conversation gutters before moving the centered 760px transcript.
const PANEL_GUTTER = 300 + 40 + 8;
// ConversationRoot reserves the scrollbar and its edge offset before computing the gutter.
const SCROLLBAR_WIDTH = 5;
const SCROLLBAR_EDGE = 2;
export function panelLayout(frameWidth: number) {
  const width = frameWidth - SCROLLBAR_WIDTH - SCROLLBAR_EDGE;
  const gutter = (width - 760) / 2;
  return {
    dockable: width >= 760 + 40 + PANEL_GUTTER,
    reserve: Math.max(0, 2 * (PANEL_GUTTER - gutter)),
    panelWidth: Math.min(360, Math.max(300, gutter - 48)),
  };
}

function readPinned(): boolean {
  try {
    return window.localStorage.getItem(PINNED_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function environmentFolderLabel(workspace: TaskWorkspaceDisplay) {
  const path = workspace.displayPath;
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  if (index < 0 || index === path.length - 1) return { name: path, parent: '' };
  const root = index === 0 || (index === 2 && path[1] === ':');
  return { name: path.slice(index + 1), parent: path.slice(0, root ? index + 1 : index) };
}

interface EnvironmentActions extends PanelOptions {
  onOpenFiles: () => void;
  onOpenFolder: (path: string) => void;
  onNotify: (text: string) => void;
}

interface EnvironmentOptions extends EnvironmentActions {
  sessionId?: string;
  cwd?: string;
  availableWidth: number;
  enabled: boolean;
}

/** Keep the header control and the adjacent conversation column in sync. */
export function useSessionEnvironment({
  sessionId, cwd, availableWidth, enabled, ...actions
}: EnvironmentOptions) {
  const [pinned, setPinned] = useState(readPinned);
  const [overlay, setOverlay] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const { dockable, reserve, panelWidth } = panelLayout(availableWidth);
  const order = useSessionPanelOrder();
  const tasks = useSessionTasks();
  const extensions = useSessionPanelExtensions({
    sessionId: sessionId ?? '',
    cwd: tasks?.environment?.cwd || cwd,
    agentId: actions.agentId,
  });
  const activityParts = buildSessionPanelActivityParts({
    subagents: actions.subagents,
    jobs: tasks?.jobs,
    extensions,
    order,
  });

  // A temporary overlay belongs only to the session and layout that opened it.
  const dismiss = useCallback(() => setOverlay(false), []);
  useEffect(dismiss, [sessionId, cwd, enabled, dockable, dismiss]);

  if (!enabled || !sessionId) return { toggle: null, panel: null };
  const visible = dockable ? pinned : overlay;
  const label = i18nService.t(visible ? 'coworkHideEnvironment' : 'coworkShowEnvironment');
  const togglePanel = () => {
    if (!dockable) {
      setOverlay(!overlay);
      return;
    }
    setPinned(!pinned);
    try {
      window.localStorage.setItem(PINNED_KEY, String(!pinned));
    } catch {
      // The current view is still usable if storage is unavailable.
    }
  };

  return {
    rowStyle: {
      '--chat-end-inset': (dockable && pinned ? reserve : 0) + 'px',
      '--chat-scrollbar-width': SCROLLBAR_WIDTH + 'px',
      '--chat-scrollbar-edge': SCROLLBAR_EDGE + 'px',
    } as CSSProperties,
    toggle: (
      <SessionPanelToggle
        visible={visible}
        label={label}
        controls={id}
        triggerRef={trigger}
        onToggle={togglePanel}
        parts={activityParts}
      />
    ),
    panel: (
      <EnvironmentCard
        key={JSON.stringify([sessionId, cwd, dockable])}
        id={id}
        trigger={trigger}
        panelWidth={panelWidth}
        sessionId={sessionId}
        cwd={cwd}
        visible={visible}
        floating={!dockable}
        onDismiss={dismiss}
        {...actions}
      />
    ),
  };
}

interface CardProps extends EnvironmentActions {
  panelWidth: number;
  id: string;
  trigger: RefObject<HTMLButtonElement>;
  sessionId: string;
  cwd?: string;
  visible: boolean;
  floating: boolean;
  onDismiss: () => void;
}

function EnvironmentCard(props: CardProps) {
  const tasks = useSessionTasks();
  const current = tasks?.environment?.cwd;
  const watch = tasks?.watch;
  useEffect(() => {
    if (!watch || !props.visible) return;
    const sync = () => watch.setPanelVisible(!document.hidden);
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      watch.setPanelVisible(false);
    };
  }, [watch, props.visible]);
  const workspace = formatTaskWorkspaceDisplay(current, props.cwd?.trim() || props.fallback);
  return <PanelContent key={workspace?.fullPath} {...props} workspace={workspace}/>;
}

function PanelContent({
  id, trigger, workspace, visible, floating, panelWidth, onDismiss, onOpenFiles, onOpenFolder, onNotify, ...options
}: CardProps & { workspace: TaskWorkspaceDisplay | null }) {
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  const firstAction = useRef<HTMLButtonElement>(null);
  const { name, parent } = workspace ? environmentFolderLabel(workspace) : { name: '', parent: '' };
  const title = i18nService.t('coworkEnvironment');

  // Keep the exit transition reversible, but disable focus and actions immediately.
  useLayoutEffect(() => {
    if (card.current) card.current.inert = !visible;
    if (!visible) setOpen(false);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    if (open) (firstAction.current?.disabled ? firstAction.current.nextElementSibling as HTMLButtonElement : firstAction.current)?.focus({ preventScroll: true });
    else if (floating) row.current?.focus({ preventScroll: true });
  }, [open, floating, visible]);

  useEffect(() => {
    if (!visible || (!open && !floating)) return;
    const outside = (event: Event) => {
      if (!(event.target instanceof Node) || card.current?.contains(event.target)
        || trigger.current?.contains(event.target)) return;
      setOpen(false);
      if (floating) onDismiss();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (open) {
        setOpen(false);
        row.current?.focus();
      } else {
        onDismiss();
        trigger.current?.focus();
      }
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [visible, floating, open, trigger, onDismiss]);

  const closeActions = () => {
    setOpen(false);
    row.current?.focus();
  };
  const copyPath = async () => {
    closeActions();
    if (!workspace) return;
    const ok = await copyTextToClipboard(workspace.fullPath);
    onNotify(i18nService.t(ok ? 'copied' : 'copyFailed'));
  };
  const actionStyle = 'disabled:opacity-50 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] text-foreground hover:bg-surface-raised focus-visible:bg-surface-raised';

  const motion = 'motion-safe:duration-[160ms] motion-safe:ease-in-out';
  return (
    <aside
      id={id}
      ref={card}
      aria-label={title}
      aria-hidden={!visible}
      data-presentation={floating ? 'overlay' : 'docked'}
      style={{ width: floating ? undefined : panelWidth }}
      className={`non-draggable session-panel absolute top-3 z-20 overflow-y-auto overscroll-contain
        motion-safe:transition-[opacity,transform,visibility] ${motion}
        ${visible ? 'visible translate-x-0 opacity-100' : 'invisible pointer-events-none translate-x-2 opacity-0'}`}
    >
      {visible && <SessionSections {...options} onEnvironmentCollapse={() => setOpen(false)} cwd={workspace?.fullPath} onNotify={onNotify}>
      {workspace && <div className="relative">
      <button data-directory-row=""
        ref={row}
        type="button"
        title={workspace.fullPath}
        aria-expanded={open}
        aria-controls={open ? id + '-actions' : undefined}
        onClick={() => setOpen(!open)}
        onContextMenu={event => { event.preventDefault(); setOpen(true); }}
        className="session-panel-row"
      >
        <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.15" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
          <path d="M1.5 12.5v-9a1 1 0 0 1 1-1H6l2 2h5.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1Z"/>
          <path d="M3.5 8h9"/>
        </svg>
        <span className="session-panel-folder">
          <span className="truncate">{name}</span>
          {parent && <span className="truncate">{parent}</span>}
        </span>
        <EllipsisHorizontalIcon className="session-panel-more h-4 w-4 shrink-0" />
      </button>
      {open && (
        <div id={id + '-actions'} role="group" aria-label={workspace.fullPath}
          className="relative ml-auto w-fit z-10 min-w-[178px] rounded-xl border border-border bg-background p-1 shadow-lg">
          <button type="button" disabled={!options.cwd || formatTaskWorkspaceDisplay(options.cwd)?.fullPath !== workspace.fullPath}
            ref={firstAction} className={actionStyle} onClick={() => { closeActions(); onOpenFiles(); }}>
            <FolderOpenIcon className="h-4 w-4" />{i18nService.t('coworkSessionContextOpenFiles')}
          </button>
          <button type="button" className={actionStyle} onClick={copyPath}>
            <CopyIcon className="h-4 w-4" />{i18nService.t('coworkSessionContextCopyPath')}
          </button>
          <button type="button" className={actionStyle} onClick={() => { closeActions(); onOpenFolder(workspace.fullPath); }}>
            <ArrowTopRightOnSquareIcon className="h-4 w-4" />{i18nService.t('coworkOpenFolder')}
          </button>
        </div>
      )}
      </div>}
      </SessionSections>}
    </aside>
  );
}

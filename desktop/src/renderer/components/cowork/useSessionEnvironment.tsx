import { ArrowTopRightOnSquareIcon, EllipsisHorizontalIcon, ListBulletIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { copyTextToClipboard } from '../../services/clipboard';
import { i18nService } from '../../services/i18n';
import { formatTaskWorkspaceDisplay, type TaskWorkspaceDisplay } from '../agentSidebar/taskHoverCard';
import CopyIcon from '../icons/CopyIcon';
import FolderOpenIcon from '../icons/FolderOpenIcon';
import WorkingDirectoryIcon from '../icons/WorkingDirectoryIcon';
import { SessionJobs } from './SessionJobs';

const PINNED_KEY = 'vythra:sessionEnvironmentPinned';
// 312px card plus side spacing, leaving at least 720px for the conversation.
const DOCK_MIN_WIDTH = 720 + 344;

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

interface EnvironmentActions {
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
  const dockable = availableWidth >= DOCK_MIN_WIDTH;
  const workspace = formatTaskWorkspaceDisplay(cwd);

  // A temporary overlay belongs only to the session and layout that opened it.
  const dismiss = useCallback(() => setOverlay(false), []);
  useEffect(dismiss, [sessionId, cwd, enabled, dockable, dismiss]);

  if (!enabled || !workspace || !sessionId) return { toggle: null, panel: null };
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
    toggle: (
      <button
        ref={trigger}
        type="button"
        title={label}
        aria-label={label}
        aria-expanded={visible}
        aria-controls={visible ? id : undefined}
        onClick={togglePanel}
        className={`non-draggable inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
          visible ? 'bg-surface-raised text-foreground' : 'text-secondary hover:bg-surface-raised hover:text-foreground'
        }`}
      >
        <ListBulletIcon className="h-[18px] w-[18px]" />
      </button>
    ),
    panel: (
      <EnvironmentCard
        key={JSON.stringify([sessionId, cwd, dockable])}
        id={id}
        trigger={trigger}
        workspace={workspace}
        visible={visible}
        floating={!dockable}
        onDismiss={dismiss}
        {...actions}
      />
    ),
  };
}

interface CardProps extends EnvironmentActions {
  id: string;
  trigger: RefObject<HTMLButtonElement>;
  workspace: TaskWorkspaceDisplay;
  visible: boolean;
  floating: boolean;
  onDismiss: () => void;
}

function EnvironmentCard({
  id, trigger, workspace, visible, floating, onDismiss, onOpenFiles, onOpenFolder, onNotify,
}: CardProps) {
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLElement>(null);
  const row = useRef<HTMLButtonElement>(null);
  const firstAction = useRef<HTMLButtonElement>(null);
  const { name, parent } = environmentFolderLabel(workspace);
  const title = i18nService.t('coworkEnvironment');

  // Keep the exit transition reversible, but disable focus and actions immediately.
  useLayoutEffect(() => {
    if (card.current) card.current.inert = !visible;
    if (!visible) setOpen(false);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    if (open) firstAction.current?.focus({ preventScroll: true });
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
    const ok = await copyTextToClipboard(workspace.fullPath);
    onNotify(i18nService.t(ok ? 'copied' : 'copyFailed'));
  };
  const actionStyle = 'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] text-foreground hover:bg-surface-raised focus-visible:bg-surface-raised';

  // Animate the space reserved for chat separately so the card never squeezes its text.
  const motion = 'motion-safe:duration-[160ms] motion-safe:ease-in-out';
  return (
    <>
    {!floating && (
      <div aria-hidden="true" className={`shrink-0 motion-safe:transition-[width] ${motion} ${visible ? 'w-[344px]' : 'w-0'}`} />
    )}
    <aside
      id={id}
      ref={card}
      aria-label={title}
      aria-hidden={!visible}
      className={`non-draggable absolute right-4 top-3 z-20 w-[312px] max-w-[calc(100%-2rem)] rounded-2xl border border-border bg-background p-3
        motion-safe:transition-[opacity,transform,visibility] ${motion} ${floating ? 'shadow-lg' : 'shadow-sm'}
        ${visible ? 'visible translate-x-0 opacity-100' : 'invisible pointer-events-none translate-x-2 opacity-0'}`}
    >
      <div className="mb-1 px-1 text-[13px] text-secondary">{title}</div>
      <button
        ref={row}
        type="button"
        title={workspace.fullPath}
        aria-expanded={open}
        aria-controls={open ? id + '-actions' : undefined}
        onClick={() => setOpen(!open)}
        onContextMenu={event => { event.preventDefault(); setOpen(true); }}
        className="group flex h-8 w-full items-center gap-1.5 rounded-lg px-1 text-[13px] text-foreground hover:bg-surface-raised"
      >
        <WorkingDirectoryIcon className="h-4 w-4 shrink-0 text-secondary" />
        <span className="min-w-0 truncate font-medium">{name}</span>
        {parent && <span className="min-w-0 flex-1 truncate text-left text-secondary">· {parent}</span>}
        <EllipsisHorizontalIcon className={`ml-auto h-4 w-4 shrink-0 text-secondary ${open ? '' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}`} />
      </button>
      {open && (
        <div id={id + '-actions'} role="group" aria-label={workspace.fullPath}
          className="absolute right-2 top-[72px] z-10 min-w-[178px] rounded-xl border border-border bg-background p-1 shadow-lg">
          <button type="button" ref={firstAction} className={actionStyle} onClick={() => { closeActions(); onOpenFiles(); }}>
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
      {visible && <SessionJobs onNotify={onNotify} />}
    </aside>
    </>
  );
}

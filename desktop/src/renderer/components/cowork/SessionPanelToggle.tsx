import { Squares2X2Icon } from '@heroicons/react/24/outline';
import { type CSSProperties, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from 'react';

import { i18nService } from '../../services/i18n';
import type { SessionPanelActivityPart } from './sessionPanelActivity';
import { type BorderGlowController, createBorderGlowController } from './sessionPanelGlow';
import { AgentsActivityIcon, FlatListIcon, TerminalActivityIcon } from './sessionPanelIcons';

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true,
  );
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!query) return;
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener?.('change', sync);
    return () => query.removeEventListener?.('change', sync);
  }, []);
  return reduced;
}

function Collapse({
  shown,
  className,
  children,
}: {
  shown: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={`session-panel-toggle-collapse ${className ?? ''}`}
      data-collapsed={shown ? undefined : ''}
      aria-hidden="true"
    >
      <span>{children}</span>
    </span>
  );
}

function partIcon(part: SessionPanelActivityPart) {
  if (part.id === 'subagents') return <AgentsActivityIcon size={16} />;
  if (part.id === 'background-jobs') return <TerminalActivityIcon size={16} />;
  return part.islandIcon ?? <Squares2X2Icon className="h-4 w-4" />;
}

export interface SessionPanelToggleProps {
  visible: boolean;
  label: string;
  controls?: string;
  triggerRef: RefObject<HTMLButtonElement>;
  onToggle: () => void;
  parts: SessionPanelActivityPart[];
}

/**
 * The session panel header entry, matching DSH's SessionPanelToggle:
 * - a border glow circles the button while any activity source is running;
 * - when the panel is hidden, the glyph collapses into activity parts in the
 *   reader's section order, including the count and a lone source's title;
 * - count changes replay the spring emphasis animation.
 */
export function SessionPanelToggle({
  visible,
  label,
  controls,
  triggerRef,
  onToggle,
  parts,
}: SessionPanelToggleProps) {
  const reducedMotion = usePrefersReducedMotion();
  const glowRef = useRef<HTMLSpanElement>(null);
  const trackRef = useRef<HTMLSpanElement>(null);
  const glowController = useRef<BorderGlowController | null>(null);
  const nameId = useId();
  const islandId = useId();
  const running = parts.filter(part => part.count !== 0);
  const hasRunning = running.length > 0;
  // Like DSH, the border glow follows `hasRunning` even while the panel is open.
  // `visible` only decides whether the island replaces the glyph or its counts show.
  const summarized = !visible && hasRunning;
  const islandText = running
    .map(part => part.count === undefined ? part.title : `${part.title} ${part.count}`)
    .join(i18nService.getLanguage?.() === 'en' ? ', ' : '，');

  useEffect(() => {
    const glow = glowRef.current;
    const track = trackRef.current;
    if (glow === null || track === null) return;
    const controller = createBorderGlowController(glow, track, {
      head: 'session-panel-toggle-bead-head',
      tail: 'session-panel-toggle-bead-tail',
    });
    glowController.current = controller;
    return () => {
      controller.dispose();
      glowController.current = null;
    };
  }, []);

  useEffect(() => {
    glowController.current?.setActive(hasRunning && !reducedMotion, reducedMotion);
  }, [hasRunning, reducedMotion]);

  return (
    <button
      ref={triggerRef}
      type="button"
      title={label}
      aria-expanded={visible}
      aria-controls={visible ? controls : undefined}
      aria-labelledby={summarized ? `${nameId} ${islandId}` : nameId}
      onClick={onToggle}
      className="non-draggable session-panel-toggle"
      data-session-panel-toggle=""
      data-running={hasRunning ? '' : undefined}
    >
      <Collapse shown={!summarized} className="session-panel-toggle-glyph">
        <FlatListIcon size={16} />
      </Collapse>
      {parts.map(part => {
        const shownCount = part.count !== undefined && part.count > 0 ? part.count : undefined;
        return (
          <Collapse
            key={part.id}
            shown={summarized && part.count !== 0}
            className="session-panel-toggle-part"
          >
            <span className="session-panel-toggle-icon">{partIcon(part)}</span>
            <Collapse
              shown={running.every(other => other.id === part.id)}
              className="session-panel-toggle-title"
            >
              <span>{part.title}</span>
            </Collapse>
            <span
              className="session-panel-toggle-count"
              style={{ '--digits': shownCount === undefined ? 0 : String(shownCount).length } as CSSProperties}
            >
              {shownCount !== undefined && <span key={shownCount}>{shownCount}</span>}
            </span>
          </Collapse>
        );
      })}
      <span id={nameId} className="session-panel-toggle-name">{label}</span>
      {summarized && (
        <span id={islandId} className="session-panel-toggle-name">{islandText}</span>
      )}
      <span ref={glowRef} className="session-panel-toggle-glow" aria-hidden="true">
        <span ref={trackRef} className="session-panel-toggle-track" />
      </span>
    </button>
  );
}

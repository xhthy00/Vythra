import type { ReactNode } from 'react';

export interface PanelContext {
  sessionId: string;
  cwd?: string;
  agentId?: string;
}
export interface PanelEntry {
  id: string;
  title: string;
  order: number;
  slot?: 'environment' | 'section';
  count?: number;
  running?: number;
  /** Optional 16px icon shown for this source on the session activity island. */
  islandIcon?: ReactNode;
  /** Opt out of the session activity island while keeping the panel section. */
  showOnIsland?: boolean;
  /** Omit the island count while this source has ongoing work, as DSH's uncounted activities do. */
  uncounted?: boolean;
  body: ReactNode;
}

type Extension = (context: PanelContext) => PanelEntry | null;
const extensions = new Set<Extension>();
const listeners = new Set<() => void>();
let revision = 0;
export function invalidateSessionPanel() {
  revision++;
  listeners.forEach(listener => listener());
}

// Renderer extensions own their subscriptions and release them alongside the registration.
export function registerSessionPanelEntry(extension: Extension) {
  extensions.add(extension);
  invalidateSessionPanel();
  return () => {
    extensions.delete(extension);
    invalidateSessionPanel();
  };
}
export const panelRevision = () => revision;
export function subscribePanel(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function panelExtensions(context: PanelContext) {
  const seen = new Set(['environment', 'semantic', 'subagents', 'shared-tasks', 'background-jobs']);
  return Array.from(extensions, fn => fn(context))
    .filter((entry): entry is PanelEntry => {
      if (!entry || seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    })
    .sort((a, b) => a.order - b.order);
}

export function moveSection(ids: string[], source: string, target: string) {
  if (
    source === target ||
    !ids.includes(source) ||
    !ids.includes(target) ||
    source === 'environment' ||
    target === 'environment'
  )
    return ids;
  const next = ids.filter(id => id !== source);
  next.splice(ids.indexOf(target), 0, source);
  return next;
}

// Match the DSH activity budget. Never cut a section for a single hidden row.
export function foldedActivities(groups: { id: string; weights: number[]; ongoing: number }[]) {
  let total = groups.reduce((sum, group) => sum + group.weights.length, 0);
  const folded = new Map<string, number>();
  const candidates = groups
    .map(({ id, weights, ongoing }, index) => {
      const shown = Math.min(4, ongoing);
      return {
        id,
        index,
        shown,
        saving: weights.length - shown,
        weight: weights.slice(shown).reduce((sum, w) => sum + w, 0),
      };
    })
    .filter(item => item.saving >= 2)
    .sort((a, b) => a.weight - b.weight || b.index - a.index);
  for (const item of candidates) {
    if (total <= 10) break;
    folded.set(item.id, item.shown);
    total -= item.saving;
  }
  return folded;
}

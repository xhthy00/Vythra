import type { ReactNode } from 'react';

import type { SessionJob } from '../../../shared/dshEngine/sessionTasks';
import { i18nService } from '../../services/i18n';
import type { SubagentSessionSummary } from '../../types/cowork';
import type { PanelEntry } from './sessionPanelRegistry';

export interface SessionPanelActivityPart {
  id: string;
  title: string;
  count: number | undefined;
  order: number;
  islandIcon?: ReactNode;
}

export interface SessionPanelActivityInputs {
  subagents?: readonly SubagentSessionSummary[];
  jobs?: readonly SessionJob[];
  extensions?: readonly PanelEntry[];
  order?: readonly string[];
}

export function isRunningBackgroundJob(job: SessionJob) {
  return job.status === 'running' || job.status === 'stopping';
}

/**
 * Build the activity island sources. DSH counts only running/attention work:
 * here subagent sessions report `running`, background jobs include `stopping`,
 * and extension sections use the `running` count they publish.
 */
export function buildSessionPanelActivityParts({
  subagents = [],
  jobs = [],
  extensions = [],
  order = [],
}: SessionPanelActivityInputs): SessionPanelActivityPart[] {
  const subagentTitle = i18nService.getLanguage?.() === 'en' ? 'Subagents' : '子 Agent';
  const parts: SessionPanelActivityPart[] = [
    {
      id: 'subagents',
      title: subagentTitle,
      count: subagents.filter(agent => agent.status === 'running').length,
      order: 200,
    },
    {
      id: 'background-jobs',
      title: i18nService.t('coworkBackgroundJobs'),
      count: jobs.filter(isRunningBackgroundJob).length,
      order: 300,
    },
    ...extensions
      .filter(entry => entry.slot !== 'environment' && entry.showOnIsland !== false)
      .map((entry): SessionPanelActivityPart => {
        const running = Math.max(0, entry.running ?? 0);
        return {
          id: entry.id,
          title: entry.title,
          count: entry.uncounted === true && running > 0 ? undefined : running,
          order: entry.order,
          islandIcon: entry.islandIcon,
        };
      }),
  ];
  const places = new Map(order.map((id, index) => [id, index]));
  return parts.sort((a, b) => {
    const placeA = places.get(a.id) ?? Number.POSITIVE_INFINITY;
    const placeB = places.get(b.id) ?? Number.POSITIVE_INFINITY;
    return placeA - placeB || a.order - b.order;
  });
}

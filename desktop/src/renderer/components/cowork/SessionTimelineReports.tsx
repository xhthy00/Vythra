import { useEffect, useRef, useState } from 'react';

import type { DshDesktopReport } from '../../../shared/dshEngine/auxiliarySettings';
import { i18nService } from '../../services/i18n';
import { formatElapsedDuration } from './messageDisplayUtils';

export default function SessionTimelineReports({ sessionId }: { sessionId: string }) {
  const [opened, setOpened] = useState(false);
  const [reports, setReports] = useState<DshDesktopReport[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshAttempt, setRefreshAttempt] = useState(0);
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const reportHeading = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!opened) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const value = await window.electron.cowork.getTimelineReports(sessionId);
        if (active) {
          if (value) setReports(value);
          setFailed(value === null);
        }
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) timer = setTimeout(() => void refresh(), 15_000);
      }
    };
    void refresh();
    return () => { active = false; clearTimeout(timer); };
  }, [opened, refreshAttempt, sessionId]);

  useEffect(() => {
    if (opened && activeReportId) reportHeading.current?.focus();
  }, [opened, activeReportId]);

  const time = new Intl.DateTimeFormat(i18nService.getLanguage(), { dateStyle: 'short', timeStyle: 'short' });
  const ordered = [...(reports ?? [])].sort((a, b) => b.end - a.end || b.level - a.level);
  const reportsById = new Map(ordered.map(report => [report.id, report]));
  const selectedReport = activeReportId ? reportsById.get(activeReportId) : undefined;
  const labels = ['auxiliaryTimelineProgress', 'auxiliaryTimelineUncertainty', 'auxiliaryTimelineActions'] as const;
  return (
    <details className="my-1 rounded-lg border border-border" onToggle={event => setOpened(event.currentTarget.open)}>
      <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{i18nService.t('auxiliaryTimelineReports')}</summary>
      {opened && (
        <div className="max-h-64 space-y-2 overflow-y-auto px-3 pb-2 text-sm">
          {failed && <div className="flex items-center gap-2">
            <p role="status">{i18nService.t('auxiliaryTimelineFailed')}</p>
            <button className="underline" type="button" onClick={() => setRefreshAttempt(value => value + 1)}>{i18nService.t('retry')}</button>
          </div>}
          {!failed && reports === null && <p role="status">{i18nService.t('loading')}</p>}
          {reports?.length === 0 && <p className="text-muted">{i18nService.t('auxiliaryTimelineEmpty')}</p>}
          {!selectedReport && ordered.map(report => (
            <button key={report.id} type="button" onClick={() => setActiveReportId(report.id)}
              className="block w-full rounded-md border border-border p-2 text-left hover:bg-surface">
              <span className="block text-muted">
                {time.format(report.start)} – {time.format(report.end)} · {i18nService.t('auxiliaryTimelineLevel').replace('{level}', String(report.level + 1))}
              </span>
              {report.summary.progress[0] && <span className="block truncate">{report.summary.progress[0]}</span>}
            </button>
          ))}
          {selectedReport && (() => {
            const report = selectedReport;
            const period = savedPeriod(report);
            const children = (report.children ?? []).flatMap(id => reportsById.get(id) ?? []);
            return <section className="space-y-1 rounded-md border border-border p-2">
              <button type="button" ref={reportHeading} className="underline" onClick={() => setActiveReportId(null)}>
                ← {i18nService.t('auxiliaryTimelineReports')}
              </button>
              <h4 className="font-medium">
                {i18nService.t('auxiliaryTimelineLevel').replace('{level}', String(report.level + 1))} · {formatElapsedDuration(report.end - report.start)}
              </h4>
              <p className="text-muted">{time.format(report.start)} – {time.format(report.end)}</p>
              <p className="text-muted">
                {report.toolCount !== undefined && i18nService.t('auxiliaryTimelineToolCalls').replace('{count}', String(report.toolCount))}
                {period !== undefined && <> · {i18nService.t('auxiliaryTimelineSavedPeriod')} {formatElapsedDuration(period)}</>}
                {report.workMs !== undefined && report.workMs !== period && <> · {i18nService.t('auxiliaryTimelineCoveredWork')} {formatElapsedDuration(report.workMs)}</>}
              </p>
              {[report.summary.progress, report.summary.uncertainties, report.summary.userActions].map((group, index) => group.length > 0 && (
                <div key={labels[index]} className="mt-2">
                  <h4 className="font-medium">{i18nService.t(labels[index])}</h4>
                  <ul className="list-disc pl-4">{group.map((item, itemIndex) => <li key={itemIndex}>{item}</li>)}</ul>
                </div>
              ))}
              {children.length > 0 && <details className="mt-2">
                <summary className="cursor-pointer">{i18nService.t('auxiliaryTimelineChildren')} · {children.length}</summary>
                {children.map(child => <button key={child.id} type="button" className="block w-full truncate py-1 text-left underline"
                  onClick={() => setActiveReportId(child.id)}>
                  {time.format(child.start)} · {child.summary.progress[0] || formatElapsedDuration(child.end - child.start)}
                </button>)}
              </details>}
            </section>;
          })()}
        </div>
      )}
    </details>
  );
}

function savedPeriod(report: DshDesktopReport): number | undefined {
  if (!report.policy) return undefined;
  try {
    const factors: unknown = JSON.parse(report.policy);
    if (!Array.isArray(factors) || factors.length > 5 || factors.length <= report.level
      || !factors.every(value => typeof value === 'number' && value > 0 && value <= 86_400_000)) return undefined;
    return factors.slice(0, report.level + 1).reduce((period, factor) => Math.round(period * factor));
  } catch {
    return undefined;
  }
}

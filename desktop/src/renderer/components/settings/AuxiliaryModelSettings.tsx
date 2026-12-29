import { useEffect, useId, useRef, useState } from 'react';

import type { DshAuxiliaryChoice, DshAuxiliaryEdit, DshAuxiliaryFeatureEdit, DshAuxiliaryPreference, DshAuxiliarySettings, DshTranslationProvider } from '../../../shared/dshEngine/auxiliarySettings';
import { DSH_TIMELINE_MINUTE_MS, DSH_TRANSLATION_PREFERENCES_CHANGED, isDshReportCadence } from '../../../shared/dshEngine/auxiliarySettings';
import { DshHostIpc } from '../../../shared/dshEngine/hostConstants';
import { i18nService } from '../../services/i18n';
import { configService } from '../../services/config';
import { SETTINGS_DESCRIPTION_TEXT, SETTINGS_ITEM_TITLE_TEXT, SETTINGS_SECTION_TITLE_TEXT } from './settingsTypography';

function modelKey(model: DshAuxiliaryChoice): string {
  return typeof model === 'string' ? model : JSON.stringify([model.provider, model.model]);
}

const SELECT_CLASS = 'w-full min-w-0 rounded-lg border border-border bg-surface px-2.5 py-2 text-sm text-foreground disabled:opacity-50';
const TRANSLATION_LANGUAGES = { zh: '简体中文', en: 'English', ja: '日本語', ko: '한국어', fr: 'Français', de: 'Deutsch', es: 'Español', pt: 'Português', ru: 'Русский' };

export default function AuxiliaryModelSettings({ onBack }: { onBack: () => void }) {
  const [data, setData] = useState<DshAuxiliarySettings | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<'load' | 'save' | 'restart' | null>(null);
  const [reload, setReload] = useState(0);
  const [translateOnExpand, setTranslateOnExpand] = useState(() => configService.getConfig().reasoningTranslationOnExpand === true);
  const writing = useRef(false);
  const id = useId();
  const t = i18nService.t.bind(i18nService);

  useEffect(() => {
    let current = true;
    setBusy(true);
    setError(null);
    const host = window.electron?.dshHost;
    if (!host?.getAuxiliarySettings || !host.setAuxiliaryPreference) {
      setError('restart');
      setBusy(false);
      return;
    }
    void host.getAuxiliarySettings().then(settings => {
      if (current) setData(settings);
    }).catch((reason: unknown) => {
      if (current) setError(isMissingHandler(reason, DshHostIpc.GetAuxiliarySettings) ? 'restart' : 'load');
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => { current = false; };
  }, [reload]);

  const save = async (edit: DshAuxiliaryEdit | DshAuxiliaryFeatureEdit) => {
    if (busy || writing.current || error || !data?.writable) return;
    writing.current = true;
    setBusy(true);
    try {
      const host = window.electron.dshHost;
      setData(await ('kind' in edit ? host.setAuxiliaryFeature(edit) : host.setAuxiliaryPreference(edit)));
      if ('kind' in edit ? edit.kind === 'translation' || edit.kind === 'translation-language' : edit.row === 'translation' || edit.row === 'default') {
        window.dispatchEvent(new Event(DSH_TRANSLATION_PREFERENCES_CHANGED));
      }
    } catch (reason) {
      setError(isMissingHandler(reason, DshHostIpc.SetAuxiliaryPreference) ? 'restart' : 'save');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };

  const renderRow = (row: DshAuxiliaryEdit['row'], label: string, preference: DshAuxiliaryPreference) => {
    if (!data) return null;
    const policies = row === 'default'
      ? [{ model: 'automatic' as const, label: t('auxiliaryModelAutomatic') }]
      : [{ model: 'auxiliary' as const, label: t('auxiliaryModelUseDefault') }, { model: 'primary' as const, label: t('auxiliaryModelPrimary') }];
    const models = [...policies, ...data.models.map(({ provider, model, label: name }) => ({ model: { provider, model }, label: name }))];
    const selected = modelKey(preference.model);
    const target = preference.model === 'auxiliary' ? data.default.model : preference.model;
    const route = target === 'automatic' ? data.automatic : target === 'primary' ? data.primary : target;
    const efforts = route && typeof route === 'object'
      ? data.models.find(model => model.provider === route.provider && model.model === route.model)?.efforts ?? [] : [];
    const effort = preference.reasoningEffort;
    const fieldsDisabled = busy || !!error || !data.writable;
    const labelId = `${id}-${row}-label`;
    const effortId = `${id}-${row}-effort`;

    return (
      <div className="grid gap-2 rounded-xl border border-border p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-1.5">
          <label className={SETTINGS_ITEM_TITLE_TEXT} id={labelId} htmlFor={`${id}-${row}`}>{label}</label>
          <select id={`${id}-${row}`} className={SELECT_CLASS} value={selected} disabled={fieldsDisabled} onChange={event => {
            const model = models.find(option => modelKey(option.model) === event.target.value)?.model;
            if (model) void save({ row, revision: preference.revision, model });
          }}>
            {!models.some(option => modelKey(option.model) === selected) && typeof preference.model === 'object' && (
              <option value={selected} disabled>{`${t('auxiliaryModelUnavailable')} · ${preference.model.provider}/${preference.model.model}`}</option>
            )}
            {models.map(option => <option key={modelKey(option.model)} value={modelKey(option.model)}>{option.label}</option>)}
          </select>
        </div>
        <div className="space-y-1.5">
          <label className={SETTINGS_ITEM_TITLE_TEXT} id={effortId} htmlFor={`${id}-${row}-reasoning`}>{t('auxiliaryModelReasoning')}</label>
          <select id={`${id}-${row}-reasoning`} aria-labelledby={`${labelId} ${effortId}`} className={SELECT_CLASS} value={effort ?? ''}
            disabled={fieldsDisabled || (efforts.length === 0 && effort === null)} onChange={event => {
              void save({ row, revision: preference.revision, reasoningEffort: event.target.value || null });
            }}>
            <option value="">{t('auxiliaryModelEffortDefault')}</option>
            {effort && !efforts.some(option => option.id === effort) && <option value={effort} disabled>{`${t('auxiliaryModelUnavailable')} · ${effort}`}</option>}
            {efforts.map(option => <option key={option.id} value={option.id}>{option.name ?? option.id}</option>)}
          </select>
        </div>
      </div>
    );
  };

  return (
    <section className="h-full space-y-3 overflow-y-auto px-1 pb-3" aria-labelledby={`${id}-heading`}>
      <button type="button" onClick={onBack} className="text-sm text-muted hover:text-foreground">← {t('modelProviders')}</button>
      <div>
        <h3 id={`${id}-heading`} className={SETTINGS_SECTION_TITLE_TEXT}>{t('auxiliaryModelSettings')}</h3>
        <p className={SETTINGS_DESCRIPTION_TEXT}>{t('auxiliaryModelDescription')}</p>
      </div>
      {busy && <p role="status" className={SETTINGS_DESCRIPTION_TEXT}>{t('loading')}</p>}
      {error && (
        <div role="alert" className="flex items-center gap-2 text-sm text-red-600 dark:text-red-400">
          {t(error === 'restart' ? 'auxiliaryModelRestartRequired' : error === 'load' ? 'auxiliaryModelLoadFailed' : 'auxiliaryModelSaveFailed')}
          {error !== 'restart' && (
            <button type="button" className="underline" disabled={busy} onClick={() => setReload(value => value + 1)}>{t('retry')}</button>
          )}
        </div>
      )}
      {data && renderRow('default', t('auxiliaryModelDefault'), data.default)}
      {data?.title && renderRow('session-title', t('auxiliaryModelSessionTitle'), data.title)}
      {data?.translationSettings && (
        <div className="space-y-2">
          <label className="flex items-center gap-3 text-sm">
            {t('auxiliaryTranslationProvider')}
            <select className={`${SELECT_CLASS} max-w-52`} value={data.translationSettings.provider}
              disabled={busy || !!error || !data.writable} onChange={event => {
                void save({ kind: 'translation', revision: data.translationSettings!.revision, provider: event.target.value as DshTranslationProvider });
              }}>
              <option value="bing">Bing</option>
              <option value="google">Google</option>
              <option value="llm">{t('auxiliaryTranslationSelectedModel')}</option>
            </select>
          </label>
          <label className="flex items-center gap-3 text-sm">
            {t('auxiliaryTranslationLanguage')}
            <select className={`${SELECT_CLASS} max-w-52`} value={data.translationSettings.targetLanguage}
              disabled={busy || !!error || !data.writable} onChange={event => {
                void save({ kind: 'translation-language', revision: data.translationSettings!.revision, targetLanguage: event.target.value });
              }}>
              <option value="auto">{t('auxiliaryTranslationFollowLanguage')}</option>
              {Object.entries(TRANSLATION_LANGUAGES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
              {data.translationSettings.targetLanguage !== 'auto' && !Object.prototype.hasOwnProperty.call(TRANSLATION_LANGUAGES, data.translationSettings.targetLanguage) && (
                <option value={data.translationSettings.targetLanguage}>{data.translationSettings.targetLanguage}</option>
              )}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={translateOnExpand} disabled={busy} onChange={event => {
              const enabled = event.target.checked;
              setBusy(true);
              void configService.updateConfig({ reasoningTranslationOnExpand: enabled }).then(() => setTranslateOnExpand(enabled))
                .catch(() => setError('save')).finally(() => setBusy(false));
            }} />
            {t('auxiliaryTranslateOnExpand')}
          </label>
        </div>
      )}
      {data?.tasks.translation && renderRow('translation', t('auxiliaryTranslationModel'), data.tasks.translation)}
      {data?.reportSettings && (
        <div className="space-y-1">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={data.reportSettings.enabled} disabled={busy || !!error || !data.writable} onChange={event => {
              void save({ kind: 'reports', revision: data.reportSettings!.revision, enabled: event.target.checked });
            }} aria-describedby={`${id}-reports-hint`} />
            {t('auxiliaryTimelineEnabled')}
          </label>
          <p id={`${id}-reports-hint`} className={SETTINGS_DESCRIPTION_TEXT}>{t('auxiliaryTimelineEnabledHint')}</p>
          {data.reportSettings.periods && <ReportCadence key={data.reportSettings.periods.join(',')} periods={data.reportSettings.periods}
            disabled={busy || !!error || !data.writable} onSave={periods => {
              void save({ kind: 'reports-cadence', revision: data.reportSettings!.revision, periods });
            }} />}
        </div>
      )}
      {data?.tasks['timeline-report'] && renderRow('timeline-report', t('auxiliaryTimelineModel'), data.tasks['timeline-report'])}
      {data?.tasks['auto-review'] && renderRow('auto-review', t('auxiliaryReviewModel'), data.tasks['auto-review'])}
    </section>
  );
}

function ReportCadence({ periods, disabled, onSave }: { periods: number[]; disabled: boolean; onSave: (periods: number[]) => void }) {
  const current = periods.map(period => period / DSH_TIMELINE_MINUTE_MS).join(', ');
  const [draft, setDraft] = useState(current);
  const draftPeriods = draft.trim().split(/[,，]/).map(value => Math.round(Number(value.trim()) * DSH_TIMELINE_MINUTE_MS));
  const invalid = !isDshReportCadence(draftPeriods);
  const help = useId();
  const t = i18nService.t.bind(i18nService);
  return (
    <div className="space-y-1.5 py-2">
      <label className={SETTINGS_ITEM_TITLE_TEXT} htmlFor={`${help}-field`}>{t('auxiliaryTimelineCadence')}</label>
      <div className="flex items-center gap-2">
        <input value={draft} id={`${help}-field`} className={SELECT_CLASS} aria-describedby={help} aria-invalid={invalid}
          disabled={disabled} onChange={event => setDraft(event.target.value)} />
        <button type="button" className="shrink-0 rounded-lg border border-border px-3 py-2 text-sm disabled:opacity-50"
          disabled={disabled || invalid || draft === current} onClick={() => onSave(draftPeriods)}>{t('save')}</button>
      </div>
      <p id={help} className={SETTINGS_DESCRIPTION_TEXT}>{t('auxiliaryTimelineCadenceHint')}</p>
    </div>
  );
}

function isMissingHandler(error: unknown, channel: string): boolean {
  return error instanceof Error && error.message.includes(`No handler registered for '${channel}'`);
}

import { PlusIcon, TrashIcon } from '@heroicons/react/24/outline';
import { reasoningLevels, type LocalReasoning, type ReasoningLevel } from '@shared/providers/modelThinking';
import { i18nService } from '../../services/i18n';

const initialLevels: LocalReasoning = {
  options: [
    { level: 'low', apiValue: 'low' },
    { level: 'medium', apiValue: 'medium' },
    { level: 'high', apiValue: 'high' },
  ],
  defaultLevel: 'medium',
};

const field = 'min-w-0 rounded-lg border border-border bg-surface px-2 py-1.5 text-foreground focus:border-primary';
const grid = 'grid grid-cols-[1fr_1.2fr_44px_26px] items-center gap-2';

export function ReasoningEditor({ value, onChange }: {
  value?: LocalReasoning;
  onChange: (next?: LocalReasoning) => void;
}) {
  const t = (key: Parameters<typeof i18nService.t>[0]) => i18nService.t(key);
  const options = value?.options ?? [];
  const unused = reasoningLevels.filter(level => !options.some(row => row.level === level));
  const next = unused[0];
  return (
    <section className="space-y-2 rounded-xl border border-border p-3 text-xs text-foreground">
      <div className="flex items-center justify-between">
        <span className="font-medium">{t('reasoningTitle')}</span>
        <button type="button" role="switch" aria-label={t('reasoningTitle')} aria-checked={!!value}
          onClick={() => onChange(value ? undefined : initialLevels)}
          className={`relative h-5 w-9 rounded-full transition-colors ${value ? 'bg-primary' : 'bg-muted/40'}`}>
          <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${value ? 'translate-x-4' : ''}`} />
        </button>
      </div>
      <p className="text-secondary">{t('reasoningHelp')}</p>
      {value && <>
        <div className={grid + ' text-secondary'}>
          <span>{t('reasoningLevel')}</span><span>{t('reasoningValue')}</span>
          <span className="text-center">{t('reasoningDefault')}</span>
        </div>
        {options.map(({ level, apiValue }, index) => (
          <div key={level} className={grid}>
            <select aria-label={t('reasoningLevel') + ' ' + (index + 1)} className={field} value={level}
              onChange={event => {
                const replacement = event.target.value as ReasoningLevel;
                onChange({
                  defaultLevel: value.defaultLevel === level ? replacement : value.defaultLevel,
                  options: options.map(row => row.level === level
                    ? { level: replacement, apiValue: apiValue === level ? replacement : apiValue } : row),
                });
              }}>
              {reasoningLevels.map(item => <option key={item} disabled={item !== level && !unused.includes(item)}>{item}</option>)}
            </select>
            <input className={field} value={apiValue} aria-label={level + ' ' + t('reasoningValue')}
              onChange={event => onChange({ ...value, options: options.map(row =>
                row.level === level ? { level, apiValue: event.target.value } : row) })} />
            <input className="justify-self-center accent-primary" type="radio" name="defaultReasoningLevel"
              aria-label={t('reasoningDefault') + ' ' + level} checked={value.defaultLevel === level}
              onChange={() => onChange({ ...value, defaultLevel: level })} />
            <button type="button" className="rounded-md p-1 text-secondary hover:bg-surface-raised disabled:opacity-30"
              aria-label={t('delete') + ' ' + level} disabled={options.length === 1}
              onClick={() => {
                const remaining = options.filter(row => row.level !== level);
                onChange({ options: remaining, defaultLevel: value.defaultLevel === level ? remaining[0].level : value.defaultLevel });
              }}>
              <TrashIcon className="h-4 w-4" />
            </button>
          </div>
        ))}
        {next && <button type="button" className="flex items-center gap-1 rounded-lg border border-border px-2 py-1.5 hover:bg-surface-raised"
          onClick={() => onChange({ ...value, options: [...options, { level: next, apiValue: next }] })}>
          <PlusIcon className="h-3.5 w-3.5" />{t('reasoningAdd')}
        </button>}
      </>}
    </section>
  );
}

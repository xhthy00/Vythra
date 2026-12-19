import { useEffect, useState } from 'react';
import { useSelector, useStore } from 'react-redux';

import type { SemanticView } from '../../../shared/dshEngine/semantic';
import { i18nService } from '../../services/i18n';
import type { RootState } from '../../store';
import { SETTINGS_DESCRIPTION_TEXT, SETTINGS_ITEM_TITLE_TEXT } from '../settings/settingsTypography';

type Draft = {
  scope: string;
  datasets: NonNullable<SemanticView['datasets']>;
  initial: string;
  value: string;
  failed?: boolean;
};

// Connections belong to the account. Only their IDs are stored as agent defaults,
// separately from the agent profile and its language model.
export function useAgentSemanticModel(open: boolean, agentId: string | null, saving: boolean) {
  const store = useStore<RootState>();
  const owner = useSelector((state: RootState) => state.auth.ownerAccountKey);
  const generation = useSelector((state: RootState) => state.auth.accountGeneration);
  const scope = JSON.stringify([owner, generation, agentId]);
  const invoke = typeof window === 'undefined' ? undefined : window.electron?.dshHost?.semantic;
  const [draft, setDraft] = useState<Draft | null>(null);

  useEffect(() => {
    setDraft(null);
    if (!open || !invoke) return;
    let cancelled = false;
    void (async () => {
      try {
        const view = await invoke({ action: 'list', agent: agentId ?? '' });
        if (cancelled) return;
        if (view.error || !view.datasets) throw new Error();
        // The list endpoint also returns main's default when no agent exists yet.
        const initial = agentId ? view.selected ?? '' : '';
        setDraft({ scope, datasets: view.datasets, initial, value: initial });
      } catch {
        if (!cancelled) setDraft({ scope, datasets: [], initial: '', value: '', failed: true });
      }
    })();
    return () => { cancelled = true; };
  }, [open, invoke, agentId, scope]);

  const current = open && draft?.scope === scope ? draft : null;
  const dirty = !!current && current.initial !== current.value;
  const save = async (target: string) => {
    if (!dirty || !current) return;
    const auth = store.getState().auth;
    if (!invoke || !target || (agentId && agentId !== target) ||
        owner !== auth.ownerAccountKey || generation !== auth.accountGeneration) {
      throw new Error('Semantic model scope changed');
    }
    const result = await invoke({ action: 'select', agent: target, dataset: current.value });
    if (result.error || result.selected !== current.value) throw new Error('Semantic model save failed');
    window.dispatchEvent(new Event('app:semanticDefaultChanged'));
  };

  const hint = !current ? 'semanticDataLoading' : current.failed ? 'semanticDataUnavailable'
    : current.datasets.length ? 'semanticDataDefaultHint' : 'semanticDataNoConnections';
  const field = invoke && open ? (
    <label className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 ${agentId ? '' : 'rounded-xl border border-border bg-surface'}`}>
      <span className="min-w-[160px] flex-1">
        <span className={`${SETTINGS_ITEM_TITLE_TEXT} font-medium text-foreground`}>
          {i18nService.t('semanticDataAgentDefault')}
        </span>
        <span className={`mt-0.5 block ${SETTINGS_DESCRIPTION_TEXT} text-secondary`}>
          {i18nService.t(hint)}
        </span>
      </span>
      <select
        aria-label={i18nService.t('semanticDataAgentDefault')}
        className="h-8 w-[232px] max-w-full truncate rounded-lg border border-border bg-surface px-2 text-[13px] text-foreground disabled:opacity-60"
        value={current?.value ?? ''}
        disabled={saving || !current?.datasets.length}
        onChange={event => current && setDraft({ ...current, value: event.target.value })}
      >
        <option value="">{i18nService.t(!current || current.failed ? hint : 'semanticDataNone')}</option>
        {current?.datasets.map(item => (
          <option key={item.id} value={item.id}>
            {item.name === item.model ? item.name : `${item.name} · ${item.model}`} · {item.version.slice(0, 12)}
          </option>
        ))}
      </select>
    </label>
  ) : null;
  return { field, dirty, save };
}

import { Config, installReports, liveConfig, registerProjection, TimelineStorage } from '@deepseek-ai/dsh-timeline';
import { getHostState } from './shared-state.mjs';

export { Config };
export const name = 'vythra-timeline-reports';
export const inject = ['agents', 'sessions', 'sessionProjections', 'llm'];

export async function apply(ctx, input) {
  // An enabled standalone Timeline owns this projection already.
  if ([...ctx.get('loader')?.entries() ?? []].some(entry => !entry.disabled
    && ['@deepseek-ai/dsh-timeline', '@magolor/dsh-timeline'].includes(entry.options.name.replace(/^cordis:/u, '')))) return;
  const state = getHostState(ctx);
  const config = liveConfig(input, () => {
    const value = ctx.get('settings')?.describe({ redactSecrets: true })?.find(row => row.ns === 'locale')?.value;
    return typeof value?.preference === 'string' ? value.preference : Intl.DateTimeFormat().resolvedOptions().locale;
  });
  const projection = await registerProjection(ctx);
  const storage = new TimelineStorage(ctx, projection, config);
  installReports(ctx, config, storage, agent => {
    const binding = state.sessionContexts.get(agent.session.id);
    return Boolean(binding?.coworkSessionId && !binding.sideChat && !binding.remoteRequestId && !binding.imDeliveryInstruction);
  });
}

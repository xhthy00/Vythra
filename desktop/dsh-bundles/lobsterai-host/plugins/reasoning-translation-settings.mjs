import z from '@deepseek-ai/schemastery';
import { getHostState } from './shared-state.mjs';

export const name = 'vythra-reasoning-translation';
export const Config = z.object({
  provider: z.union(['bing', 'google', 'llm']).default('bing').volatile(),
  targetLanguage: z.string().pattern(/^(?:auto|[a-z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,2})$/).default('auto').volatile(),
});

export function apply(ctx, config) {
  const state = getHostState(ctx);
  const preferences = () => ({ provider: config.provider.get(), targetLanguage: config.targetLanguage.get() });
  state.reasoningTranslationPreferences = preferences;
  ctx.effect(() => () => {
    if (state.reasoningTranslationPreferences === preferences) delete state.reasoningTranslationPreferences;
  });
}

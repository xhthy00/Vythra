import { AuxiliaryModel } from '@deepseek-ai/dsh-auxiliary-model';
import { classifyRisk } from '@deepseek-ai/dsh-experimental-auto-review';

// DSH splits expanded reasoning into paragraphs and keeps the source separators.
function reasoningFragments(text, maxTextChars, running) {
  const fragments = [];
  const separator = /\r?\n(?:[\t ]*\r?\n)+/g;
  let start = 0;
  while (true) {
    const match = separator.exec(text);
    let remaining = text.slice(start, match?.index ?? text.length);
    while (remaining.length > maxTextChars) {
      let cut = maxTextChars;
      if (/[\uD800-\uDBFF]/.test(remaining.charAt(cut - 1))) cut -= 1;
      const whitespace = remaining.slice(0, cut).search(/\s+\S*$/);
      if (whitespace > 0) cut = whitespace;
      const source = remaining.slice(0, cut);
      remaining = remaining.slice(cut);
      const suffix = remaining.match(/^\s+/)?.[0] ?? '';
      remaining = remaining.slice(suffix.length);
      fragments.push({ text: source, suffix });
    }
    fragments.push({ text: remaining, suffix: match?.[0] ?? '', incomplete: !match && running });
    if (!match) return fragments;
    start = match.index + match[0].length;
  }
}

export function createDesktopAuxiliaryActions(ctx, state) {
  const slot = AuxiliaryModel.bindSlot(ctx, {
    id: 'auto-review', defaultModel: 'primary', defaultEffort: 'inherit', notice: 'fullAccess',
    label: { en: 'Auto review', zh: '自动审查', ja: '自動レビュー', de: 'Automatische Prüfung',
      es: 'Revisión automática', fr: 'Vérification automatique', pt: 'Revisão automática', ru: 'Автопроверка' },
  });

  function checkBinding(sessionId, coworkSessionId) {
    const binding = state.sessionContexts.get(sessionId);
    if (typeof sessionId !== 'string' || !sessionId || typeof coworkSessionId !== 'string' || !coworkSessionId
      || (binding?.coworkSessionId && binding.coworkSessionId !== coworkSessionId)
      || binding?.sideChat || binding?.remoteRequestId) throw new Error('Desktop auxiliary session binding changed');
  }

  return {
    async translate({ sessionId, coworkSessionId, text, targetLanguage, running }, signal) {
      checkBinding(sessionId, coworkSessionId);
      const translator = ctx.get('translator');
      const preferences = state.reasoningTranslationPreferences?.();
      if (!translator || !preferences || typeof text !== 'string' || !text.trim() || text.length > 64_000
        || typeof targetLanguage !== 'string') throw new Error('Reasoning translation unavailable');
      const language = preferences.targetLanguage === 'auto' ? targetLanguage : preferences.targetLanguage;
      const output = [];
      for (const fragment of reasoningFragments(text, Math.max(2, translator.maxTextChars), running === true)) {
        if (fragment.incomplete || !fragment.text.trim()) { output.push(fragment.text, fragment.suffix); continue; }
        signal.throwIfAborted();
        checkBinding(sessionId, coworkSessionId);
        const spec = translator.resolve({ sessionId, text: fragment.text, targetLanguage: language, provider: preferences.provider });
        try {
          output.push(await translator.translate(spec, signal));
        } catch (error) {
          if (error?.code !== 'TRANSLATION_SESSION_INACTIVE') throw error;
          signal.throwIfAborted();
          const activated = await ctx.get('sessionController').resolveAgent(sessionId);
          if ('error' in activated) throw activated.error;
          signal.throwIfAborted();
          checkBinding(sessionId, coworkSessionId);
          output.push(await translator.translate(spec, signal));
        }
        output.push(fragment.suffix);
      }
      signal.throwIfAborted();
      return output.join('');
    },

    async advise({ sessionId, coworkSessionId, callId }, requestSignal) {
      checkBinding(sessionId, coworkSessionId);
      const key = JSON.stringify([sessionId, callId]);
      const pending = state.desktopReviewCalls?.get(key);
      if (!pending || pending.signal.aborted) return null;
      const workingDirectory = ctx.get('workingDirectory');
      const llm = ctx.get('llm');
      if (!workingDirectory || !llm) return null;
      const signal = AbortSignal.any([requestSignal, pending.signal, AbortSignal.timeout(20_000)]);
      const result = await classifyRisk({ workingDirectory, llm }, slot, pending.agent, pending, signal, new Map());
      signal.throwIfAborted();
      checkBinding(sessionId, coworkSessionId);
      if (state.desktopReviewCalls?.get(key) !== pending) return null;
      return { risk: result.risk, decision: result.decision, reason: result.reason };
    },
  };
}

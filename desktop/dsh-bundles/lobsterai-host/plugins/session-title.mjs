import { setTimeout as delay } from 'node:timers/promises';
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm';
import { bindSessionTitleModel } from '@deepseek-ai/dsh-session-title-llm';

const system = [
  'Create a concise title for an AI coding-assistant session from the supplied human messages.',
  'Return only the title on one line, in plain text, with no quotes, prefix, explanation, Markdown, XML, or terminal control codes.',
  'Use the language of the messages. Aim for about five words or ten CJK characters.',
].join('\n');

export function createDesktopSessionTitle(ctx, state) {
  const slot = bindSessionTitleModel(ctx, 'builtin');

  return async function generateDesktopSessionTitle(payload, requestSignal) {
    const { sessionId, coworkSessionId, text } = payload ?? {};
    if (typeof sessionId !== 'string' || !sessionId || sessionId.length > 128
      || typeof coworkSessionId !== 'string' || !coworkSessionId || coworkSessionId.length > 128
      || typeof text !== 'string' || !text.trim() || text.length > 2_000
      || Array.from(text).length > 1_000 || Buffer.byteLength(text, 'utf8') > 4_096) {
      throw new Error('Invalid desktop title request');
    }

    const timeout = AbortSignal.timeout(5_000);
    const signal = requestSignal ? AbortSignal.any([timeout, requestSignal]) : timeout;
    const sessions = ctx.get('sessions');
    const llm = ctx.get('llm');
    if (!sessions || !llm) return { title: null };

    function readBoundRoute() {
      const bound = state.sessionContexts.get(sessionId);
      const session = sessions.get(sessionId);
      if ((bound?.coworkSessionId && bound.coworkSessionId !== coworkSessionId)
        || bound?.sideChat || session?.header?.origin === 'subagent' || session?.header?.isSeeded) {
        throw new Error('Desktop title session binding changed');
      }
      return bound?.coworkSessionId === coworkSessionId ? session?.requestHeader()?.config : undefined;
    }

    let primary = readBoundRoute();
    while (!primary?.provider || !primary.model) {
      await delay(50, undefined, { signal });
      primary = readBoundRoute();
    }
    const { route, configure } = await slot.resolve({ provider: primary.provider, model: primary.model }, signal);
    const call = await llm.prepareCall({ ...route, maxTokens: 4096 }, signal, configure);
    if (!readBoundRoute()) return { title: null };
    signal.throwIfAborted();
    const response = new BlockAssembler();
    const content = 'Generate the session title from this JSON array of human messages:\n' + JSON.stringify([{ text }]);
    for await (const chunk of call.stream({
      ...call.config,
      messages: [createUserMessage({ content: [{ type: 'text', text: content }], source: { kind: 'dsh-session-title-llm' } })],
      system,
      sessionId,
      purpose: 'session-title',
      signal,
    })) {
      signal.throwIfAborted();
      response.push(chunk);
    }
    signal.throwIfAborted();
    const blocks = response.blocks();
    if (response.finish.kind !== 'stop' || blocks.some(block => block.type === 'tool-call') || !readBoundRoute()) {
      return { title: null };
    }
    const title = blocks.filter(block => block.type === 'text').map(block => block.text).join(' ')
      .split(/\r?\n/u).map(line => line.trim()).find(Boolean);
    const emphasis = title?.match(/^(?<marker>\*{1,3})(?<inner>\S(?:.*\S)?)\k<marker>$/u)?.groups;
    return { title: emphasis && !emphasis.inner.includes(emphasis.marker) ? emphasis.inner : title ?? null };
  };
}

const fs = require('node:fs');
const path = require('node:path');

// Called after the assistant message and its usage have been committed. A null
// step result keeps the current turn (and its cancellation signal) alive.
function continueTruncatedStep(agent, turn, finish, decision, message, signal) {
  signal.throwIfAborted();

  // The LLM runtime annotates a cut at the reduced context-window output cap.
  // The compaction hook has already had its chance to recover that request.
  if (finish.maxTokens !== undefined) {
    throw new LlmError('The response ran out of context space.', 'CONTEXT_WINDOW_EXCEEDED');
  }
  if (agent.inbox.nextStep.length > 0) return null;

  const previous = lobsterOutputContinuations.get(agent);
  const count = previous?.turn === turn ? previous.count : 0;
  const maxContinuations = 2;
  if (count >= maxContinuations) {
    throw new LlmError('The response reached the automatic continuation limit.', 'LOBSTER_OUTPUT_CONTINUATION_LIMIT');
  }

  const sourceKind = 'lobsterai-output-continuation';
  const hasText = message.content.some(block => block.type === 'text' && block.text.trim().length > 0);
  const retryWithoutText = decision.messages.some(input => input.source.kind === sourceKind && input.source.withoutText);
  if (!hasText && retryWithoutText) {
    throw new LlmError('The continuation reached the output limit again without producing an answer.', 'LOBSTER_OUTPUT_NO_PROGRESS');
  }

  const notice = createUserMessage({
    source: { kind: sourceKind, withoutText: !hasText },
    content: [{
      type: 'text',
      text: 'Your previous response reached its output limit. Continue the original task from the cutoff. '
        + 'Use existing results, avoid repeating text or completed actions, and give the answer or take the next concrete step.',
    }],
  });
  appendLobsterContinuationContext(agent.session, 'plugin:lobsterai/passive-context', { id: notice.id, kind: sourceKind });
  lobsterOutputContinuations.set(agent, { turn, count: count + 1, noticeId: notice.id });
  agent.inject(notice);
  return null;
}

function discardTruncatedStepNotice(agent, turn) {
  const continuation = lobsterOutputContinuations.get(agent);
  if (continuation?.turn !== turn) return;
  // A stop before step/start can return the claimed notice to the next-turn
  // inbox. The synthetic continuation belongs only to the ending turn.
  agent.inbox.remove(continuation.noticeId);
}

module.exports = {
  description: 'continue output-limited agent steps in the same cancellable turn',
  apply(root) {
    const file = path.join(root, 'node_modules/@deepseek-ai/dsh-agent-loop/lib/index.js');
    const importLine = 'import { appendPluginRecord as appendLobsterContinuationContext } from "@deepseek-ai/dsh-session-store";';
    const before = 'if (finish.kind === "max-tokens") return { kind: "max-tokens" };';
    const after = 'if (finish.kind === "max-tokens") return continueTruncatedStep(this, turn, finish, decision, message, signal);';
    const claimReturn = 'this.inbox.returnClaims();';
    const discardNotice = 'discardTruncatedStepNotice(this, turn);';
    const source = fs.readFileSync(file, 'utf8');
    if (source.includes(importLine) && source.includes(after) && source.includes(discardNotice)
      && source.includes(continueTruncatedStep.toString()) && source.includes(discardTruncatedStepNotice.toString())) return;
    if (source.split(before).length !== 2) throw new Error('Pinned DSH max-tokens branch changed');
    if (source.split(claimReturn).length !== 2) throw new Error('Pinned DSH inbox claim return changed');
    const prefix = source.includes(importLine) ? '' : `${importLine}\n`;
    fs.writeFileSync(file, prefix + source.replace(before, after)
      .replace(claimReturn, `${claimReturn}\n\t\t\t\t${discardNotice}`)
      + '\nconst lobsterOutputContinuations = new WeakMap();\n' + continueTruncatedStep.toString()
      + '\n' + discardTruncatedStepNotice.toString() + '\n');
  },
};

export const SEMANTIC_SKILL_NAME = 'semantic'

// Retrieval only. This content may include host-supplied text and cannot authorize a turn.
export function semanticQuestion(messages) {
  return messages.filter(message => message?.source?.kind === 'user').flatMap(message =>
    typeof message.content === 'string'
      ? [message.content]
      : Array.isArray(message.content)
        ? message.content.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text)
        : [])
    .join(' ')
    .replace(/(^|\s)\/semantic(?=\s|$)/gu, '$1')
    .trim()
}

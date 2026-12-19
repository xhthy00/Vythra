export type InputTriggerChar = '/' | '@';

export interface InputTriggerToken {
  trigger: InputTriggerChar;
  query: string;
  start: number;
  end: number;
  quoted: boolean;
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;
const WHITESPACE = /\s/u;

function boundaryAllowed(draft: string, index: number, trigger: InputTriggerChar): boolean {
  if (index === 0) return true;
  const previous = draft.charAt(index - 1);
  if (WHITESPACE.test(previous)) return true;
  if (WORD_CHAR.test(previous)) return false;
  if (trigger === '/') {
    if (previous === '/') return false;
    if (previous === ':' && index >= 2 && !WHITESPACE.test(draft.charAt(index - 2))) return false;
  } else {
    if (previous === '/' || previous === '\\') return false;
    if (previous === ':' && index >= 2 && !WHITESPACE.test(draft.charAt(index - 2))) return false;
  }
  return true;
}

function atToken(draft: string, caret: number): Omit<InputTriggerToken, 'end'> | null {
  const before = draft.slice(0, caret);
  const quotedStart = before.lastIndexOf('@"');
  if (quotedStart !== -1) {
    const quotedQuery = before.slice(quotedStart + 2);
    if (!quotedQuery.includes('"') && boundaryAllowed(draft, quotedStart, '@')) {
      return { trigger: '@', query: quotedQuery, start: quotedStart, quoted: true };
    }
  }

  const token = /\S*$/u.exec(before)?.[0] ?? '';
  let localAt = token.lastIndexOf('@');
  while (localAt >= 0) {
    const index = before.length - token.length + localAt;
    if (boundaryAllowed(draft, index, '@')) {
      return { trigger: '@', query: before.slice(index + 1), start: index, quoted: false };
    }
    localAt = token.lastIndexOf('@', localAt - 1);
  }
  return null;
}

function tokenEnd(draft: string, caret: number, quoted: boolean): number {
  if (quoted) {
    const close = draft.indexOf('"', caret);
    return close === -1 ? draft.length : close + 1;
  }
  let end = caret;
  while (end < draft.length && !WHITESPACE.test(draft.charAt(end))) end += 1;
  return end;
}

/**
 * Detect a live `/` or `@` token at the caret. Trigger characters only start
 * at the beginning of the draft or after whitespace/punctuation; URL slashes
 * and email `@` characters stay ordinary text.
 */
export function detectInputTrigger(draft: string, caret: number): InputTriggerToken | null {
  const position = Math.min(Math.max(caret, 0), draft.length);
  const at = atToken(draft, position);
  if (at) return { ...at, end: tokenEnd(draft, position, at.quoted) };

  for (let index = position - 1; index >= 0; index -= 1) {
    const char = draft.charAt(index);
    if (WHITESPACE.test(char)) return null;
    if (char !== '/') continue;
    if (draft.charAt(index + 1) === '/') continue;
    if (!boundaryAllowed(draft, index, '/')) continue;
    return {
      trigger: '/',
      query: draft.slice(index + 1, position),
      start: index,
      end: tokenEnd(draft, position, false),
      quoted: false,
    };
  }
  return null;
}

export function replaceInputTrigger(
  draft: string,
  token: Pick<InputTriggerToken, 'start' | 'end'>,
  insertion: string,
): { value: string; caret: number } {
  const start = Math.min(Math.max(token.start, 0), draft.length);
  const end = Math.min(Math.max(token.end, start), draft.length);
  const value = `${draft.slice(0, start)}${insertion}${draft.slice(end)}`;
  return { value, caret: start + insertion.length };
}

/**
 * Format a workspace-relative path as a DSH file mention. Directory picks end
 * with `/`; `drill` leaves a quoted directory intentionally open so completion
 * can continue inside it.
 */
export function formatFileMention(
  relativePath: string,
  kind: 'file' | 'directory',
  options: { preserveQuote?: boolean; drill?: boolean } = {},
): string | undefined {
  const normalized = relativePath.trim().replace(/\\/g, '/').replace(/^\.\/+/, '');
  if (!normalized) return undefined;
  if (/[\u0000-\u001f\u007f-\u009f"]/u.test(normalized)) return undefined;
  const path = kind === 'directory' && !normalized.endsWith('/') ? `${normalized}/` : normalized;
  const quoted = options.preserveQuote === true || /\s/u.test(path);
  if (!quoted) return `@${path}`;
  if (kind === 'directory' && options.drill === true) return `@"${path}`;
  return `@"${path}"`;
}

export function triggerTokenKey(token: Pick<InputTriggerToken, 'trigger' | 'start' | 'query'>): string {
  return `${token.trigger}:${token.start}:${token.query}`;
}

import { describe, expect, test } from 'vitest';

import {
  detectInputTrigger,
  formatFileMention,
  replaceInputTrigger,
  triggerTokenKey,
} from './inputTrigger';

describe('detectInputTrigger', () => {
  test('detects a slash skill token at the start, after whitespace and after punctuation', () => {
    expect(detectInputTrigger('/sem', 4)).toEqual({
      trigger: '/', query: 'sem', start: 0, end: 4, quoted: false,
    });
    expect(detectInputTrigger('请 /sem', 6)).toMatchObject({ trigger: '/', query: 'sem', start: 2, end: 6 });
    expect(detectInputTrigger('你好，/sem', 7)).toMatchObject({ trigger: '/', query: 'sem', start: 3, end: 7 });
    expect(detectInputTrigger('/sem 后面的内容', 4)).toMatchObject({ trigger: '/', query: 'sem', end: 4 });
  });

  test('ignores slashes inside words, URLs and double-slash forms', () => {
    expect(detectInputTrigger('abc/sem', 7)).toBeNull();
    expect(detectInputTrigger('https://example.com/a', 21)).toBeNull();
    expect(detectInputTrigger('http:/x', 7)).toBeNull();
    expect(detectInputTrigger('//sem', 5)).toBeNull();
    expect(detectInputTrigger('foo / bar', 9)).toBeNull();
  });

  test('detects @ tokens only at a token boundary and supports quoted open paths', () => {
    expect(detectInputTrigger('@src/fo', 7)).toEqual({
      trigger: '@', query: 'src/fo', start: 0, end: 7, quoted: false,
    });
    expect(detectInputTrigger('看 @docs/a b', 9)).toMatchObject({ trigger: '@', query: 'docs/a', start: 2, end: 9 });
    expect(detectInputTrigger('你好，@src', 7)).toMatchObject({ trigger: '@', query: 'src', start: 3, end: 7 });
    expect(detectInputTrigger('@"docs/my report', 16)).toEqual({
      trigger: '@', query: 'docs/my report', start: 0, end: 16, quoted: true,
    });
    expect(detectInputTrigger('看看，@"docs/my report', 19)).toMatchObject({
      trigger: '@', query: 'docs/my report', start: 3, quoted: true,
    });
    expect(detectInputTrigger('@src/fo 后面的内容', 7)).toMatchObject({ trigger: '@', query: 'src/fo', end: 7 });
  });

  test('ignores email addresses and closed quoted mentions', () => {
    expect(detectInputTrigger('user@example.com', 16)).toBeNull();
    expect(detectInputTrigger('https://x/@user', 15)).toBeNull();
    expect(detectInputTrigger('@"foo bar"', 11)).toBeNull();
  });
});

describe('input trigger editing', () => {
  test('replaces only the trigger span and returns the caret after the insertion', () => {
    const token = detectInputTrigger('请看 @doc', 9)!;
    expect(replaceInputTrigger('请看 @doc 后面', token, '@docs/report.md ')).toEqual({
      value: '请看 @docs/report.md  后面',
      caret: 19,
    });
  });

  test('keeps an input trigger key stable per trigger, start and query', () => {
    expect(triggerTokenKey({ trigger: '/', start: 0, query: 'sem' })).toBe('/:0:sem');
    expect(triggerTokenKey({ trigger: '@', start: 2, query: 'src' })).toBe('@:2:src');
  });
});

describe('formatFileMention', () => {
  test('formats files, folders and spaced paths', () => {
    expect(formatFileMention('src/foo.ts', 'file')).toBe('@src/foo.ts');
    expect(formatFileMention('src', 'directory')).toBe('@src/');
    expect(formatFileMention('docs/my report.docx', 'file')).toBe('@"docs/my report.docx"');
    expect(formatFileMention('my dir', 'directory')).toBe('@"my dir/"');
    expect(formatFileMention('my dir', 'directory', { drill: true })).toBe('@"my dir/');
    expect(formatFileMention('src/foo.ts', 'file', { preserveQuote: true })).toBe('@"src/foo.ts"');
  });

  test('normalizes Windows separators and rejects paths the mention grammar cannot represent', () => {
    expect(formatFileMention('src\\foo.ts', 'file')).toBe('@src/foo.ts');
    expect(formatFileMention('', 'file')).toBeUndefined();
    expect(formatFileMention('bad"name.ts', 'file')).toBeUndefined();
    expect(formatFileMention('bad\u0000name.ts', 'file')).toBeUndefined();
  });
});

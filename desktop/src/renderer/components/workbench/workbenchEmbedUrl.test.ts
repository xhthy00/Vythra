import { describe, expect, test } from 'vitest';

import { buildWorkbenchEmbedHash, buildWorkbenchEmbedUrl } from './workbenchEmbedUrl';

const target = {
  panelKey: 'vythra.app.contract-review',
  packageName: '@acme/contract-review',
  theme: 'dark' as const,
};

describe('buildWorkbenchEmbedHash', () => {
  test('carries the flag, panel, owning package and theme', () => {
    expect(buildWorkbenchEmbedHash(target)).toBe(
      'vythra-workbench=1&panel=vythra.app.contract-review&pkg=%40acme%2Fcontract-review&theme=dark',
    );
  });

  test('never carries a session, token or language', () => {
    const params = new URLSearchParams(buildWorkbenchEmbedHash(target));
    expect([...params.keys()].sort()).toEqual(['panel', 'pkg', 'theme', 'vythra-workbench']);
  });
});

describe('buildWorkbenchEmbedUrl', () => {
  test('keeps the authenticated query and replaces the hash', () => {
    expect(buildWorkbenchEmbedUrl('http://127.0.0.1:4321/?token=abc#old', target)).toBe(
      'http://127.0.0.1:4321/?token=abc#vythra-workbench=1&panel=vythra.app.contract-review&pkg=%40acme%2Fcontract-review&theme=dark',
    );
  });

  test('falls back to string concatenation for an unparsable base', () => {
    expect(buildWorkbenchEmbedUrl('not a url#old', target)).toBe(
      `not a url#${buildWorkbenchEmbedHash(target)}`,
    );
  });
});

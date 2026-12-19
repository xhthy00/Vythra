import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, test } from 'vitest';

import DshChevronDownIcon from './DshChevronDownIcon';
import DshWorkspaceFolderIcon from './DshWorkspaceFolderIcon';

describe('DSH workspace chip icons', () => {
  test('uses the filled folder-open artwork when a workspace is selected', () => {
    const html = renderToStaticMarkup(React.createElement(DshWorkspaceFolderIcon, { open: true }));

    expect(html).toContain('viewBox="0 0 16 16"');
    expect(html).toContain('M2.55912 7.93683');
    expect(html).toContain('opacity="0.16"');
    expect(html).not.toContain('vector-effect');
  });

  test('falls back to DSH folder-close outline without a workspace', () => {
    const html = renderToStaticMarkup(React.createElement(DshWorkspaceFolderIcon, { open: false }));

    expect(html).toContain('viewBox="0 0 16 16"');
    expect(html).toContain('M1.50439 3.11059');
    expect(html).toContain('M3.63501 7.66614H12.3647');
    expect(html).toContain('vector-effect="non-scaling-stroke"');
  });

  test('uses the 14px DSH chevron outline', () => {
    const html = renderToStaticMarkup(React.createElement(DshChevronDownIcon));

    expect(html).toContain('viewBox="1 1 14 14"');
    expect(html).toContain('M4 6L7.29289 9.29289');
    expect(html).toContain('vector-effect="non-scaling-stroke"');
  });
});

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vitest';

import type { CoworkMessage } from '../../types/cowork';
import { ActivityEntryVariant } from './constants';
import ThinkingBlock from './ThinkingBlock';

const thinkingMessage = (content: string, isStreaming: boolean): CoworkMessage => ({
  id: 'think-1',
  type: 'assistant',
  content,
  timestamp: 0,
  metadata: { isThinking: true, isStreaming },
});

test('a finished thought shows an icon, fold arrow, and single-line preview without revealing later lines', () => {
  const html = renderToStaticMarkup(React.createElement(ThinkingBlock, {
    message: thinkingMessage('**Check runtime**\nHidden until expanded', false),
    variant: ActivityEntryVariant.Row,
  }));
  expect(html).toContain('<button');
  expect(html).toContain('深度思考');
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('data-activity-step-kind="thinking"');
  expect(html).toContain('data-activity-label="settled"');
  expect(html).toContain('data-activity-step-summary');
  expect(html).toContain('Check runtime');
  expect(html).not.toContain('**Check runtime**');
  expect(html).not.toContain('Hidden until expanded');
  expect(html).not.toContain('data-activity-live-detail');
  // Leading thinking icon + trailing disclosure chevron.
  expect(html.match(/<svg\b/g)).toHaveLength(2);
});

test('a finished thought with empty content omits the summary preview', () => {
  const html = renderToStaticMarkup(React.createElement(ThinkingBlock, {
    message: thinkingMessage('   \n  ', false),
    variant: ActivityEntryVariant.Row,
  }));
  expect(html).toContain('深度思考');
  expect(html).not.toContain('data-activity-step-summary');
});

test('a thought that is still streaming keeps its name, shimmers, and previews the completed first line', () => {
  const html = renderToStaticMarkup(React.createElement(ThinkingBlock, {
    message: thinkingMessage('Working through the options\nStill streaming this line', true),
    variant: ActivityEntryVariant.Row,
  }));
  expect(html).toContain('深度思考');
  expect(html).toContain('data-activity-label="live"');
  expect(html).toContain('data-activity-step-summary');
  expect(html).toContain('Working through the options');
  expect(html).toContain('cowork-activity-shimmer');
  expect(html).not.toContain('Still streaming this line');
  expect(html).not.toContain('data-activity-live-detail');
});

test('a streaming thought the run no longer treats as live settles its line', () => {
  const html = renderToStaticMarkup(React.createElement(ThinkingBlock, {
    message: thinkingMessage('Quiet for a while\nSecond line stays hidden', true),
    variant: ActivityEntryVariant.Row,
    isLive: false,
  }));
  expect(html).toContain('深度思考');
  expect(html).toContain('data-activity-label="settled"');
  expect(html).toContain('data-activity-step-summary');
  expect(html).toContain('Quiet for a while');
  expect(html).not.toContain('Second line stays hidden');
  expect(html).not.toContain('data-activity-live-detail');
});

test('an open thought uses the DSH compact Markdown body instead of a bordered panel', () => {
  const html = renderToStaticMarkup(React.createElement(ThinkingBlock, {
    message: thinkingMessage('**Check runtime**\nHidden until expanded', true),
  }));
  expect(html).toContain('data-expanded="true"');
  expect(html).toContain('cowork-activity-reasoning-body');
  expect(html).toContain('cowork-activity-reasoning-markdown');
  expect(html).toMatch(/<strong[^>]*>Check runtime<\/strong>/);
  expect(html).toContain('Hidden until expanded');
  expect(html).not.toContain('data-activity-step-summary');
  expect(html).not.toContain('rounded-lg border border-border');
});

import { readFileSync } from 'fs';
import { resolve } from 'path';
import { expect, test } from 'vitest';

import {
  getAppMainSurfaceClassName,
  getAppMainSurfaceEdgeClassName,
  getAppShellBackgroundClassName,
  getSidebarSurfaceClassName,
  WINDOWS_TITLE_BAR_HEIGHT_CLASS_NAME,
  WINDOWS_TITLE_BAR_SURFACE_CLASS_NAME,
} from './frameSurface';

test('the Windows frame carries the sidebar fill across the title strip and rounds the Q&A surface', () => {
  expect(WINDOWS_TITLE_BAR_SURFACE_CLASS_NAME).toBe('bg-[var(--lobster-sidebar-bg)]');
  expect(getAppMainSurfaceClassName('win32')).toContain('rounded-tl-[16px]');
  expect(getAppMainSurfaceClassName('win32')).toContain('[corner-shape:round]');
  expect(getAppMainSurfaceClassName('linux')).not.toContain('rounded');
  expect(WINDOWS_TITLE_BAR_HEIGHT_CLASS_NAME).toBe('h-10');
});

test('the sidebar keeps a hairline divider only on non-Windows, non-macOS shells', () => {
  expect(getSidebarSurfaceClassName('win32', false)).toBe('bg-[var(--lobster-sidebar-bg)]');
  expect(getSidebarSurfaceClassName('linux', false)).toBe(
    'bg-[var(--lobster-sidebar-bg)] border-r-[0.5px] border-border',
  );
  expect(getSidebarSurfaceClassName('linux', true)).toBe('bg-[var(--lobster-sidebar-bg)]');
});

test('macOS uses a transparent shell and moves the hairline to the centre column', () => {
  expect(getAppShellBackgroundClassName('darwin')).toBe('bg-transparent');
  expect(getAppShellBackgroundClassName('win32')).toBe('bg-[var(--lobster-sidebar-bg)]');
  expect(getSidebarSurfaceClassName('darwin', false)).toBe('lobster-macos-sidebar');
  expect(getAppMainSurfaceEdgeClassName('darwin')).toBe('lobster-macos-center-divider');
  expect(getAppMainSurfaceEdgeClassName('darwin', true)).toBe('');
  expect(getAppMainSurfaceClassName('darwin')).not.toContain('rounded');
});

test('macOS frame CSS keeps DSH vibrancy, fullscreen, and reduced-transparency rules', () => {
  const css = readFileSync(resolve(__dirname, 'css/macFrameSurface.css'), 'utf-8');
  expect(css).toContain('html[data-platform="darwin"] body,');
  expect(css).toContain('--lobster-sidebar-tint:');
  expect(css).toContain('var(--lobster-sidebar-wash-top)');
  expect(css).toContain('.lobster-macos-sidebar[data-window-fullscreen]');
  expect(css).toContain('@media (prefers-reduced-transparency: reduce)');
  expect(css).toContain('color-mix(in srgb, var(--lobster-sidebar-bg) 90%, transparent)');
});

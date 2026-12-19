/**
 * DSH-style frame surfaces.
 *
 * Windows: the title strip carries the sidebar fill across the window and the
 * white Q&A surface rounds its top-left corner beneath it.
 * macOS: the window is transparent behind native vibrancy, the sidebar paints
 * a tinted glass wash, and the divider moves to the centre column's left edge.
 * Linux/other: keep a hairline sidebar divider.
 */
export const getAppShellBackgroundClassName = (platform: string): string => (
  platform === 'darwin' ? 'bg-transparent' : 'bg-[var(--lobster-sidebar-bg)]'
);

export const getAppMainSurfaceEdgeClassName = (
  platform: string,
  isSidebarCollapsed = false,
): string => {
  if (platform === 'win32') return 'rounded-tl-[16px] [corner-shape:round]';
  if (platform === 'darwin' && !isSidebarCollapsed) return 'lobster-macos-center-divider';
  return '';
};

export const getAppMainSurfaceClassName = (
  platform: string,
  isSidebarCollapsed = false,
): string => (
  `relative h-full min-h-0 bg-background overflow-hidden ${getAppMainSurfaceEdgeClassName(platform, isSidebarCollapsed)}`.trim()
);

export const getSidebarSurfaceClassName = (
  platform: string,
  isCollapsed: boolean,
): string => {
  if (platform === 'darwin') return 'lobster-macos-sidebar';
  const divider = platform === 'win32' || isCollapsed ? '' : ' border-r-[0.5px] border-border';
  return `bg-[var(--lobster-sidebar-bg)]${divider}`;
};

export const WINDOWS_TITLE_BAR_SURFACE_CLASS_NAME = 'bg-[var(--lobster-sidebar-bg)]';
export const WINDOWS_TITLE_BAR_HEIGHT_CLASS_NAME = 'h-10';

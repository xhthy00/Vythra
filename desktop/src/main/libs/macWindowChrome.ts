import type { BrowserWindowConstructorOptions } from 'electron';

import { MAC_TRAFFIC_LIGHT_POSITION } from './mainWindowZoom';

/**
 * Native macOS window material used by DSH: a sidebar vibrancy view behind a
 * transparent renderer, with the inactive-window material staying active.
 */
export const getMacWindowChromeOptions = (): Pick<
  BrowserWindowConstructorOptions,
  | 'titleBarStyle'
  | 'trafficLightPosition'
  | 'vibrancy'
  | 'visualEffectState'
  | 'acceptFirstMouse'
> => ({
  titleBarStyle: 'hiddenInset',
  trafficLightPosition: MAC_TRAFFIC_LIGHT_POSITION,
  vibrancy: 'sidebar',
  visualEffectState: 'active',
  acceptFirstMouse: true,
});

/** Keep the Electron window clear on macOS so the vibrancy material can show through. */
export const getMainWindowBackgroundColor = (platform: NodeJS.Platform, dark: boolean): string => (
  platform === 'darwin' ? '#00000000' : dark ? '#0F1117' : '#FFFFFF'
);

import { expect, test } from 'vitest';

import { getMacWindowChromeOptions, getMainWindowBackgroundColor } from './macWindowChrome';

test('macOS window chrome matches DSH vibrancy and traffic-light configuration', () => {
  expect(getMacWindowChromeOptions()).toEqual({
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 18 },
    vibrancy: 'sidebar',
    visualEffectState: 'active',
    acceptFirstMouse: true,
  });
});

test('only macOS uses a transparent window background', () => {
  expect(getMainWindowBackgroundColor('darwin', false)).toBe('#00000000');
  expect(getMainWindowBackgroundColor('darwin', true)).toBe('#00000000');
  expect(getMainWindowBackgroundColor('win32', false)).toBe('#FFFFFF');
  expect(getMainWindowBackgroundColor('win32', true)).toBe('#0F1117');
  expect(getMainWindowBackgroundColor('linux', false)).toBe('#FFFFFF');
});

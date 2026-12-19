import type { RefObject } from 'react';
import { useLayoutEffect } from 'react';

import { OngoingLoaderClock } from './ongoingLoaderClock';

/**
 * Keep one ongoing loader's CSS animations aligned for the lifetime of its root.
 * @param root - ref to the ongoing loader element; attached before layout effects run.
 */
export function useOngoingLoaderClock(root: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const element = root.current;
    if (element === null) return;
    const clock = new OngoingLoaderClock(element);
    clock.start();
    return () => {
      clock.stop();
    };
  }, [root]);
}

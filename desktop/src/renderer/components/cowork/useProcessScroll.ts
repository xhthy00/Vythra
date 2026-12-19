/** Capped process-group scrolling and edge fades over the shared follow controller. */
import {
  type DOMAttributes, type KeyboardEvent, type RefObject,
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';

import { scrollMetrics, useScrollFollow } from './useScrollFollow';

interface ScrollEdges {
  readonly canScrollUp: boolean;
  readonly canScrollDown: boolean;
}

const AT_REST: ScrollEdges = { canScrollUp: false, canScrollDown: false };
const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']);
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/**
 * Observe one group's body without coupling its follow intent to the outer
 * transcript. Wheel, touchstart, pointerdown, and scroll keys interrupt native
 * follow animation; subsequent position sampling decides whether to follow
 * the bottom as the group grows.
 */
export function useProcessScroll(
  bodyRef: RefObject<HTMLDivElement | null>,
  contentRef: RefObject<HTMLDivElement | null>,
  open: boolean,
  grouped: boolean,
): {
    edges: ScrollEdges;
    events: Pick<DOMAttributes<HTMLDivElement>, 'onScroll' | 'onWheel' | 'onTouchStart' | 'onPointerDown' | 'onKeyDown'>;
    initialize: (position: 'top' | 'bottom') => void;
  } {
  const follow = useScrollFollow(false, 1);
  const initialPosition = useRef<'top' | 'bottom' | null>(null);
  const [edges, setEdges] = useState<ScrollEdges>(AT_REST);
  const initialize = useCallback((position: 'top' | 'bottom') => {
    initialPosition.current = position;
  }, []);
  const sync = useCallback((cause: 'resize' | 'scroll' | 'scrollend') => {
    const body = bodyRef.current;
    let next = AT_REST;
    if (body !== null && body.closest('[hidden], [data-group-expanded-mode]') === null) {
      let metrics = scrollMetrics(body);
      const initial = cause === 'resize' ? initialPosition.current : null;
      if (initial !== null) {
        metrics = follow.jump(body, metrics, initial === 'bottom' ? metrics.floor : 0);
        if (initial === 'top') follow.setFollowing(false);
        initialPosition.current = null;
      } else {
        const wasAnimating = follow.animating;
        if (cause === 'scrollend') follow.settle(metrics);
        else follow.sample(metrics);
        if (follow.active && (cause === 'resize' || (cause === 'scrollend' && wasAnimating))) {
          metrics = follow.toBottom(body, metrics, 'smooth');
        }
      }
      next = { canScrollUp: metrics.top > 1, canScrollDown: metrics.top < metrics.floor - 1 };
    } else follow.reset();
    setEdges((previous) => previous.canScrollUp === next.canScrollUp && previous.canScrollDown === next.canScrollDown
      ? previous : next);
  }, [bodyRef, follow]);
  const interrupt = useCallback(() => {
    const body = bodyRef.current;
    if (body !== null && follow.animating) follow.interrupt(body, scrollMetrics(body));
  }, [bodyRef, follow]);
  const events = useMemo(() => ({
    onScroll: () => { sync('scroll'); },
    onWheel: interrupt,
    onTouchStart: interrupt,
    onPointerDown: interrupt,
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (!event.defaultPrevented && SCROLL_KEYS.has(event.key)) interrupt();
    },
  }), [interrupt, sync]);

  useIsomorphicLayoutEffect(() => {
    interrupt();
    follow.reset();
    if (!grouped || !open) initialPosition.current = null;
  }, [follow, grouped, interrupt, open]);
  useIsomorphicLayoutEffect(() => {
    const body = bodyRef.current;
    if (body === null || !open || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => { sync('resize'); });
    const onScrollEnd = (event: Event): void => { if (event.target === body) sync('scrollend'); };
    body.addEventListener('scrollend', onScrollEnd);
    observer.observe(body);
    if (contentRef.current !== null) observer.observe(contentRef.current);
    return () => {
      observer.disconnect();
      body.removeEventListener('scrollend', onScrollEnd);
    };
  }, [bodyRef, contentRef, follow, open, sync]);
  return { edges, events, initialize };
}

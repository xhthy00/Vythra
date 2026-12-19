import './hoverMarquee.css';

import type { HTMLAttributes, PointerEvent, RefObject } from 'react';
import { forwardRef, useCallback, useEffect, useMemo, useRef } from 'react';

// Tiny overflow is not a readable clipped tail; animating it reads as jitter.
const MIN_REVEAL_PX = 8;
// Slow enough to follow the title while it passes.
const PX_PER_MS = 0.03;

export interface HoverMarquee {
  onPointerEnter: (event: PointerEvent) => void;
  onPointerLeave: () => void;
}

interface HoverMarqueeOptions {
  /** Keep travelling while a row-owned overlay, such as its menu, is open. */
  hold?: boolean;
}

function travel(text: HTMLElement): void {
  if (text.dataset.marquee !== undefined) return;
  const range = text.scrollWidth - text.clientWidth;
  if (range <= MIN_REVEAL_PX) return;
  text.style.setProperty('--lobster-marquee-range', `${range}px`);
  text.style.setProperty('--lobster-marquee-duration', `${Math.round(range / PX_PER_MS)}ms`);
  text.dataset.marquee = '';
}

function rest(text: HTMLElement): void {
  delete text.dataset.marquee;
  text.style.removeProperty('--lobster-marquee-range');
  text.style.removeProperty('--lobster-marquee-duration');
}

/**
 * Hover marquee for a single-line title: while the pointer is on its row, the
 * title travels to its far edge, then rests there. Touch input and text that
 * fits are left alone, and leaving returns the title to its starting ellipsis.
 */
export function useHoverMarquee(
  text: RefObject<HTMLElement | null>,
  { hold = false }: HoverMarqueeOptions = {},
): HoverMarquee {
  const hovered = useRef(false);
  const held = useRef(hold);
  const sync = useCallback(() => {
    const element = text.current;
    if (element === null) return;
    if (hovered.current || held.current) travel(element);
    else rest(element);
  }, [text]);

  useEffect(() => {
    held.current = hold;
    sync();
  }, [hold, sync]);

  return useMemo(() => ({
    onPointerEnter: (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      hovered.current = true;
      sync();
    },
    onPointerLeave: () => {
      hovered.current = false;
      sync();
    },
  }), [sync]);
}

export type HoverMarqueeTextProps = HTMLAttributes<HTMLSpanElement>;

/**
 * A single-line clip with an ellipsis at rest. When {@link useHoverMarquee}
 * marks it as travelling, the inner span moves across the measured overflow
 * and the clipping edges fade instead of cutting through a glyph.
 */
export const HoverMarqueeText = forwardRef<HTMLSpanElement, HoverMarqueeTextProps>(
  function HoverMarqueeText({ className, children, ...attributes }, ref) {
    return (
      <span
        {...attributes}
        ref={ref}
        className={`lobster-hover-marquee${className ? ` ${className}` : ''}`}
      >
        <span className="lobster-hover-marquee__travel">{children}</span>
      </span>
    );
  },
);

export default HoverMarqueeText;

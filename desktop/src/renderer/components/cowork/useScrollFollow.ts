/** Independent bottom-follow intent and native scrolling for one capped process group. */
import { useState } from 'react';

export interface ViewportMetrics {
  readonly top: number;
  readonly floor: number;
  readonly height: number;
}

/** Read one scrollport without measuring its children. */
export function scrollMetrics(element: HTMLElement): ViewportMetrics {
  const height = element.clientHeight;
  return { top: element.scrollTop, height, floor: Math.max(0, element.scrollHeight - height) };
}

/** One scrollport's follow intent; native animation progress does not count as reader movement. */
export class ScrollFollow {
  private target: number | null = null;
  private sampledTop: number | undefined;

  constructor(private following: boolean, private readonly threshold: number) {}

  /** Expose follow intent independently of the current offset. */
  get active(): boolean { return this.following; }

  /** Expose outstanding native motion before accepting reader input. */
  get animating(): boolean { return this.target !== null; }

  nearBottom(metrics: ViewportMetrics): boolean { return Math.abs(metrics.floor - metrics.top) <= this.threshold; }

  setFollowing(active: boolean): void {
    this.following = active;
    if (!active) this.target = null;
  }

  /** Adopt the next visible layout as a fresh reader position. */
  reset(): void {
    this.setFollowing(false);
    this.sampledTop = undefined;
  }

  /**
   * Adopt delivered scrolling while retaining intent during native animation.
   * Omitted `movedByReader` compares against the last sampled position.
   */
  sample(metrics: ViewportMetrics, movedByReader = this.sampledTop === undefined
    || Math.abs(metrics.top - this.sampledTop) > 0.5): boolean {
    this.sampledTop = metrics.top;
    if (!this.animating && movedByReader) this.following = this.nearBottom(metrics);
    return this.active;
  }

  /** Settle native scrolling; an off-target stop releases follow intent. */
  settle(metrics: ViewportMetrics): boolean {
    const target = this.target;
    this.target = null;
    return this.sample(metrics, target === null ? undefined
      : Math.abs(metrics.top - Math.min(target, metrics.floor)) > this.threshold);
  }

  /** Position immediately and adopt the resulting follow intent. */
  jump(element: HTMLElement, metrics: ViewportMetrics, top: number): ViewportMetrics {
    const animated = this.animating;
    this.target = null;
    const target = Math.max(0, Math.min(metrics.floor, top));
    if (animated) element.scrollTo({ top: target, behavior: 'instant' });
    else if (target !== metrics.top) element.scrollTop = target;
    const landed = { ...metrics, top: element.scrollTop };
    this.sampledTop = landed.top;
    this.following = this.nearBottom(landed);
    return landed;
  }

  /** Follow the measured floor, respecting reduced motion for smooth requests. */
  toBottom(element: HTMLElement, metrics: ViewportMetrics, behavior: 'instant' | 'smooth'): ViewportMetrics {
    this.following = true;
    if (metrics.top === metrics.floor) return this.jump(element, metrics, metrics.floor);
    if (behavior === 'instant' && this.animating) {
      if (this.target !== metrics.floor) {
        this.target = metrics.floor;
        element.scrollTo({ top: metrics.floor, behavior: 'smooth' });
      }
      return metrics;
    }
    if (behavior === 'instant' || (!this.animating && this.nearBottom(metrics))) {
      return this.jump(element, metrics, metrics.floor);
    }
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return this.jump(element, metrics, metrics.floor);
    }
    if (this.target === null) {
      this.target = metrics.floor;
      element.scrollTo({ top: metrics.floor, behavior: 'smooth' });
    }
    return metrics;
  }

  /** Cancel native motion before a reader gesture. */
  interrupt(element: HTMLElement, metrics: ViewportMetrics): void {
    if (!this.animating) return;
    this.target = null;
    this.sampledTop = metrics.top;
    element.scrollTo({ top: metrics.top, behavior: 'instant' });
  }
}

export function useScrollFollow(initial: boolean, threshold: number): ScrollFollow {
  const [follow] = useState(() => new ScrollFollow(initial, threshold));
  return follow;
}

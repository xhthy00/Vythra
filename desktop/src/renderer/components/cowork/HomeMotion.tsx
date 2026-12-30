import { useEffect, useRef } from 'react';

import atlasUrl from '../../assets/vythra-home-motion.png';
import { createHomeMotionRenderer, type HomeMotionFill } from './homeMotionRenderer';

const DURATION = 5700;
const INTERVAL = 1000 / 24;
const CONTROLS = [
  'button',
  'a',
  'input',
  'textarea',
  'select',
  'label',
  '[contenteditable]',
  '[role="button"]',
  '[role="dialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[data-composer-card]',
].join(',');

function attach(canvas: HTMLCanvasElement, home: HTMLElement) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let renderer: ReturnType<typeof createHomeMotionRenderer> = null;
  let image: HTMLImageElement | undefined;
  let visible = true;
  let frame = 0;
  let start: number | null = null;
  let last = -Infinity;
  let fill: HomeMotionFill = 'code';

  function stop() {
    cancelAnimationFrame(frame);
    start = null;
    renderer?.clear();
  }

  function tick(now: number) {
    if (start === null || !renderer || !visible || document.hidden) return;
    const elapsed = now - start;
    if (elapsed >= DURATION || reduced.matches) {
      stop();
      return;
    }
    if (now - last + 0.5 >= INTERVAL) {
      renderer.paint(elapsed / DURATION, fill);
      last = now;
    }
    frame = requestAnimationFrame(tick);
  }

  function resume() {
    cancelAnimationFrame(frame);
    last = -Infinity;
    tick(performance.now());
  }

  function ready() {
    return (
      visible &&
      !document.hidden &&
      !reduced.matches &&
      canvas.clientWidth > 0 &&
      canvas.clientHeight > 0
    );
  }

  function begin() {
    if (!renderer || !ready()) return;
    fill = fill === 'dots' ? 'code' : 'dots';
    start = performance.now();
    resume();
  }

  // A DOM listener scoped to the home column also excludes portaled menus
  // and dialogs. Never consume the event or change the current input focus.
  function click(event: MouseEvent) {
    if (event.button !== 0 || start !== null || !ready()) return;
    if (!(event.target instanceof Element) || event.target.closest(CONTROLS)) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && home.contains(selection.anchorNode)) return;
    if (renderer) {
      begin();
    } else if (!image) {
      // Only decode on demand. Ignore repeat clicks while loading or after failure.
      const atlas = new Image();
      image = atlas;
      atlas.onload = () => {
        renderer = createHomeMotionRenderer(canvas, atlas);
        begin();
      };
      atlas.src = atlasUrl;
    }
  }

  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    resume();
  });
  observer.observe(canvas);
  home.addEventListener('click', click);
  document.addEventListener('visibilitychange', resume);
  reduced.addEventListener('change', stop);
  return () => {
    stop();
    observer.disconnect();
    home.removeEventListener('click', click);
    document.removeEventListener('visibilitychange', resume);
    reduced.removeEventListener('change', stop);
    if (image) image.onload = null;
  };
}

export default function HomeMotion() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (canvas?.parentElement) return attach(canvas, canvas.parentElement);
  }, []);
  return (
    <canvas
      ref={ref}
      data-home-motion=""
      aria-hidden="true"
      width={0}
      height={0}
      className="pointer-events-none absolute inset-0 -z-10 h-full w-full text-secondary opacity-[0.18] grayscale"
    />
  );
}

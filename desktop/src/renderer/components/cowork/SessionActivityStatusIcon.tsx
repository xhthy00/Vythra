import './sessionActivityStatusIcon.css';

import { type CSSProperties, type ReactNode, useRef } from 'react';

import { useOngoingLoaderClock } from './useOngoingLoaderClock';

/**
 * Ported from DSH's StateDot `ongoing` loader. A quiet full track sits behind a
 * rotating arc whose two clipped halves breathe in opposite directions. All
 * three animations use transforms only and share the document-timeline phase
 * written by OngoingLoaderClock.
 */
export function OngoingLoader({ edge = 14 }: { edge?: number }) {
  const root = useRef<HTMLSpanElement>(null);
  useOngoingLoaderClock(root);
  const spinnerStyle = {
    width: edge,
    height: edge,
    '--dsh-state-dot-stroke': `${edge / 12}px`,
    '--dsh-state-dot-inset': `${edge / 16}px`,
  } as CSSProperties;
  return (
    <span
      ref={root}
      className="dsh-state-dot-spinner"
      data-state="ongoing"
      style={spinnerStyle}
      aria-hidden="true"
    >
      <span className="dsh-state-dot-spinner-track" />
      <span className="dsh-state-dot-spinner-rotor">
        <span className="dsh-state-dot-spinner-clip" data-side="left">
          <span className="dsh-state-dot-spinner-arc" />
        </span>
        <span className="dsh-state-dot-spinner-clip" data-side="right">
          <span className="dsh-state-dot-spinner-arc" />
        </span>
      </span>
    </span>
  );
}

export type ActivityStatus =
  | 'running'
  | 'attention'
  | 'waiting'
  | 'done'
  | 'failed'
  | 'canceled'
  | 'inactive';

export interface ActivityStatusIconProps {
  readonly status: ActivityStatus;
  readonly size?: number;
}

/** Ring radius and stroke in a 16x16 viewBox matching the ongoing loader's diameter and weight. */
const RING_RADIUS = 6.333;
const STROKE_WIDTH = 1.333;

/** Even-odd path for the solid `attention` badge with the exclamation mark knocked out. */
const ATTENTION_PATH = [
  'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Z',
  'M8 4.05a.75.75 0 0 1 .75.75v3.6a.75.75 0 0 1-1.5 0V4.8a.75.75 0 0 1 .75-.75Z',
  'M8 10.32a.88.88 0 1 1 0 1.76.88.88 0 0 1 0-1.76Z',
].join('');

/**
 * Ported from DSH's ActivityStatusIcon. `running` uses the ongoing loader;
 * every settled state shares the same 14px ring and stroke weight.
 */
export function ActivityStatusIcon({ status, size = 14 }: ActivityStatusIconProps): ReactNode {
  if (status === 'running') return <OngoingLoader edge={size} />;
  if (status === 'attention') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 16 16"
        fill="none"
        className="dsh-activity-status-icon"
        data-activity-icon="attention"
        aria-hidden="true"
      >
        <path fillRule="evenodd" clipRule="evenodd" fill="currentColor" d={ATTENTION_PATH} />
      </svg>
    );
  }

  let inner: ReactNode;
  switch (status) {
    case 'waiting':
      inner = (
        <path d="M8 4.75V8.15L10.35 9.55" stroke="currentColor" strokeWidth={STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" />
      );
      break;
    case 'done':
      inner = (
        <path d="M5.25 8.15L7.1 10L10.95 6.15" stroke="currentColor" strokeWidth={STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" />
      );
      break;
    case 'failed':
      inner = (
        <path d="M5.75 5.75L10.25 10.25M10.25 5.75L5.75 10.25" stroke="currentColor" strokeWidth={STROKE_WIDTH} strokeLinecap="round" />
      );
      break;
    case 'canceled':
      inner = (
        <path d="M5.4 5.4L10.6 10.6" stroke="currentColor" strokeWidth={STROKE_WIDTH} strokeLinecap="round" />
      );
      break;
    case 'inactive':
      inner = (
        <path d="M5.35 8H10.65" stroke="currentColor" strokeWidth={STROKE_WIDTH} strokeLinecap="round" />
      );
      break;
    default:
      return null;
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      className="dsh-activity-status-icon"
      data-activity-icon={status}
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r={RING_RADIUS} stroke="currentColor" strokeWidth={STROKE_WIDTH} />
      {inner}
    </svg>
  );
}

interface IconProps {
  size?: number;
  className?: string;
}

/** DSH's flat-list-outline regular icon, used by the session panel toggle. */
export function FlatListIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeWidth={1}
      className={className}
      aria-hidden="true"
    >
      <path d="M6 3.5h7.5M6 8h7.5M6 12.5h7.5" />
      <path d="M2.6 3.5h.01M2.6 8h.01M2.6 12.5h.01" />
    </svg>
  );
}

/** DSH's agents-outline regular icon for the subagent activity source. */
export function AgentsActivityIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      strokeWidth={1}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect vectorEffect="non-scaling-stroke" x="2.6" y="3.35" width="7.6" height="5.4" rx="1.8" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M6.4 3.35V1.85" stroke="currentColor" />
      <circle cx="5.05" cy="6.05" r="0.65" fill="currentColor" />
      <circle cx="7.75" cy="6.05" r="0.65" fill="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M2.15 13.85C2.15 11.45 4 10.45 6.4 10.45C8.8 10.45 10.65 11.45 10.65 13.85" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M11.95 4.45H12.15C12.9 4.45 13.4 4.95 13.4 5.7V7.5C13.4 8.25 12.9 8.75 12.15 8.75H11.95" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M11.9 10.95C13.05 11.3 13.8 12.2 13.85 13.85" stroke="currentColor" />
    </svg>
  );
}

/** DSH's terminal-outline regular icon for the background-jobs activity source. */
export function TerminalActivityIcon({ size = 16, className }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      strokeWidth={1}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect vectorEffect="non-scaling-stroke" x="1.5" y="2.5" width="13" height="11" rx="2" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M4.5 6L6.75 8L4.5 10" stroke="currentColor" />
      <path vectorEffect="non-scaling-stroke" d="M8 10H11.25" stroke="currentColor" />
    </svg>
  );
}

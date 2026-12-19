import React from 'react';

/** DSH `checklist-outline` regular icon: 14px artwork with a 1px stroke. */
const ChecklistIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    aria-hidden="true"
  >
    <path vectorEffect="non-scaling-stroke" d="M3.75 6.25C4.7165 6.25 5.5 5.4665 5.5 4.5C5.5 3.5335 4.7165 2.75 3.75 2.75C2.7835 2.75 2 3.5335 2 4.5C2 5.4665 2.7835 6.25 3.75 6.25Z" />
    <path vectorEffect="non-scaling-stroke" d="M7.5 4.5H13.5" />
    <path vectorEffect="non-scaling-stroke" d="M3.75 13.25C4.7165 13.25 5.5 12.4665 5.5 11.5C5.5 10.5335 4.7165 9.75 3.75 9.75C2.7835 9.75 2 10.5335 2 11.5C2 12.4665 2.7835 13.25 3.75 13.25Z" />
    <path vectorEffect="non-scaling-stroke" d="M7.5 11.5H13.5" />
  </svg>
);

export default ChecklistIcon;

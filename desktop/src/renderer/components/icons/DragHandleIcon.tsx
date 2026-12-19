import React from 'react';

/** DSH `drag-handle-outline` regular icon: 14px artwork with a 1px stroke. */
const DragHandleIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    className={className}
    width="14"
    height="14"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    aria-hidden="true"
  >
    <path d="M4 5h8M4 8h8M4 11h8" />
  </svg>
);

export default DragHandleIcon;

import React from 'react';

interface DshChevronDownIconProps {
  className?: string;
}

/** DSH's composer-chip chevron, copied from `IconChevronDownOutlineRegular`. */
const DshChevronDownIcon: React.FC<DshChevronDownIconProps> = ({ className }) => (
  <svg
    className={className}
    viewBox="1 1 14 14"
    fill="none"
    strokeWidth={1}
    aria-hidden="true"
  >
    <path
      vectorEffect="non-scaling-stroke"
      d="M4 6L7.29289 9.29289C7.68342 9.68342 8.31658 9.68342 8.70711 9.29289L12 6"
      stroke="currentColor"
    />
  </svg>
);

export default DshChevronDownIcon;

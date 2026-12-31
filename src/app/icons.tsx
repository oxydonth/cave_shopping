import type { ReactNode } from 'react';

const icon = (path: string): ReactNode => (
  <svg
    viewBox="0 0 24 24"
    width="24"
    height="24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
);

export const weekIcon = icon('M4 6h16v14H4zM4 10h16M8 3v5M16 3v5');
export const listIcon = icon('M9 7h11M9 12h11M9 17h11M4 7h1M4 12h1M4 17h1');
export const stockIcon = icon('M5 4h14v16H5zM5 10h14M9 7h2M9 14h2');
export const offersIcon = icon('M4 4h8l8 8-8 8-8-8zM8 8h1');
export const moreIcon = icon('M5 12h1M12 12h1M19 12h1');
export const statusIcon = icon('M4 12h4l2-6 4 12 2-6h4');
export const settingsIcon = icon('M4 7h16M4 17h16M9 4v6M15 14v6');

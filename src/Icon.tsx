import type { ReactNode } from 'react';

type IconName =
  | 'arrow'
  | 'mic'
  | 'muted'
  | 'close'
  | 'share'
  | 'plus'
  | 'info'
  | 'check'
  | 'lock'
  | 'end'
  | 'history'
  | 'deal'
  | 'play'
  | 'pause'
  | 'replay'
  | 'compass';

const paths: Record<IconName, ReactNode> = {
  arrow: (
    <>
      <path d="M5 12h14M13 6l6 6-6 6" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="12" rx="3" />
      <path d="M5 10v2a7 7 0 0014 0v-2M12 19v3M9 22h6" />
    </>
  ),
  muted: (
    <>
      <path d="M9 9v3a3 3 0 005 2M9 5a3 3 0 016 1v4M5 10v2a7 7 0 0012 5M19 10v2M12 19v3M9 22h6M3 3l18 18" />
    </>
  ),
  close: <path d="M6 6l12 12M6 18L18 6" />,
  share: (
    <>
      <path d="M12 15V2M7 7l5-5 5 5M7 11H4v11h16V11h-3" />
    </>
  ),
  plus: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="M7 12h10M12 7v10" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 10v6M12 7v.2" />
    </>
  ),
  check: <path d="M5 12l4 4L19 6" />,
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="3" />
      <path d="M8 10V7a4 4 0 018 0v3M12 14v3" />
    </>
  ),
  history: (
    <>
      <path d="M4 5h16v14H4zM8 9h8M8 13h6" />
    </>
  ),
  end: (
    <>
      <path d="M4 15c4-5 12-5 16 0l-2 4-4-2v-3h-4v3l-4 2z" />
    </>
  ),
  deal: (
    <>
      <rect x="3" y="7" width="12" height="14" rx="2" />
      <path d="M9 7V5a2 2 0 012-2h8a2 2 0 012 2v12a2 2 0 01-2 2h-4" />
    </>
  ),
  play: <path d="M8 5l11 7-11 7z" />,
  pause: <path d="M9 5v14M15 5v14" />,
  replay: (
    <>
      <path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5" />
      <path d="M4 4v4.5h4.5" />
    </>
  ),
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M15.5 8.5l-2 5-5 2 2-5z" />
    </>
  ),
};

/** A line icon on a 24-unit grid, drawn in the current text colour. */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

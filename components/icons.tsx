import type { ReactNode } from "react";

// One hand (24 grid, 1.75 stroke, round ends): the same icon set Send Blast and the EKON Dashboard use.
const draw = (size: number, body: ReactNode) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{body}</svg>
);

export const Icon = {
  tick: (s = 16) => draw(s, <path d="m5 12 5 5 9-10" />),
  done: (s = 16) => draw(s, <><circle cx="12" cy="12" r="9" /><path d="m8 12 3 3 5-6" /></>),
  lock: (s = 16) => draw(s, <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>),
  play: (s = 16) => draw(s, <path d="M8 5.5v13a.5.5 0 0 0 .77.42l10.2-6.5a.5.5 0 0 0 0-.84L8.77 5.08A.5.5 0 0 0 8 5.5Z" />),
  open: (s = 16) => draw(s, <><path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></>),
  key: (s = 16) => draw(s, <><circle cx="8" cy="15" r="4" /><path d="m11 12 9-9M17 6l3 3M14 9l2 2" /></>),
  clock: (s = 16) => draw(s, <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  rocket: (s = 16) => draw(s, <><path d="M12 15c4-3 7-7 7-12-5 0-9 3-12 7l5 5Z" /><path d="M7 10H4l2-3h4M14 17v3l3-2v-4" /><path d="M7 17c-1.5.5-2.5 2-3 4 2-.5 3.5-1.5 4-3" /></>),
  book: (s = 16) => draw(s, <><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5Z" /><path d="M4 19a2 2 0 0 1 2-2h13" /></>),
  check: (s = 16) => draw(s, <><rect x="3" y="3" width="18" height="18" rx="4" /><path d="m8 12 3 3 5-6" /></>),
  people: (s = 16) => draw(s, <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" /><path d="M18 14.5a6.5 6.5 0 0 1 3.5 5.5" /></>),
  alert: (s = 16) => draw(s, <><path d="M12 3 2 20h20L12 3Z" /><path d="M12 10v4M12 17h.01" /></>),
  shield: (s = 16) => draw(s, <><path d="M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6l-8-3Z" /><path d="m9 12 2 2 4-4" /></>),
  go: (s = 16) => draw(s, <path d="m9 6 6 6-6 6" />),
  chev: (s = 14) => draw(s, <path d="m6 9 6 6 6-6" />),
  undo: (s = 14) => draw(s, <><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></>),
  upload: (s = 16) => draw(s, <><path d="M12 15V4M7 9l5-5 5 5" /><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4" /></>),
  file: (s = 16) => draw(s, <><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5" /></>),
  copy: (s = 16) => draw(s, <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a1 1 0 0 1 1-1h10" /></>),
  hand: (s = 16) => draw(s, <><path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11.5v-7a1.5 1.5 0 0 1 3 0V12M14 11.5V6.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L3.3 15a1.5 1.5 0 0 1 2.4-1.8L8 15.5" /></>),
};

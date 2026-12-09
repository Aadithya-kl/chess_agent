/** A few line icons (24×24, stroke), drawn here so the app needs no icon library. */
const PATHS: Record<string, string> = {
  chart: 'M4 19V5M4 19h16M8 15l4-4 3 3 5-6',
  'chevron-left': 'M15 6l-6 6 6 6',
  'chevron-right': 'M9 6l6 6-6 6',
  'skip-start': 'M7 6v12M17 6l-7 6 7 6',
  'skip-end': 'M17 6v12M7 6l7 6-7 6',
  play: 'M8 5l11 7-11 7z',
  pause: 'M8 5v14M16 5v14',
  upload: 'M12 16V4M7 9l5-5 5 5M4 16v4h16v-4',
  paste: 'M9 4h6v3H9zM8 5H5v16h14V5h-3',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  shrink: 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5',
  chat: 'M4 5h16v11H9l-5 4z',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z',
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5',
  send: 'M4 12l16-8-6 16-3-7z',
  speaker: 'M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  'speaker-off': 'M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6',
}

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name] ?? ''} /></svg>
}

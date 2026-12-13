const paths = {
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
  folder: 'M3 6a2 2 0 0 1 2-2h5l2.5 3H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0zm-2 5 6 6',
  move: 'M13 19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h5l2.5 3H19a2 2 0 0 1 2 2v1M11 15h10m-4-4 4 4-4 4',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  phone: 'M6.7 3H4.4a1.5 1.5 0 0 0-1.5 1.7A18.5 18.5 0 0 0 19.3 21a1.5 1.5 0 0 0 1.7-1.5v-2.3a1.5 1.5 0 0 0-1.2-1.5l-3.6-.9a1.5 1.5 0 0 0-1.4.5L13.3 17a16 16 0 0 1-6.2-6.2l1.7-1.5a1.5 1.5 0 0 0 .5-1.4l-1-3.7A1.5 1.5 0 0 0 6.7 3Z',
  muted: 'M3 3l18 18M9 9v3a3 3 0 0 0 5 2M9.6 4.2A3 3 0 0 1 15 6v4M5 11v1a7 7 0 0 0 12 5m2-5v-1m-7 8v3m-4 0h8',
  microphone: 'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1m-7 8v3m-4 0h8',
  keyboard: 'M2 6h20v12H2zM5 10h1m3 0h1m3 0h1m3 0h1M7 14h10',
  fork: 'M7 4v15m0-6c6 0 10-3 10-8M5 20h4M14 6l3-3 3 3',
  cat: 'M3.5 12.5 4.5 4l5.1 3.2a13 13 0 0 1 4.8 0L19.5 4l1 8.5c.5 4.3-3 7.5-8.5 7.5s-9-3.2-8.5-7.5ZM8.2 12.6h.2m7.2 0h.2m-5.2 2.3 1.4 1 1.4-1',
  new: 'M12 5v14M5 12h14',
  panel: 'M4 4.5h16v15H4zM9 4.5v15',
  close: 'm6 6 12 12M18 6 6 18',
  chat: 'M20 13.7a2.3 2.3 0 0 1-2.3 2.3h-7.2L5 20v-4.5a2.3 2.3 0 0 1-2-2.3V6.5A2.5 2.5 0 0 1 5.5 4h12A2.5 2.5 0 0 1 20 6.5z',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2',
  trash: 'M4 7h16m-13 0 1 13h8l1-13M9 7V4h6v3',
  settings: 'm9 3-.6 2.3-2 .9-2.1-.7-2 3.4 1.7 1.7v2.8l-1.7 1.7 2 3.4 2.2-.7 2 .9L9 21h5l.6-2.3 2-.9 2.1.7 2-3.4-1.7-1.7v-2.8l1.7-1.7-2-3.4-2.2.7-2-.9L14 3zM15 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z',
  moon: 'M20 14A8 8 0 0 1 10 4a8.6 8.6 0 1 0 10 10Z',
  sun: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5m-2 7a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z',
  pen: 'm14.5 5.5 4 4M4 20l4.7-1 12-12-3.7-3.7-12 12z',
  idea: 'M9 17c-.2-1.5-1-2.3-2.1-3.5a6.5 6.5 0 1 1 10.2 0C16 14.7 15.2 15.5 15 17zm1 4h4',
  code: 'm7.5 7-5 5 5 5m9-10 5 5-5 5M14 4l-4 16',
  attach: 'm8 14 7-7a2.4 2.4 0 0 1 3.4 3.4l-8 8a4.2 4.2 0 0 1-6-6l8-8',
  arrow: 'M12 19V5m-6 6 6-6 6 6',
  stop: 'M6 6h12v12H6z',
  chip: 'M6 6h12v12H6zM9 3v3m6-3v3M9 18v3m6-3v3M3 9h3m-3 6h3m12-6h3m-3 6h3',
  plug: 'm12 8 4 4m-7 3 6-6m-8 4 4 4m3-11 2-2m2 6 2-2m-9 9-3 3H4',
  right: 'm9 5 7 7-7 7',
} as const

export type IconName = keyof typeof paths
export default function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

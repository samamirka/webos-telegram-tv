const svg = (body: string, fill = 'none'): string =>
  `<svg viewBox="0 0 24 24" fill="${fill}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

const stroke = 'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';

export const icons = {
  plane: svg(
    '<path d="M21.2 4.3 2.9 11.2c-.9.3-.9 1.5 0 1.8l4.7 1.6 1.8 5.7c.2.8 1.2 1 1.8.4l2.6-2.5 4.9 3.6c.7.5 1.7.1 1.9-.7l3.1-15c.2-1-.7-1.9-1.5-1.8Z" fill="currentColor"/>',
  ),
  search: svg(`<circle cx="11" cy="11" r="7" ${stroke}/><path d="m20 20-3.2-3.2" ${stroke}/>`),
  chats: svg(
    `<path d="M4.5 5.5h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4.5 3v-3a2 2 0 0 1-1-1.8v-6.2a2 2 0 0 1 1-2Z" ${stroke}/><path d="M7.5 10.5h6M7.5 13.5h4" ${stroke}/>`,
  ),
  channel: svg(
    `<path d="M4 10v4a1 1 0 0 0 1 1h2l4.5 3.5V5.5L7 9H5a1 1 0 0 0-1 1Z" ${stroke}/><path d="M15 8.2a5 5 0 0 1 0 7.6M17.8 5.4a9 9 0 0 1 0 13.2" ${stroke}/>`,
  ),
  users: svg(
    `<circle cx="9" cy="8.5" r="3.2" ${stroke}/><path d="M3.5 19c.5-3.1 2.7-5 5.5-5s5 1.9 5.5 5" ${stroke}/><path d="M15.5 5.7a3.2 3.2 0 0 1 0 5.6M17 14.3c2 .6 3.2 2.3 3.5 4.7" ${stroke}/>`,
  ),
  star: svg(
    `<path d="m12 3.8 2.5 5.1 5.6.8-4.1 4 1 5.6-5-2.6-5 2.6 1-5.6-4.1-4 5.6-.8L12 3.8Z" ${stroke}/>`,
  ),
  keyboard: svg(
    `<rect x="2.5" y="6" width="19" height="12" rx="2.4" ${stroke}/><path d="M6 9.5h.01M9.5 9.5h.01M13 9.5h.01M16.5 9.5h.01M7 14.5h10" ${stroke}/>`,
  ),
  send: svg(
    `<path d="M4 11.5 20 5l-5.5 15-3.2-6.1L4 11.5Z" ${stroke}/><path d="m11.3 13.9 3.4-3.5" ${stroke}/>`,
  ),
  refresh: svg(
    `<path d="M20 11a8 8 0 1 0-2.3 6.4M20 5v6h-6" ${stroke}/>`,
  ),
  play: svg('<path d="M8 5.5v13l11-6.5-11-6.5Z" fill="currentColor"/>'),
  pause: svg('<rect x="7" y="5" width="3.6" height="14" rx="1" fill="currentColor"/><rect x="13.4" y="5" width="3.6" height="14" rx="1" fill="currentColor"/>'),
  rewind: svg(
    `<path d="M4 5v6h6" ${stroke}/><path d="M5.2 15a7.5 7.5 0 1 0 1.2-8.3L4 11" ${stroke}/>`,
  ),
  forward: svg(
    `<path d="M20 5v6h-6" ${stroke}/><path d="M18.8 15a7.5 7.5 0 1 1-1.2-8.3L20 11" ${stroke}/>`,
  ),
  volume: svg(
    `<path d="M4 10v4h3l4 3.5v-11L7 10H4Z" ${stroke}/><path d="M15 9a4 4 0 0 1 0 6M17.5 6.5a7.5 7.5 0 0 1 0 11" ${stroke}/>`,
  ),
  mute: svg(
    `<path d="M4 10v4h3l4 3.5v-11L7 10H4Z" ${stroke}/><path d="m15.5 9.5 4 5M19.5 9.5l-4 5" ${stroke}/>`,
  ),
  close: svg(`<path d="m6 6 12 12M18 6 6 18" ${stroke}/>`),
  check: svg(`<path d="m5 12.5 4.5 4.5L19 7" ${stroke}/>`),
  warning: svg(
    `<path d="M12 4 2.8 20h18.4L12 4Z" ${stroke}/><path d="M12 9v5M12 17.2h.01" ${stroke}/>`,
  ),
  logout: svg(
    `<path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8" ${stroke}/><path d="M17 8l4 4-4 4M9 12h11" ${stroke}/>`,
  ),
  qr: svg(
    `<rect x="3" y="3" width="7" height="7" rx="1" ${stroke}/><rect x="14" y="3" width="7" height="7" rx="1" ${stroke}/><rect x="3" y="14" width="7" height="7" rx="1" ${stroke}/><path d="M14 14h3v3h-3zM18 18h3v3h-3z" ${stroke}/>`,
  ),
  photo: svg(
    `<rect x="3" y="4.5" width="18" height="15" rx="2" ${stroke}/><circle cx="8.5" cy="9.5" r="1.6" ${stroke}/><path d="m4 17 5-5 4 4 3-3 4 4" ${stroke}/>`,
  ),
  video: svg(
    `<rect x="3" y="5.5" width="13" height="13" rx="2.4" ${stroke}/><path d="m16 10 5-3v10l-5-3" ${stroke}/>`,
  ),
  file: svg(
    `<path d="M6 3.5h7l5 5v12H6v-17Z" ${stroke}/><path d="M13 3.5v5h5M9 13h6M9 16.5h4" ${stroke}/>`,
  ),
  chevronRight: svg(`<path d="m9 5 7 7-7 7" ${stroke}/>`),
  dots: svg(
    `<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>`,
  ),
  back: svg(`<path d="M19 12H5M11 6l-6 6 6 6" ${stroke}/>`),
  download: svg(
    `<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M4.5 19.5h15" ${stroke}/>`,
  ),
  info: svg(
    `<circle cx="12" cy="12" r="8.5" ${stroke}/><path d="M12 11v5M12 8h.01" ${stroke}/>`,
  ),
  user: svg(
    `<circle cx="12" cy="8" r="3.6" ${stroke}/><path d="M4.8 20c.7-3.9 3.5-6 7.2-6s6.5 2.1 7.2 6" ${stroke}/>`,
  ),
} as const;

export type IconName = keyof typeof icons;

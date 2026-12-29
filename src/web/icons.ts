const paths = {
  swap: '<path d="M3 8h17l-4-4M21 16H4l4 4"/>',
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  back: '<path d="M20 12H4m6-6-6 6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="M12 16V3m-5 5 5-5 5 5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  demo: '<path d="m7 4 12 8-12 8z" fill="currentColor"/>',
  file: '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10zm0 0v7h7M8 14h8m-8 3h5"/>',
  github: '<path fill="currentColor" stroke="none" d="M12 1.4a10.8 10.8 0 0 0-3.42 21.05c.54.1.74-.24.74-.52v-2.1c-3.02.65-3.65-1.28-3.65-1.28-.49-1.27-1.21-1.61-1.21-1.61-.99-.68.08-.66.08-.66 1.09.08 1.66 1.13 1.66 1.13.97 1.65 2.54 1.18 3.16.9.1-.7.38-1.18.69-1.45-2.41-.27-4.95-1.2-4.95-5.34 0-1.19.42-2.16 1.12-2.92-.11-.27-.49-1.38.11-2.88 0 0 .91-.29 2.98 1.11a10.35 10.35 0 0 1 5.42 0c2.07-1.4 2.98-1.11 2.98-1.11.6 1.5.22 2.61.11 2.88.7.76 1.12 1.73 1.12 2.92 0 4.15-2.54 5.06-4.96 5.34.39.34.74 1 .74 2.01v3.06c0 .28.2.62.75.52A10.8 10.8 0 0 0 12 1.4Z"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-3v-.1"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  alert: '<path d="M10.3 4a2 2 0 0 1 3.4 0l8.2 14a2 2 0 0 1-1.7 3H3.8a2 2 0 0 1-1.7-3zM12 9v5m0 3v.1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h3m3 0h2"/>',
  pin: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
  repeat: '<path d="M4 10V8a3 3 0 0 1 3-3h12l-3-3m4 12v2a3 3 0 0 1-3 3H5l3 3"/>',
  language: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14m-7-7v14"/>',
  edit: '<path d="m4 16 12-12 4 4-12 12H4zm9-9 4 4"/>',
  filter: '<path d="M3 7h12m4 0h2M3 17h4m4 0h10"/><circle cx="17" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
};

export function icon(name: keyof typeof paths, size = 18) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}

export const logo = `<svg viewBox="0 0 40 40" width="37" height="37" fill="none" aria-hidden="true">
  <rect x="2" y="5" width="30" height="30" rx="8" fill="#3547a3"/>
  <rect x="7" y="13" width="17" height="5" rx="2.5" fill="#d5deff"/>
  <path d="M10 3v5m14-5v5" stroke="#3547a3" stroke-width="3.5" stroke-linecap="round"/>
  <rect x="16" y="21" width="22" height="7" rx="3.5" fill="#ed923c" stroke="#f8f9fc" stroke-width="2"/>
</svg>`;

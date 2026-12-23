// Small stroke icons share a single 24-unit grid with the editor controls.
const paths = {
  eye: 'M2 12Q12-4 22 12Q12 28 2 12ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  lab: 'M9 3h6m-5 0v6L4 18a2 2 0 0 0 1.7 3h12.6a2 2 0 0 0 1.7-3l-6-9V3M7 14h10',
  maze: 'M3 9V3h18v12h-4V7h-6v5H7v5h6v-5m8 7v2H3v-8M7 3v4M17 21v-2',
  flag: 'M5 21V4m0 1c5-5 9 5 15 0v10c-6 5-10-5-15 0',
  pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  shuffle: 'M3 6h3c5 0 7 12 12 12h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3',
  hand: 'M7.5 12V5.5a1.5 1.5 0 0 1 3 0V11m0-6V3.5a1.5 1.5 0 0 1 3 0V11m0-6a1.5 1.5 0 1 1 3 0v7m0-4a1.5 1.5 0 1 1 3 0v7.5a6.5 6.5 0 0 1-6.5 6.5h-1.2a7 7 0 0 1-5.5-2.7l-4-5a1.65 1.65 0 0 1 2.4-2.2l2.8 2.4V12',
  panel: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM15 4v16',
  rooms: 'M3 3h18v18H3zM3 12h9V3m0 9h9M9 12v9',
  area: 'M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5M4 20 20 4',
  lower: 'M3 6l7 7 4-4 7 8m-8 0h8V9',
  gallery: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  layers: 'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5', up:'m6 15 6-6 6 6',
  dots: 'M4 7h.2M12 4h.2M18 8h.2M9 12h.2M16 15h.2M5 18h.2M12 20h.2M21 18h.2',
  mesh: 'M3 5l12-2 6 8-3 10-14-2zM3 5l7 8 5-10m6 8-11 2 8 8M4 19l6-6',
  play: 'M6 4l13 8-13 8z', pause: 'M7 5h3v14H7zM14 5h3v14h-3z',
  prev: 'M6 5v14M18 5 9 12l9 7z', next: 'M18 5v14M6 5l9 7-9 7z',
  plus: 'M5 12h14M12 5v14', minus: 'M5 12h14', x: 'M6 6l12 12M18 6 6 18',
  down: 'm6 9 6 6 6-6', edit: 'm4 16 13-13 4 4L8 20l-5 1zM14 6l4 4',
  pointer: 'M4 3l16.8 9.1-7.4 1.4L10 21z',
  wall: 'M3 16h5v5H3zM16 3h5v5h-5zM6 16 16 6m-8 12L18 8',
  door: 'M3 21h18M5 21V4a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v17M14.5 12.5v1',
  enter: 'M13 3h6a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-6m-3-14 5 5-5 5m5-5H3',
  erase: 'M14.5 21h-7l-5-5 12-13 7 7L11 21h10M7 11l7 7',
  undo: 'M4 5v6h6M4 11l3-3a8 8 0 0 1 13 7.5 8 8 0 0 1-2.5 4',
  redo: 'M20 5v6h-6m6 0-3-3a8 8 0 0 0-13 7.5 8 8 0 0 0 2.5 4',
  fit: 'M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5',
  house: 'm3 10 9-7 9 7v11h-7v-7h-4v7H3z', plan: 'M3 3h18v18H3zM3 11h9V3m4 11h5M9 17v4',
  draft: 'M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M9 15l1-4L19 2l3 3-9 9z',
  compare: 'M4 4h5v16H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM15 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5z',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM9 9a3 3 0 1 1 4.8 2.4C12 12.5 12 13 12 14m0 3v.1',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0zM12 11v5m0-9v.2',
  upload: 'M12 16V3M7 8l5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3',
  code: 'M7 7l-5 5 5 5m10-10 5 5-5 5M14 3l-4 18',
  image: 'M3 4h18v16H3zM3 17l6-6 5 5 3-3 4 4M17 9a1 1 0 1 1-2 0 1 1 0 1 1 2 0z',
  box: 'm12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10', chart: 'M3 3v18h18M7 14l5-5 4 3 5-7',
  rotate: 'M20 10a8 8 0 1 0 0 5m0-11v6h-6',
  sliders: 'M3 7h4m4 0h10M7 4v6M3 17h10m4 0h4m-4-3v6',
  stars: 'M10 4c1.2 6.5 2 7.5 8 9-6 1.5-6.8 2.5-8 9-1.3-6.5-2-7.5-8-9 6-1.5 6.7-2.5 8-9zM19 2v6m-3-3h6',
  tag: 'M3 8V5h18v3M12 5v15M8 20h8',
  sofa: 'M5 11V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v4m-13 4h12v-2a2 2 0 0 1 4 0v4a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-4a2 2 0 0 1 4 0zM5 19v2m14-2v2',
  ruler: 'm3 15 12-12a1 1 0 0 1 1.5 0L21 7.5a1 1 0 0 1 0 1.5L9 21a1 1 0 0 1-1.5 0L3 16.5a1 1 0 0 1 0-1.5zM6 12l2.5 2.5M9 9l1.5 1.5M12 6l2.5 2.5',
  route: 'M8 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0zM8 6h9a3 3 0 1 1 0 6H7a3 3 0 1 0 0 6h9M21 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0z',
  check: 'm4 12 5 5L20 6', back: 'M20 12H4m7-7-7 7 7 7', trash: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
};

export function icon(name) {
  return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[name]}"/></svg>`;
}

export function renderIcons() {
  document.querySelectorAll('i[data-icon]').forEach(el => el.outerHTML = icon(el.dataset.icon));
}

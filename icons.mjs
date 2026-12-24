const drawings = {
  help: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0 M9 9a3 3 0 1 1 5 2.24C12.4 12.6 12 12.6 12 14 M12 17v.2',
  activity: 'M2 12h5l3-8 5 16 3-8h4',
  swap: 'M3 8h17l-4-4M21 16H4l4 4',
  map: 'M2 5l7-3 6 3 7-3v17l-7 3-6-3-7 3ZM9 2v17M15 5v17',
  pin: 'M20 10Q20 15 12 22Q4 15 4 10A8 8 0 1 1 20 10 M15 10a3 3 0 1 1-6 0a3 3 0 1 1 6 0',
  compare: 'M3 3v18h18M8 15v-5m5 5V4m5 11v-8',
  info: 'M22 12a10 10 0 1 1-20 0a10 10 0 1 1 20 0 M12 11v5m0-9v.5',
  reset: 'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  radio: 'M14 12a2 2 0 1 1-4 0a2 2 0 1 1 4 0M7 7q-5 5 0 10m10-10q5 5 0 10M4 4q-7 8 0 16M20 4q7 8 0 16',
  layers: 'M12 2 2 7l10 5 10-5Z M2 12l10 5 10-5M2 17l10 5 10-5',
  mountain: 'M1 20 10 4l6 10 3-5 4 11ZM7 10l3 2 3-2',
  people: 'M14 8a4 4 0 1 1-8 0a4 4 0 1 1 8 0 M2 21v-2q0-4 5-4h6q5 0 5 4v2M17 5q5 3 0 6m2 4q3 0 3 5',
  nodes:
    'M8 6a3 3 0 1 1-6 0a3 3 0 1 1 6 0M22 9a3 3 0 1 1-6 0a3 3 0 1 1 6 0M12 19a3 3 0 1 1-6 0a3 3 0 1 1 6 0M8 6l8 2M6 9l2 7m4 1 5-5',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  x: 'M6 6l12 12M6 18 18 6',
  fit: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  crosshair: 'M20 12a8 8 0 1 1-16 0a8 8 0 1 1 16 0M12 1v5m0 12v5M1 12h5m12 0h5M12 12v.1',
  sun: 'M17 12a5 5 0 1 1-10 0a5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1 1m14 14 1 1m0-16-1 1M5 19l-1 1',
  moon: 'M21 14A9.5 9.5 0 0 1 10 3 9.5 9.5 0 1 0 21 14Z',
  tent: 'M2 20 14 2M22 20 10 2M3 20h18M9 20l3-5 3 5',
  beacon: 'M12 7 7 22m5-15 5 15m-8-4h6M8 4Q5 7 8 10m8-6q3 3 0 6M5 1Q-1 7 5 13M19 1q6 6 0 12',
  walk: 'M15 4a1.5 1.5 0 1 1-3 0a1.5 1.5 0 1 1 3 0M5 13l2-4 5-2 3 5 4 1M12 7l-2 7 5 3v5M9 17l-4 5',
  adjust: 'M3 6h3m4 0h11M3 12h11m4 0h3M3 18h5m4 0h9M7 4v4h2V4ZM15 10v4h2v-4ZM9 16v4h2v-4Z',
  shuffle: 'M3 6h3q3 0 6 6t6 6h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3',
  play: 'M6 4 20 12 6 20Z',
  stop: 'M5 5h14v14H5Z',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  right: 'M9 6l6 6-6 6',
  route:
    'M8 18a3 3 0 1 1-6 0a3 3 0 1 1 6 0M22 6a3 3 0 1 1-6 0a3 3 0 1 1 6 0M16 6H6a3 3 0 0 0 0 6h12a3 3 0 0 1 0 6H8',
  edit: 'M15 5l4 4M4 16 17 3q1-1 2 0l2 2q1 1 0 2L8 20l-5 1Z',
};
export function icons() {
  document.querySelectorAll('i[data-icon]').forEach((i) => {
    const name = i.dataset.icon;
    i.innerHTML =
      '<svg viewBox="0 0 24 24" fill="' +
      (['play', 'stop'].includes(name) ? 'currentColor' : 'none') +
      '" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
      drawings[name] +
      '"/></svg>';
  });
}

// Line icons, drawn for this app on a 24 by 24 grid.
const P = {
  coin: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10h4a1.5 1.5 0 0 1 0 3h-3"/>',
  wallet: '<path d="M4 8h15a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM4 8l11-4v4M15 13h5"/>',
  card: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18"/>',
  bank: '<path d="M3 10l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18"/>',
  safe: '<rect x="4" y="4" width="16" height="15" rx="2"/><circle cx="12" cy="11.500" r="3.500"/><path d="M12 8v2M7 19v2M17 19v2"/>',
  work: '<rect x="3" y="8" width="18" height="11" rx="2"/><path d="M9 8V5h6v3"/>',
  chart: '<path d="M4 20V4M4 20h16M8 16l4-5 3 3 5-7"/>',
  cart: '<path d="M3 4h2l2.500 11h10L20 7H6"/><circle cx="9" cy="19" r="1.300"/><circle cx="16" cy="19" r="1.300"/>',
  fork: '<path d="M8 3v18M5 3v5a3 3 0 0 0 6 0V3M17 21V3c-3 2-3 8 0 10"/>',
  cup: '<path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10h2a2 2 0 0 1 0 5h-2M9 3v3M12 3v3"/>',
  bus: '<rect x="5" y="4" width="14" height="13" rx="2"/><path d="M5 11h14M8 17v3M16 17v3"/>',
  car: '<path d="M4 16v-4l2-5h12l2 5v4zM4 12h16M6 16v2M18 16v2"/>',
  fuel: '<path d="M5 20V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v15M4 20h11M5 10h9M14 12h2v4a1.500 1.500 0 0 0 3 0V9l-3-3"/>',
  home: '<path d="M4 11l8-7 8 7v9H4zM10 20v-6h4v6"/>',
  bill: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
  bolt: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
  phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
  wifi: '<path d="M3 10a13 13 0 0 1 18 0M6 13.500a8.500 8.500 0 0 1 12 0M9 17a4 4 0 0 1 6 0"/>',
  heart: '<path d="M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11z"/>',
  sport: '<path d="M4 9v6M7 7v10M17 7v10M20 9v6M7 12h10"/>',
  bag: '<path d="M5 8h14l-1 12H6zM9 8a3 3 0 0 1 6 0"/>',
  shirt: '<path d="M8 4L3 8l2 4 2-1v9h10v-9l2 1 2-4-5-4a4 4 0 0 1-8 0z"/>',
  gift: '<path d="M4 9h16v4H4zM6 13v7h12v-7M12 9v11M12 9S7 9 8 6s4 3 4 3 3-6 4-3-4 3-4 3z"/>',
  fun: '<path d="M4 7h16v4a1.500 1.500 0 0 0 0 3v4H4v-4a1.500 1.500 0 0 0 0-3zM14 7v11"/>',
  music: '<path d="M9 18V5l10-2v13"/><circle cx="6.500" cy="18" r="2.500"/><circle cx="16.500" cy="16" r="2.500"/>',
  book: '<path d="M12 6c-2-2-6-2-8-1v13c2-1 6-1 8 1 2-2 6-2 8-1V5c-2-1-6-1-8 1zM12 6v13"/>',
  cube: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM12 12l8-4.500M12 12v9M12 12L4 7.500"/>',
  tool: '<path d="M14 7a4 4 0 0 1 5-3l-2.500 2.500 1 2 2 1L21 8a4 4 0 0 1-5 4l-8 8-3-3 8-8a4 4 0 0 1 1-2z"/>',
  trip: '<path d="M3 13l18-8-6 15-3-6z"/>',
  flag: '<path d="M6 21V4M6 4h12l-3 4 3 4H6"/>',
  star: '<path d="M12 4l2.500 5.300 5.500.700-4 4 1 5.500-5-2.700-5 2.700 1-5.500-4-4 5.500-.700z"/>',
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 19a6 6 0 0 1 12 0M16 5.500a3 3 0 0 1 0 5M18 14a6 6 0 0 1 3 5"/>',
  baby: '<path d="M4 11h16a8 8 0 0 1-13 5zM4 11a8 8 0 0 1 8-7v7"/><circle cx="8" cy="20" r="1.300"/><circle cx="16" cy="20" r="1.300"/>',
  paw: '<circle cx="6.500" cy="11" r="1.500"/><circle cx="10" cy="7" r="1.500"/><circle cx="14" cy="7" r="1.500"/><circle cx="17.500" cy="11" r="1.500"/><path d="M12 12c-3 0-5 3-4.500 5.500S11 19 12 19s4 1 4.500-1.500S15 12 12 12z"/>',
};
const TOOLS = {
  tag: '<path d="M4 4h7l9 9-7 7-9-9zM8 8h.010"/>', note: '<path d="M5 4h14v11l-5 5H5zM14 20v-5h5M8 9h8M8 13h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M5.600 18.400l2.100-2.100M16.300 7.700l2.100-2.100"/>',
  left: '<path d="M14 6l-6 6 6 6"/>', right: '<path d="M10 6l6 6-6 6"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', back: '<path d="M9 7h11v10H9l-5-5zM12 10l4 4M16 10l-4 4"/>',
  repeat: '<path d="M4 11a7 7 0 0 1 12-4l3 3M19 5v5h-5M20 13a7 7 0 0 1-12 4l-3-3M5 19v-5h5"/>', coins: '<circle cx="9" cy="9" r="5"/><path d="M15.500 10.500a5 5 0 1 1-5 5"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.010M4 12h.010M4 18h.010"/>', bars: '<path d="M5 20v-8M12 20V5M19 20v-5"/>', ask: '<path d="M4 5h16l-6 8v6l-4-2v-4z"/>',
  cloud: '<path d="M7 18a4 4 0 0 1 0-8 5.500 5.500 0 0 1 10.500 1.500A3.300 3.300 0 0 1 17 18z"/>',
};
export const ICONS = Object.keys(P);
export function icon(name, size = 24) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  s.innerHTML = TOOLS[name] ?? P[name] ?? P.coin; // only our own drawings, never text from a file
  return s;
}

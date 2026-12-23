const paths = {
  star: "M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
  check: "M4 12l5 5L20 6",
  close: "M6 6l12 12M18 6L6 18",
  add: "M4 12h16M12 4v16",
  up: "M5 15l7-7 7 7",
  down: "M5 9l7 7 7-7",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  globe: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 0c6 4 6 16 0 20-6-4-6-16 0-20zM2 12h20"
};
export function pageIcon(name) {
  return `<svg class="sports-page-icon" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`;
}

const sportStrokes = {
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18m-9-9c5 4 5 14 0 18-5-4-5-14 0-18Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  FOOTBALL:
    '<circle cx="12" cy="12" r="9"/><path d="m12 7 5 4-2 5H9l-2-5zM12 7V3m5 8 4-2m-6 7 2 3m-8-3-2 3m0-8-4-2"/>',
  BASKETBALL:
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3v18M7 5q8 7 0 14M17 5q-8 7 0 14"/>',
  BASEBALL: '<circle cx="12" cy="12" r="9"/><path d="M6 6q7 6 0 12m12-12q-7 6 0 12"/>',
  TENNIS:
    '<ellipse cx="14" cy="9" rx="5" ry="7" transform="rotate(35 14 9)"/><path d="m10 14-6 7m7-16 6 5m-8-2 6 5"/>',
  HOCKEY: '<path d="m18 3-6 14H5l-2 4h10l8-17M18 20h3"/>',
  AMERICAN_FOOTBALL: '<path d="M3 20Q1 3 20 3q2 18-17 17Zm5-4 8-8m-7 3 4 4m-1-7 4 4"/>',
  RUGBY:
    '<ellipse cx="12" cy="12" rx="10" ry="6" transform="rotate(-38 12 12)"/><path d="m6 15 12-7"/>',
  RACING: '<path d="M5 22V3c5-4 9 4 15 0v11c-6 4-10-4-15 0m5-10v9m5-7v9M5 8c5-3 10 4 15 0"/>',
  FIGHTING: '<path d="M8 22v-5l-4-5V7l3-1 2 2V4l3-2h4l4 3v8l-3 4v5zm0-5h9"/>',
  GOLF: '<path d="M11 17V2l8 5-8 3M5 17a7 3 0 1 0 14 0"/>',
  CRICKET: '<path d="m4 20 3 2 11-15-3-3zm12-14 3-4m-3 18h6"/>',
  DARTS:
    '<circle cx="11" cy="13" r="8"/><circle cx="11" cy="13" r="4"/><path d="m11 13 9-10m-4 1 4-1v4"/>',
  SNOOKER:
    '<circle cx="12" cy="12" r="9"/><path d="M10 9a2 2 0 0 1 4 0c0 2-4 2-4 4a2 2 0 0 0 4 0c0-2-4-2-4-4Z"/>',
  VOLLEYBALL:
    '<circle cx="12" cy="12" r="9"/><path d="m12 12 2-9m-2 9 8 5m-8-5-7 6m5-8L4 8m11 6 5-4m-10 5 3 6"/>'
};

export function sportIcon(name) {
  const alias = {
    UFC: "FIGHTING",
    WRESTLING: "FIGHTING",
    AUSSIE_RULES: "RUGBY",
    NETBALL: "BASKETBALL",
    HANDBALL: "VOLLEYBALL",
    LACROSSE: "HOCKEY",
    GAELIC: "FOOTBALL"
  };
  const shape =
    sportStrokes[name] ||
    sportStrokes[alias[name]] ||
    '<path d="M6 3h12v7a6 6 0 1 1-12 0zm6 13v5m-4 0h8M6 6H3v2q0 4 4 4m11-6h3v2q0 4-4 4"/>';
  return `<svg class="sports-icon" viewBox="0 0 24 24" aria-hidden="true" style="fill:none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round">${shape}</svg>`;
}

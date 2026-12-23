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

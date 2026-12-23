// Material-style silhouettes matching the MUI player actions. Do not depend on TV fonts for icons.
const paths = {
  search:
    "M10 2a8 8 0 1 0 4.9 14.3L21 22l1-1-5.7-6.1A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z",
  reload: "M17.6 6.4A8 8 0 1 0 20 12h-2a6 6 0 1 1-1.8-4.2L13 11h8V3z",
  expand: "M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z",
  back: "M15.41 7.41 14 6l-6 6 6 6 1.41-1.41L10.83 12z",
  tv: "M21 3H3a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6v2h6v-2h6a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 14H3V5h18z",
  star: "m12 17.27 5.18 3.13-1.64-5.89L20 10.63l-5.95-.51L12 4.5l-2.05 5.62-5.95.51 4.46 3.88-1.64 5.89z",
  starBorder:
    "m22 9.24-7.19-.62L12 2 9.19 8.62 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03zm-10 6.16-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28z",
  headphones:
    "M12 3a9 9 0 0 0-9 9v6a3 3 0 0 0 3 3h3v-8H5v-1a7 7 0 1 1 14 0v1h-4v8h3a3 3 0 0 0 3-3v-6a9 9 0 0 0-9-9z",
  layers: "m12 2 10 7-10 7L2 9zm0 16.5 8.5-6 1.5 1-10 7-10-7 1.5-1z",
  play: "M8 5v14l11-7z",
  pause: "M6 19h4V5H6zm8-14v14h4V5z",
  rewind: "M11 5V1L6 6l5 5V7a6 6 0 1 1-6 6H3a8 8 0 1 0 8-8z",
  forward: "M13 5V1l5 5-5 5V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z",
  grid: "M3 3v8h8V3H3zm6 6H5V5h4v4zm-6 4v8h8v-8H3zm6 6H5v-4h4v4zm4-16v8h8V3h-8zm6 6h-4V5h4v4zm-6 4v8h8v-8h-8zm6 6h-4v-4h4v4z",
  swap: "m6 6-4 4h16V8H6.8L8 6.8 6.6 5.4zm12 12 4-4H6v2h11.2L16 17.2l1.4 1.4z",
  bell: "M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6v-5a6 6 0 0 0-5-5.9V4a1 1 0 0 0-2 0v1.1A6 6 0 0 0 6 11v5l-2 2v1h16v-1z",
  sports:
    "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm6.3 5.1 1.5 3.5-2.2 2.4-3.6-.7-1-3.2 2.7-2.4zm-10-1 2.7 2.8-1 3.3-3.7.7-2.1-2.3 1.4-3.5zm.7 12.9-.8-2.7 2.1-2h3.4l2.1 2-.8 2.7a8 8 0 0 1-6 0z",
  history:
    "M13 3a9 9 0 0 0-8 5H2l4 4 4-4H7.3A7 7 0 1 1 6 15H4a9 9 0 1 0 9-12zm-1 4v6l5 3 1-1.5-4-2.5V7z",
  more: "M6 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  subtitles:
    "M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm8 5V8H5v8h6v-2H7v-4zm8 0V8h-6v8h6v-2h-4v-4z",
  aspect:
    "M3 4h18a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm0 2v12h18V6zm2 2h6v2H7v3H5zm14 8h-6v-2h4v-3h2z",
  sleep: "M12.1 2a9.99 9.99 0 1 0 9.9 11.4A8.1 8.1 0 0 1 12.1 2z",
  info: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm1 15h-2v-6h2zm0-8h-2V7h2z",
  close:
    "M18.3 5.71 12 12l6.3 6.29-1.42 1.42L10.59 13.4 4.3 19.7l-1.42-1.42L9.18 12l-6.3-6.29L4.3 4.3l6.29 6.29 6.29-6.29z"
};

export function livePlayerIcon(name) {
  const path = paths[name];
  return path
    ? `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="${path}"/>${name === "rewind" || name === "forward" ? '<path d="M8 11h3v5H8m1-2.5h2m2-2.5h3v5h-3z" fill="none" stroke="currentColor" stroke-width="1"/>' : ""}</svg>`
    : "";
}

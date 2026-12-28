// NuTube and Music (fork): the round buttons on top, as on Android's other pages
// (MuiTopRound in MuiKit.kt): an icon, with its name while it's picked or focused.
import { escapeHtml } from "../home/homeUtils.js";

export const icon = (name) => `<i class="material-icons" aria-hidden="true">${name}</i>`;

export function clockText(now = new Date()) {
  return now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** { icon, label, on, html }: `html` draws a button of its own, like the song that's on. */
export function topButton(button, index, focused) {
  return `<button class="mui-pill mui-focusable focusable${button.on ? " is-selected" : ""}${
    button.html ? " is-wide" : ""
  }${focused ? " focused" : ""}" data-top="${index}" aria-label="${escapeHtml(button.label)}">${
    button.html || `${icon(button.icon)}<span>${escapeHtml(button.label)}</span>`
  }</button>`;
}

/** A button in the page itself: { icon, label, on, main, compact, round, box, run }. */
export function pageButton(button, row, col, focused) {
  const looks = { on: "is-on", main: "is-main", compact: "is-compact", round: "is-round" };
  const names = Object.keys(looks)
    .filter((name) => button[name])
    .map((name) => ` ${looks[name]}`)
    .join("");
  return `<button class="${button.box ? "media-search-box" : "media-pill"} focusable${names}${
    focused ? " focused" : ""
  }" data-bar="${row}" data-bar-col="${col}" aria-label="${escapeHtml(button.label)}">${
    button.icon ? icon(button.icon) : ""
  }${button.round ? "" : `<span>${escapeHtml(button.label)}</span>`}</button>`;
}

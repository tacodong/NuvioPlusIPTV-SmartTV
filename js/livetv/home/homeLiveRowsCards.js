// Live TV on Home: the markup of a Live TV or Sports row's cards. Home draws
// these in place of its poster cards for rows with rowKind "livetv".

import { escapeAttribute, escapeHtml } from "../../ui/screens/home/homeUtils.js";
import { matchCard } from "../../ui/screens/sports/sportsParts.js";

export const HOME_LIVE_ROW = "livetv";
export const OPEN_CHANNEL = "openLiveTvHomeChannel";
export const OPEN_GAME = "openLiveTvHomeGame";
// A text that can be filled in later keeps its text node this way.
const BLANK = "\u200b";

export function isHomeLiveRow(row) {
  return row?.rowKind === HOME_LIVE_ROW;
}

function spacerStyle(live) {
  return live?.start > 0
    ? `width:${Math.max(0, Math.round(live.spacer))}px;display:block`
    : "width:0px;display:none";
}

/** Stands in for the cards left of the ones in the page. */
export function homeLiveSpacerMarkup(row, sideways = true) {
  if (!isHomeLiveRow(row) || !sideways) return "";
  return `<div class="home-live-spacer" style="${spacerStyle(row.live)}" aria-hidden="true"></div>`;
}

export function placeSpacer(node, live) {
  if (node) node.setAttribute("style", spacerStyle(live));
}

function channelBody(item) {
  const logo = item.logo
    ? `<img class="home-live-logo home-live-img" data-src="${escapeAttribute(item.logo)}" alt="" onerror="this.parentNode.className+=' is-broken'" />`
    : "";
  return `<div class="home-live-frame">
      <div class="home-live-top${logo ? "" : " is-broken"}">
        ${logo}
        <div class="home-live-name">${escapeHtml(item.name)}</div>
        ${item.number ? `<div class="home-live-number">${escapeHtml(item.number)}</div>` : ""}
      </div>
      <div class="home-live-title">${escapeHtml(item.title || BLANK)}</div>
      <div class="home-live-line">${escapeHtml(item.line || BLANK)}</div>
      <div class="home-live-progress${item.progress < 0 ? " is-empty" : ""}"><div class="home-live-bar" style="width:${Math.max(0, item.progress)}%"></div></div>
    </div>`;
}

export function homeLiveCardMarkup(item, rowIndex, col, rowKey) {
  const game = item.type === "livegame";
  return `<article class="home-content-card home-live-card${game ? " home-live-game" : ""} focusable"
      tabindex="0"
      data-nav-zone="main"
      data-nav-row="${rowIndex}"
      data-nav-col="${col}"
      data-nav-row-key="${escapeAttribute(rowKey)}"
      data-action="${game ? OPEN_GAME : OPEN_CHANNEL}"
      data-row-index="${rowIndex}"
      data-item-index="${item.index}"
      data-live-index="${item.index}"
      data-item-id="${escapeAttribute(item.id)}"
      data-item-type="${item.type}"
      data-item-title="${escapeAttribute(item.title || item.name)}">
    ${game ? item.html : channelBody(item)}
  </article>`;
}

/** The Sports page's own card art, as the inside of a Home card. */
export function homeGameHtml(ev, { now, cardStyle }) {
  return matchCard({ ev, now, hide: true, choice: cardStyle, zone: "", pos: "" })
    .replace(/^\s*<button[^>]*>/, '<div class="sports-match-card home-live-match">')
    .replace(/<\/button>\s*$/, "</div>")
    .replace(
      /<img(?: class="([^"]*)")? src="/g,
      (_, name) => `<img class="${name ? `${name} ` : ""}home-live-img" data-src="`
    );
}

function setText(node, text) {
  // The text node itself is kept: Home's updater knows the page by its nodes.
  const first = node?.firstChild;
  if (first && first.nodeValue !== text) first.nodeValue = text;
}

/** Puts what's on now into a channel card that is already in the page. */
export function patchChannelCard(card, item) {
  setText(card.querySelector(".home-live-title"), item.title || BLANK);
  setText(card.querySelector(".home-live-line"), item.line || BLANK);
  const progress = card.querySelector(".home-live-progress");
  if (!progress) return;
  progress.classList.toggle("is-empty", item.progress < 0);
  const bar = progress.firstElementChild;
  if (bar) bar.style.width = `${Math.max(0, item.progress)}%`;
}

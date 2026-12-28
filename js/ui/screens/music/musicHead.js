// Music (fork): what goes above the cards: Home's banner, a page's name, and an
// album, playlist or artist with its cover (MusicHomeScreen.kt, MusicDetailScreen.kt).
import { escapeHtml } from "../home/homeUtils.js";
import { icon } from "../nutube/mediaTopBar.js";
import { picture } from "./musicPicture.js";

export const cover = (url, size) =>
  picture(url, size) || `<b class="music-no-cover">${icon("music_note")}</b>`;

/** The first thing YouTube Music suggests, with the record behind its cover. */
export function banner(shelf, item, buttons) {
  return `<section class="music-hero"><div class="music-record"><i class="music-vinyl is-turning"></i>${cover(
    item.image
  )}</div><div class="music-hero-words"><p><b class="music-tag is-accent">Featured</b><b class="music-tag">${escapeHtml(
    shelf.title
  )}</b></p><h1>${escapeHtml(item.title)}</h1><span>${escapeHtml(
    item.artist || ""
  )}</span>${buttons}</div></section><p class="music-from">From YouTube Music</p>`;
}

export function pageName(title, line) {
  return `<div class="music-page-name"><h1>${title}</h1><p>${line}</p></div>`;
}

export function listHead({ title, artist, line, image }, kind, count, [back, buttons = ""]) {
  return `<div class="music-detail"><div class="music-detail-back">${back}<strong>${kind}</strong></div>
    <div class="music-detail-in${kind === "Artist" ? " is-round" : ""}"><div class="music-detail-cover">${cover(
      image
    )}</div><div class="music-detail-words"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(
      [artist, line].filter(Boolean).join(" · ")
    )}</p><em>${count ? `${count} ${count === 1 ? "track" : "tracks"}` : ""}</em>${buttons}</div></div></div>`;
}

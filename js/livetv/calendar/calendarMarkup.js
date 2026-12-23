// Calendar (Nuvio + IPTV): the Modern look's markup (Android MuiCalendar.kt).
// Every function takes plain values and returns HTML; css/livetv-calendar.css
// styles it. Class names start with mcal-. An entry's place is data-at: the app
// numbers data-index itself.

import { I18n } from "../../i18n/index.js";
import {
  buildImageFallbackErrorHandler,
  encodeHeroBackdropFallbacks
} from "../../ui/screens/home/homeImageHelpers.js";
import { escapeAttribute, escapeHtml } from "../../ui/screens/home/homeUtils.js";
import { calendarDayNumber, localDateKey } from "../../core/util/episodeReleaseDate.js";
import { calendarItemKey } from "../../core/calendar/calendarDays.js";
import { hasAirTime } from "./calendarGuide.js";
import { sizedArtwork } from "./calendarViews.js";

const PATHS = {
  agenda:
    "M20 13H3c-.55 0-1 .45-1 1v6c0 .55.45 1 1 1h17c.55 0 1-.45 1-1v-6c0-.55-.45-1-1-1zm0-10H3c-.55 0-1 .45-1 1v6c0 .55.45 1 1 1h17c.55 0 1-.45 1-1V4c0-.55-.45-1-1-1z",
  week: "M6 5H3c-.55 0-1 .45-1 1v12c0 .55.45 1 1 1h3c.55 0 1-.45 1-1V6c0-.55-.45-1-1-1zm14 0h-3c-.55 0-1 .45-1 1v12c0 .55.45 1 1 1h3c.55 0 1-.45 1-1V6c0-.55-.45-1-1-1zm-7 0h-3c-.55 0-1 .45-1 1v12c0 .55.45 1 1 1h3c.55 0 1-.45 1-1V6c0-.55-.45-1-1-1z",
  month:
    "M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zM8 11H4V6h4v5zm6 0h-4V6h4v5zm6 0h-4V6h4v5zM8 18H4v-5h4v5zm6 0h-4v-5h4v5zm6 0h-4v-5h4v5z",
  shows:
    "M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-8 12.5v-9l6 4.5-6 4.5z",
  tv: "M21 6h-7.59l3.29-3.29L16 2l-4 4-4-4-.71.71L10.59 6H3c-1.1 0-2 .89-2 2v12c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V8c0-1.11-.9-2-2-2zm0 14H3V8h18v12zM9 10v8l7-4z",
  games:
    "M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94.63 1.5 1.98 2.63 3.61 2.96V19H7v2h10v-2h-4v-3.100c1.630-.33 2.980-1.460 3.610-2.960C19.080 12.630 21 10.550 21 8V7c0-1.100-.9-2-2-2zM5 8V7h2v3.820C5.840 10.400 5 9.300 5 8zm14 0c0 1.300-.84 2.400-2 2.820V7h2v1z",
  left: "M15.41 16.59 10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z",
  right: "M8.59 16.59 13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z",
  check: "M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"
};

export function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="currentColor" d="${PATHS[name]}"/></svg>`;
}

export function tr(key, params, fallback) {
  return I18n.t(key, params, { fallback });
}

function dateText(date, locale, options) {
  try {
    return date.toLocaleDateString(locale, options);
  } catch (_) {
    return localDateKey(date);
  }
}

export function timeText(ms, locale) {
  const date = new Date(ms);
  try {
    return date.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  } catch (_) {
    return `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  }
}

// "Today", "Tomorrow", "Friday", then "Dec 31".
export function dayText(date, today, locale, short = false) {
  const days = calendarDayNumber(date) - calendarDayNumber(today);
  if (days === 0) return tr("calendar_today", {}, "Today");
  if (days === 1) return tr("calendar_tomorrow", {}, "Tomorrow");
  if (days === -1) return tr("calendar_yesterday", {}, "Yesterday");
  if (days > 1 && days < 7) return dateText(date, locale, { weekday: short ? "short" : "long" });
  return dateText(date, locale, { month: "short", day: "numeric" });
}

export function rangeText(start, end, locale) {
  const options = { month: "short", day: "numeric" };
  return `${dateText(start, locale, options)} – ${dateText(end, locale, options)}`;
}

export function whenText(item, hit, ctx, withDay = true) {
  const time = hit ? hit.start : hasAirTime(item) ? item.releaseTimestamp : null;
  const parts = [];
  if (withDay) parts.push(dayText(item.date, ctx.today, ctx.locale, true));
  if (time != null) parts.push(timeText(time, ctx.locale));
  return parts.join(" · ");
}

export function episodeCode(item) {
  return tr("season_episode_format", [Number(item.season), Number(item.episode)], "S%1$d E%2$d");
}

export function cardLine(item, hit) {
  const parts =
    item.kind === "game"
      ? [item.league, item.subtitle]
      : [episodeCode(item), String(item.episodeTitle || "").trim()];
  if (hit && !hit.logo) parts.push(hit.name);
  return parts.filter(Boolean).join(" · ");
}

// The pictures to try, best first: an episode that hasn't aired often has none
// of its own yet.
export function showArtwork(item, { spoiler = false, wide = false, width = 500 } = {}) {
  if (item.kind === "game") return [];
  const still = spoiler ? "" : item.episodeThumbnail;
  const picks = wide ? [item.backdrop, still, item.poster] : [still, item.backdrop, item.poster];
  return picks
    .filter(Boolean)
    .map((url) => sizedArtwork(url, wide ? 1280 : width))
    .filter((url, index, all) => all.indexOf(url) === index);
}

function image(urls, className) {
  const [url, ...spares] = [].concat(urls || []);
  if (!url) return "";
  const next = spares.length
    ? ` data-fallback-srcs="${escapeAttribute(encodeHeroBackdropFallbacks(spares))}" onerror="${buildImageFallbackErrorHandler()}"`
    : "";
  return `<img class="${className}" src="${escapeAttribute(url)}" alt="" decoding="async"${next} />`;
}

function gameArt(item) {
  if (!item.sides.length)
    return `<span class="mcal-game">${image(item.leagueLogo, "mcal-game-logo") || `<b>${escapeHtml(item.league)}</b>`}</span>`;
  return `<span class="mcal-game">${item.sides
    .map(
      (side) =>
        `<span class="mcal-game-side" style="background:${escapeAttribute(side.color)}">${image(side.logo, "mcal-game-logo") || `<b>${escapeHtml(side.abbr || side.name)}</b>`}</span>`
    )
    .join("")}</span>`;
}

function art(item, ctx, options = {}) {
  const key = calendarItemKey(item);
  if (item.kind === "game") return gameArt(item);
  const spoiler = ctx.spoiler(item, key);
  const logo = options.logo ? sizedArtwork(item.logo, 300) : "";
  return `${image(showArtwork(item, { spoiler }), "mcal-img")}${logo ? `<span class="mcal-shade"></span>${image(logo, "mcal-logo")}` : ""}`;
}

function marks(item, ctx) {
  const key = calendarItemKey(item);
  if (ctx.onNow(item))
    return `<span class="mcal-live">${escapeHtml(tr("livetv_live", {}, "LIVE"))}</span>`;
  if (ctx.watched.has(key)) return `<span class="mcal-watched">${icon("check")}</span>`;
  return "";
}

function chip(hit) {
  return hit?.logo ? `<span class="mcal-chip">${image(hit.logo, "mcal-chip-img")}</span>` : "";
}

function attributes(item, zone, data) {
  const extra = Object.keys(data)
    .map((name) => ` data-${name}="${escapeAttribute(String(data[name]))}"`)
    .join("");
  return `type="button" data-zone="${zone}" data-key="${escapeAttribute(calendarItemKey(item))}"${extra}`;
}

export function railCard(item, rail, index, step, ctx, first) {
  const hit = ctx.hits.get(calendarItemKey(item));
  return `<button ${attributes(item, "rail", { rail, at: index })} class="mcal-card focusable" style="${ctx.rtl ? "right" : "left"}:${index * step}px"><span class="mcal-art">${art(item, ctx, { logo: true })}<span class="mcal-when${first ? " is-first" : ""}">${escapeHtml(whenText(item, hit, ctx))}</span>${marks(item, ctx)}${chip(hit)}</span><span class="mcal-name mui-ellipsis" dir="auto">${escapeHtml(item.name)}</span><span class="mcal-line mui-ellipsis" dir="auto">${escapeHtml(cardLine(item, hit))}</span></button>`;
}

export function weekCard(item, col, index, step, ctx) {
  const hit = ctx.hits.get(calendarItemKey(item));
  const when = whenText(item, hit, ctx, false);
  return `<button ${attributes(item, "week", { col, at: index })} class="mcal-week-card focusable" style="top:${index * step}px"><span class="mcal-art">${art(item, ctx, { logo: true })}${when ? `<span class="mcal-when">${escapeHtml(when)}</span>` : ""}${marks(item, ctx)}${chip(hit)}</span><span class="mcal-name mui-ellipsis" dir="auto">${escapeHtml(item.name)}</span><span class="mcal-line mui-ellipsis" dir="auto">${escapeHtml(cardLine(item, hit))}</span></button>`;
}

export function monthCell(cell, items, limit, ctx, selected) {
  const key = localDateKey(cell.date);
  const past = key < localDateKey(ctx.today);
  const shown = items.slice(0, limit);
  const more = items.length - shown.length;
  return `<button type="button" data-zone="cell" data-date="${key}" class="mcal-cell focusable${cell.inMonth ? "" : " is-outside"}${cell.isToday ? " is-today" : ""}${past ? " is-past" : ""}${selected ? " is-selected" : ""}" aria-label="${escapeAttribute(dateText(cell.date, ctx.locale, { weekday: "long", month: "long", day: "numeric" }))}"><span class="mcal-cell-in"><span class="mcal-cell-head"><span class="mcal-cell-day">${cell.date.getDate()}</span>${more > 0 ? `<span class="mcal-cell-more">+${more}</span>` : ""}</span>${shown
    .map(
      (item) =>
        `<span class="mcal-cell-row"><span class="mcal-cell-thumb">${item.kind === "game" ? gameArt(item) : image(showArtwork(item, { spoiler: true, width: 300 }), "mcal-img")}</span><span class="mcal-cell-text mui-ellipsis">${escapeHtml(item.name)}</span></span>`
    )
    .join("")}</span></button>`;
}

export function panelLarge(item, index, ctx, withDay) {
  const hit = ctx.hits.get(calendarItemKey(item));
  const when = whenText(item, hit, ctx, withDay);
  return `<button ${attributes(item, "panel", { at: index })} class="mcal-panel-large focusable"><span class="mcal-art">${art(item, ctx, { logo: true })}${when ? `<span class="mcal-when is-first">${escapeHtml(when)}</span>` : ""}${marks(item, ctx)}${chip(hit)}</span><span class="mcal-name mui-ellipsis" dir="auto">${escapeHtml(item.name)}</span><span class="mcal-line mui-ellipsis" dir="auto">${escapeHtml(cardLine(item, hit))}</span></button>`;
}

export function panelRow(item, index, ctx, withDay) {
  const hit = ctx.hits.get(calendarItemKey(item));
  const line = [whenText(item, hit, ctx, withDay), cardLine(item, hit)].filter(Boolean).join(" · ");
  return `<button ${attributes(item, "panel", { at: index })} class="mcal-panel-row focusable"><span class="mcal-panel-thumb">${art(item, ctx)}</span><span class="mcal-panel-text"><span class="mcal-name mui-ellipsis" dir="auto">${escapeHtml(item.name)}</span><span class="mcal-line mui-ellipsis" dir="auto">${escapeHtml(line)}</span></span></button>`;
}

// The big picture at the top of Agenda and Week, for the entry you're on.
export function banner(item, label, ctx) {
  if (!item) return "";
  const key = calendarItemKey(item);
  const hit = ctx.hits.get(key);
  const spoiler = ctx.spoiler(item, key);
  const logo = sizedArtwork(item.logo, 500);
  const game = item.kind === "game";
  const facts = [
    whenText(item, hit, ctx),
    game ? item.league : episodeCode(item),
    hit ? hit.name : ""
  ].filter(Boolean);
  const detail = game ? item.subtitle : spoiler ? "" : item.episodeTitle;
  return `<span class="mcal-banner-art${game ? " is-game" : ""}">${game ? gameArt(item) : image(showArtwork(item, { spoiler, wide: true }), "mcal-img")}<span class="mcal-banner-fade"></span></span><span class="mcal-banner-copy"><span class="mcal-banner-label">${escapeHtml(label)}</span>${logo ? `${image(logo, "mcal-banner-logo")}<span class="mcal-banner-title mui-strong mui-ellipsis is-spare" dir="auto">${escapeHtml(item.name)}</span>` : `<span class="mcal-banner-title mui-strong mui-ellipsis" dir="auto">${escapeHtml(item.name)}</span>`}<span class="mcal-banner-facts">${ctx.onNow(item) ? `<span class="mui-tag is-live">${escapeHtml(tr("livetv_live", {}, "LIVE"))}</span>` : ""}<span class="mui-ellipsis">${escapeHtml(facts.join(" · "))}</span>${chip(hit)}</span>${detail ? `<span class="mcal-banner-detail mui-ellipsis" dir="auto">${escapeHtml(detail)}</span>` : ""}</span>`;
}

export function pill(
  zone,
  action,
  value,
  label,
  iconName,
  { selected = false, index = 0, always = false } = {}
) {
  return `<button type="button" class="mui-pill mui-focusable focusable${selected ? " is-selected" : ""}${always ? " has-label" : ""}" data-zone="${zone}" data-at="${index}" data-do="${action}" data-value="${escapeAttribute(value)}" aria-label="${escapeAttribute(label)}" aria-pressed="${selected ? "true" : "false"}">${iconName ? icon(iconName) : ""}<span>${escapeHtml(label)}</span></button>`;
}

export function arrow(direction, label, index, disabled) {
  return `<button type="button" class="mui-round mui-focusable${disabled ? " is-disabled" : " focusable"}" data-zone="nav" data-at="${index}" data-do="step" data-value="${direction === "left" ? -1 : 1}" aria-label="${escapeAttribute(label)}"${disabled ? ' disabled="disabled"' : ""}>${icon(direction)}</button>`;
}

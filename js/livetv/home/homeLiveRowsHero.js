// Live TV on Home: what Modern Home's hero says about a highlighted channel or
// game (Android: LiveHomeHero.kt). No video and no score.

import { leagueOf, orderedSides } from "../sports/sportsCatalog.js";
import { formatTime } from "../../ui/screens/sports/sportsParts.js";
import { titleMarks } from "../data/titleMarks.js";

export const LIVE_HERO = "liveTv";

export function isLiveHero(hero) {
  return hero?.heroSource === LIVE_HERO;
}

function hero(id, type, fields) {
  return {
    id,
    type,
    apiType: type,
    heroSource: LIVE_HERO,
    // Nothing to look up in add-ons or TMDB.
    heroMetaEnriched: true,
    leading: [],
    trailing: [],
    badges: [],
    next: "",
    description: "",
    ...fields
  };
}

export function channelHero(item, { channel, current, next, now, t }) {
  const label = [channel?.number, channel?.name || item.name].filter(Boolean).join("  ");
  if (!current) {
    return hero(item.id, item.type, {
      name: channel?.name || item.name,
      leading: [channel?.number ? String(channel.number) : "", channel?.group || ""].filter(
        Boolean
      ),
      badges: item.locked ? [] : [t("home_rows_live", "LIVE")]
    });
  }
  const left = Math.max(1, Math.ceil((current.end - now) / 60000));
  return hero(item.id, item.type, {
    // Part of what Home compares: a new show on the same channel is a new hero.
    season: String(current.start),
    name: titleMarks(current.title).title || label,
    leading: [label],
    trailing: [
      `${formatTime(current.start)} – ${formatTime(current.end)}`,
      t("home_rows_minutes_left", "%d min left", [left])
    ],
    badges: [t("home_rows_live", "LIVE")],
    next: next ? nextLine(next, t) : "",
    description: String(current.description || "")
  });
}

export function nextLine(next, t) {
  return t("home_rows_next", "Next: %1$s %2$s", [
    formatTime(next.start),
    titleMarks(next.title).title
  ]);
}

export function gameHero(item, ev, t) {
  const sides = orderedSides(ev);
  const league = leagueOf(ev.leagueId);
  const teams = sides.map((side) => side?.team?.name).filter(Boolean);
  const live = ev.state === "LIVE";
  const day = new Date(ev.startMs).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric"
  });
  return hero(item.id, item.type, {
    season: ev.state,
    name: ev.title || teams.join(" – "),
    leading: [league?.name || ""].filter(Boolean),
    trailing: live ? [] : [ev.hasTime ? `${day}, ${formatTime(ev.startMs)}` : day],
    badges: live ? [t("home_rows_live", "LIVE")] : [],
    description: teams.length === 2 && ev.title ? teams.join(" – ") : ""
  });
}

/** The hero's parts, as Modern Home's own presentation builder returns them. */
export function liveHeroPresentation(source) {
  return {
    mdbListMarkup: "",
    title: source.name || "",
    logo: "",
    description: source.description || "",
    backdrop: "",
    backdropFallbacks: [],
    leadingMeta: source.leading || [],
    trailingMeta: source.trailing || [],
    secondaryHighlightText: "",
    badges: source.badges || [],
    languageText: source.next || "",
    showImdbPrimary: false,
    showImdbSecondary: false,
    imdbText: ""
  };
}

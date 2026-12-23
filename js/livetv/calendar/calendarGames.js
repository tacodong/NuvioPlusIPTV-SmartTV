// Calendar (Nuvio + IPTV): the games of the teams you follow, as calendar
// entries (Android CalendarRepository.gameEntries). Teams only, not whole
// leagues: those would bury your shows. Scores are never shown here.

import { leagueOf, orderedSides } from "../sports/sportsCatalog.js";
import { followsTeam } from "../sports/sportsFollowsModel.js";
import { localDateFromKey, localDateKey } from "../../core/util/episodeReleaseDate.js";

const DAY = 24 * 3600000;
const BACK_MS = 60 * DAY;
const AHEAD_MS = 120 * DAY;

// Leagues you follow whose events have no teams (UFC, golf).
export function followedEventLeagues(follows) {
  return (follows?.pins || []).filter((id) => leagueOf(id)?.kind === "EVENT");
}

function side(entry) {
  const team = entry?.team || {};
  return {
    name: team.name || "",
    abbr: team.abbr || "",
    logo: team.logo || "",
    color: team.color || "#2d2d2d"
  };
}

export function calendarGames(events, follows, now = Date.now()) {
  const eventLeagues = new Set(followedEventLeagues(follows));
  return (events || [])
    .filter(
      (ev) =>
        ev.startMs > now - BACK_MS &&
        ev.startMs < now + AHEAD_MS &&
        (eventLeagues.has(ev.leagueId) ||
          [ev.away, ev.home].some((s) => s?.team && followsTeam(follows, ev.leagueId, s.team.id)))
    )
    .map((ev) => {
      const league = leagueOf(ev.leagueId);
      const sides = orderedSides(ev);
      return {
        kind: "game",
        contentId: `game:${ev.id}`,
        videoId: "",
        eventId: ev.id,
        name: ev.title,
        league: league?.name || "",
        subtitle: ev.subtitle || "",
        sides: sides.length === 2 ? sides.map(side) : [],
        leagueLogo: ev.leagueLogo || "",
        hasTime: ev.hasTime !== false,
        live: ev.state === "LIVE",
        off: ev.state === "OFF",
        hasAired: ev.state === "POST" || (ev.state !== "LIVE" && ev.startMs < now - 3 * 3600000),
        releaseTimestamp: ev.startMs,
        sortTimestamp: ev.startMs,
        date: localDateFromKey(localDateKey(new Date(ev.startMs)))
      };
    });
}

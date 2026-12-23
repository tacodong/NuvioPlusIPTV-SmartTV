// Sports (Nuvio + IPTV): the pieces My Sports draws (Android SportsMyTeams.kt
// RowCard / HeroCard / RowHeader, SportsUi.kt cornerStatus), and the things
// every My Sports module shares: the Sports screen's host while it's open,
// the games known (the screen's and the follow feeds'), opening a game.

import { Router } from "../../../navigation/routerState.js";
import { escapeHtml } from "../../home/homeUtils.js";
import {
  MONTHS,
  WEEKDAYS,
  bandColor,
  bandStyle,
  formatTime,
  matchCard,
  shortSportsChannel,
  teamColor,
  teamLogo
} from "../sportsParts.js";
import { homeFirst, leagueOf, orderedSides } from "../../../../livetv/sports/sportsCatalog.js";
import { SportsRepository, dayStart } from "../../../../livetv/sports/sportsRepository.js";
import { SportsMyFeed, mergeEvents } from "../../../../livetv/sports/sportsTeams.js";
import { hasScore } from "../../../../livetv/sports/sportsAlerts.js";
import { dayWordOffset } from "../../../../livetv/sports/sportsRows.js";

export const ICON_STAR =
  "M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24zM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4z";
export const ICON_EDIT =
  "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z";
export const ICON_GEAR =
  "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z";

export const MY_SPORTS = "mySports";

// ---- the Sports screen, while it's open ---------------------------------------

let lastHost = null;
// A game to open once Sports is on screen (a reminder's Open in Sports).
let pendingGame = null;

/** Every callback from the screen hands its host over; kept for timers and cards. */
export function keepHost(host) {
  if (host) lastHost = host;
  if (pendingGame && host && !host.isLeaving()) {
    const ev = pendingGame;
    pendingGame = null;
    // After the redraw that's going on now.
    setTimeout(() => {
      if (!host.isLeaving()) openGame(host, ev);
    }, 0);
  }
  return host;
}

/** Opens Sports on this game (from anywhere in the app). */
export function openInSports(ev) {
  const host = liveHost();
  if (host) {
    openGame(host, ev);
    return;
  }
  pendingGame = ev;
  Router.navigate("sports");
}

/** The Sports screen's host when Sports is the page on screen, else null. */
export function liveHost() {
  if (!lastHost || lastHost.isLeaving()) return null;
  try {
    if (Router.getCurrent && Router.getCurrent() !== "sports") return null;
  } catch (_) {
    return null;
  }
  return lastHost;
}

/** The page the top bar shows as picked (the screen keeps it to itself; read only). */
export function shownPageId() {
  const screen = Router.routes?.sports;
  if (!screen) return "";
  if (screen.view === "page") return screen.pageId || "";
  if (screen.view === "game" && screen.gameFrom?.view === "page") return screen.gameFrom.pageId;
  return "allEvents";
}

// ---- games ------------------------------------------------------------------------

/** Every game known: the Sports page's, then the follow feeds' (team seasons, your leagues). */
export function knownEvents(host) {
  const screen = host ? host.events() : SportsRepository.events();
  return mergeEvents(screen, SportsMyFeed.events());
}

/**
 * Opens a game's page. The page only knows the Sports page's games, so a game
 * found only through your teams' schedules waits for its day to load first.
 */
export function openGame(host, ev) {
  if (!host || !ev) return;
  const known = () => host.events().find((e) => e.id === ev.id);
  if (known()) {
    host.selectGame(known());
    return;
  }
  const offset = Math.round((dayStart(0, ev.startMs) - dayStart(0)) / 86400000);
  if (offset < -7 || offset > 7) {
    host.notice("Its page opens closer to the day.");
    return;
  }
  host.notice("Getting the game…");
  void SportsRepository.loadDays([offset]).then(() => {
    if (host.isLeaving()) return;
    const found = known();
    if (found) host.selectGame(found);
    else host.notice("Its league isn't on All Events. Turn it on in Edit League List to open it.");
  });
}

/** Hold OK: the game's best channel, else its page. */
export function watchGame(host, ev) {
  if (!host || !ev) return;
  const known = host.events().find((e) => e.id === ev.id);
  if (known) host.watchGame(known);
  else openGame(host, ev);
}

// ---- words --------------------------------------------------------------------------

/** "Today", "Tomorrow", "Yesterday", or "Sat 24 Oct". */
export function dayWord(ms, now) {
  const diff = dayWordOffset(ms, now);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  const d = new Date(ms);
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/** The clock when it's on, "Today 8:00 PM", "FT · Sat 17 Oct" (Android whenLabel). */
export function whenLabel(ev, now, hideScores) {
  if (ev.state === "LIVE") {
    return !hideScores && ev.status && hasScore(ev)
      ? ev.status
      : `Started ${formatTime(ev.startMs)}`;
  }
  if (ev.state === "POST") {
    const s = ev.status && ev.status.length <= 6 ? ev.status : "Final";
    return `${s} · ${dayWord(ev.startMs, now)}`;
  }
  if (ev.state === "OFF") return `${ev.status || "Postponed"} · ${dayWord(ev.startMs, now)}`;
  return dayWord(ev.startMs, now) + (ev.hasTime ? ` ${formatTime(ev.startMs)}` : "");
}

/** "Chelsea v Leeds United" (in the sport's order), or the event's own title. */
export function gameName(ev) {
  const sides = orderedSides(ev);
  if (sides.length !== 2) return ev.title || "";
  const sport = leagueOf(ev.leagueId)?.sport;
  return sides.map((s) => s.team.name).join(homeFirst(sport) ? " vs " : " at ");
}

/** The game's first channel: yours, else the network that has it. */
export function channelOf(ev, matches) {
  const ms = matches?.get(ev.id) || [];
  return ms[0]?.channel?.name || ev.broadcasts?.[0] || "";
}

// ---- cards ----------------------------------------------------------------------------

/** LIVE, TODAY or TOMORROW in a card's top corner. */
export function rowCard({
  ev,
  now,
  pos,
  focused,
  hideScores,
  channel,
  more,
  choice,
  playing,
  reminded,
  zone
}) {
  return matchCard({
    ev,
    now,
    pos,
    focused,
    hide: hideScores,
    channel,
    more,
    choice,
    playing,
    reminded,
    zone,
    extra: "mysports-match-card"
  });
}

export function heroCard({ ev, now, hideScores, channel, more, scoring }) {
  const league = leagueOf(ev.leagueId);
  const sides = orderedSides(ev);
  const colors =
    sides.length === 2
      ? sides.map(({ team }) => bandColor(teamColor(team)).join(","))
      : [bandColor(teamColor({ color: league?.color })).join(","), "22,22,22"];
  const score = hasScore(ev) && !hideScores && sides.length === 2;
  const status =
    ev.state === "LIVE"
      ? ["LIVE", ev.status && ev.status !== "LIVE" && ev.status].filter(Boolean).join(" · ")
      : whenLabel(ev, now, hideScores);
  return `<section class="mysports-hero" style="background:linear-gradient(117deg,rgb(${colors[0]}),rgba(0,0,0,.6) 50%,rgb(${colors[1]}))">
    ${sides.length === 2 ? `<div class="mysports-hero-teams">${teamLogo(sides[0].team, 100, "mysports-hero-logo")}<span class="mysports-hero-score">${score ? escapeHtml(`${sides[0].score} – ${sides[1].score}`) : "vs"}</span>${teamLogo(sides[1].team, 100, "mysports-hero-logo")}</div>` : ""}
    <div class="mysports-hero-content">
      <div class="mysports-hero-head"><span class="mysports-hero-label${ev.state === "LIVE" ? " is-live" : ""}">${escapeHtml(status)}</span>${league ? `<span class="mysports-hero-league mui-strong">${escapeHtml(league.name)}</span>` : ""}</div>
      <div class="mysports-hero-title mui-strong mui-ellipsis">${escapeHtml(gameName(ev))}</div>
      ${scoring ? `<div class="mysports-hero-note mui-ellipsis">${escapeHtml(scoring)}</div>` : ""}
      ${channel ? `<div class="mysports-hero-note mui-ellipsis">On ${escapeHtml(shortSportsChannel(channel))}${more > 0 ? ` · +${more} more` : ""}</div>` : ""}
    </div>
  </section>`;
}

export function resultLabel(ev, hide) {
  const { away, home } = ev;
  if (!away?.team || !home?.team) return "";
  const a = away.team.abbr || away.team.name;
  const h = home.team.abbr || home.team.name;
  return !hide && hasScore(ev) ? `${a} ${away.score} – ${home.score} ${h}` : `${a} – ${h}`;
}

export function rowHeader(row) {
  return `<div class="mysports-row-head"><span class="mysports-row-title mui-strong">${escapeHtml(row.kind === "UPCOMING" ? "Live and today" : row.title)}</span></div>`;
}

/** Two teams on their colours with the score (alerts, reminders, pinned scores). */
export function scoreBands(ev, showScore, className) {
  const sides = orderedSides(ev);
  if (sides.length !== 2) {
    return `<span class="${className}"><span class="${className}-band" style="${bandStyle({ color: leagueOf(ev.leagueId)?.color })}"><span class="${className}-name">${escapeHtml(ev.title || "")}</span></span></span>`;
  }
  const scores = sides.map((s) => parseFloat(s.score) || 0);
  const lead = Math.max(scores[0], scores[1]);
  const tied = sides[0].score === sides[1].score;
  return `<span class="${className}">${sides
    .map(
      (side, i) => `
      <span class="${className}-band${showScore && !tied && scores[i] < lead ? " is-dim" : ""}" style="${bandStyle(side.team)}">
        ${teamLogo(side.team, 40, `${className}-logo`)}
        <span class="${className}-name">${escapeHtml(side.team.name)}</span>
        ${showScore && side.score != null ? `<span class="${className}-score">${escapeHtml(side.score)}</span>` : ""}
      </span>`
    )
    .join("")}</span>`;
}

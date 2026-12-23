// Sports (Nuvio + IPTV): the pieces drawn over full-screen video and in
// Multiview (Android SportsGameStrip.kt StripGameCard / StripStreamCard,
// SportsHost.kt SportsScoreTag / SportsCornerCard, SportsPins.kt PinStrip,
// SportsGamePanel.kt GoalPopup). Sizes are Android's dp x 2 on 1920 x 1080.

import { escapeAttribute, escapeHtml } from "../../home/homeUtils.js";
import {
  leagueOf,
  orderedSides,
  sportOf,
  SPORTS
} from "../../../../livetv/sports/sportsCatalog.js";
import { hasScore, SURE_SCORE } from "../../../../livetv/sports/sportsLive.js";
import {
  bandColor,
  channelLogo,
  eventBand,
  leagueMark,
  statusColumn,
  teamBand,
  teamColor,
  teamLogo
} from "../sportsParts.js";

function sides2(ev) {
  const sides = orderedSides(ev);
  return sides.length === 2 ? sides : null;
}

function leadOf(sides) {
  const a = Number(sides[0].score) || 0;
  const b = Number(sides[1].score) || 0;
  return { lead: Math.max(a, b), tied: sides[0].score === sides[1].score };
}

function bandsOf(ev, showScore) {
  const sides = sides2(ev);
  if (!sides) return eventBand(ev, false);
  const { lead, tied } = leadOf(sides);
  return sides
    .map((side) =>
      teamBand(ev, side, showScore, showScore && !tied && (Number(side.score) || 0) < lead, false)
    )
    .join("");
}

/** Abbreviation chips with the score, each on its team colour (info bar tag and pins). */
function abbrScores(sides) {
  return sides
    .map(
      (s) =>
        `<span class="sports-ov-abbr" style="background:rgb(${bandColor(teamColor(s.team)).join(",")})"><b>${escapeHtml(
          s.team.abbr || s.team.name
        )}</b><span>${escapeHtml(s.score || "")}</span></span>`
    )
    .join(`<span class="sports-ov-abbr-gap"></span>`);
}

/** The card's state line (Android StripGameCard status). */
export function stripStatus(ev, hideScores) {
  if (ev.state === "LIVE") return !hideScores && hasScore(ev) ? ev.status || "Live" : "Live";
  if (ev.state === "PRE") return "Starting soon";
  if (ev.state === "POST") return hideScores ? "Ended" : ev.status || "Final";
  return ev.status || "Unavailable";
}

/**
 * A game in the strip (or Multiview's list): league on its top line (tinted
 * when the game plays in a pane, with its P1..P4 tags), the two teams, the
 * status and the channel it would play on.
 */
export function gameCard(game, opts) {
  const ev = game.event;
  const league = leagueOf(ev.leagueId);
  const paneIds = opts.paneChannelIds || [];
  const assigned = [];
  paneIds.forEach((id, pane) => {
    if (id && game.channels.some((m) => m.channel.id === id)) assigned.push(pane);
  });
  const match =
    game.channels.find((m) => m.channel.id === paneIds[opts.focusedPane || 0]) ||
    game.channels[0] ||
    null;
  const chosen = opts.selected || assigned.length > 0;
  const others = game.channels.length - 1;
  const tag = assigned.length
    ? assigned.map((p) => `P${p + 1}`).join(" · ")
    : ev.state === "LIVE"
      ? "LIVE"
      : "SOON";
  const sport = sportOf(ev.leagueId);
  return `
    <div class="sports-ov-game${chosen ? " is-chosen" : ""}${opts.focused ? " focused" : ""}${match ? "" : " is-off"}${opts.wide ? " is-wide" : ""}" data-zone="${escapeAttribute(opts.zone || "")}" data-pos="${opts.pos}">
      <div class="sports-ov-game-top">
        ${leagueMark(ev, "sports-ov-game-league")}
        <span class="sports-ov-game-leaguename">${escapeHtml(league?.short || SPORTS[sport]?.label || "")}</span>
        <span class="sports-ov-tag${assigned.length ? " is-pane" : ev.state === "LIVE" ? " is-live" : ""}">${escapeHtml(tag)}</span>
      </div>
      <div class="sports-ov-game-bands">${bandsOf(ev, hasScore(ev) && !opts.hideScores)}</div>
      <div class="sports-ov-game-foot">
        <span class="sports-ov-dim">${escapeHtml(stripStatus(ev, opts.hideScores))}</span>
        <span class="sports-ov-game-channel">
          <span class="sports-ov-game-chname${match ? "" : " is-dim"}">${escapeHtml(match ? match.channel.name : "No matched channel")}</span>
          ${others > 0 ? `<span class="sports-ov-tag">${others === 1 ? "+1 stream" : `+${others} streams`}</span>` : ""}
        </span>
      </div>
    </div>`;
}

/** One of a game's streams ("Other streams", Hold OK on a game). */
export function streamCard(game, match, opts) {
  const reason = match.how || "";
  const sure = match.score >= SURE_SCORE;
  const badge = opts.playing
    ? `<span class="sports-ov-tag is-pane">PLAYING</span>`
    : opts.best
      ? `<span class="sports-ov-tag">BEST MATCH</span>`
      : "";
  return `
    <div class="sports-ov-stream${opts.playing ? " is-chosen" : ""}${opts.focused ? " focused" : ""}" data-zone="${escapeAttribute(opts.zone || "")}" data-pos="${opts.pos}">
      <div class="sports-ov-stream-top">
        <span class="sports-ov-stream-logo">${channelLogo(match.channel)}</span>
        <span class="sports-ov-dim sports-ov-ellipsis">${escapeHtml(game.event.title)}</span>
        ${badge}
      </div>
      <div class="sports-ov-stream-name">${escapeHtml(match.channel.name)}</div>
      <div class="sports-ov-dim sports-ov-ellipsis">${escapeHtml(match.channel.group || "")}</div>
      <div class="sports-ov-dim sports-ov-ellipsis">${escapeHtml(!sure && reason ? `Guess: ${reason}` : reason)}</div>
    </div>`;
}

/** "CHI 24 | 17 DET · 3rd 4:12" next to the channel name on the info bar. */
export function scoreTag(ev) {
  const sides = sides2(ev);
  if (!sides) return "";
  return `<span class="sports-ov-scoretag">${abbrScores(sides)}${
    ev.status ? `<span class="sports-ov-scoretag-status">${escapeHtml(ev.status)}</span>` : ""
  }</span>`;
}

/** The game card in the top right while the controls are up (Android SportsCornerCard). */
export function cornerCard(ev, hideScores, now, hint) {
  return `
    <div class="sports-ov-corner${sides2(ev) ? "" : " is-event"}">
      <div class="sports-ov-corner-bands">${bandsOf(ev, hasScore(ev) && !hideScores)}</div>
      ${statusColumn(ev, hideScores, now)}
    </div>
    ${hint ? `<div class="sports-ov-hint">${hint}</div>` : ""}`;
}

/** A pinned game in the top left (Android PinStrip). */
export function pinStrip(ev) {
  const sides = sides2(ev);
  if (!sides) return "";
  const status = ev.state === "POST" ? "Final" : ev.status || "";
  return `<div class="sports-ov-pin"><div class="sports-ov-pin-row">${sides
    .map(
      (s) =>
        `<span class="sports-ov-pin-side" style="background:rgb(${bandColor(teamColor(s.team)).join(",")})"><b>${escapeHtml(
          s.team.abbr || s.team.name
        )}</b><span>${escapeHtml(s.score || "")}</span></span>`
    )
    .join(
      ""
    )}</div>${status ? `<div class="sports-ov-pin-status">${escapeHtml(status)}</div>` : ""}</div>`;
}

/** The game you're watching scored (Android GoalPopup). */
export function goalPopup(ev, team, heading) {
  const sides = sides2(ev);
  return `
    <div class="sports-ov-goal">
      <div class="sports-ov-goal-head">
        <span class="sports-ov-flash">${escapeHtml(heading)}</span>
        <span class="sports-ov-goal-status">${escapeHtml(ev.status || "")}</span>
      </div>
      ${sides ? `<div class="sports-ov-goal-bands">${bandsOf(ev, true)}</div>` : ""}
      <div class="sports-ov-goal-foot">OK · Game info</div>
    </div>`;
}

/** The two teams, the score and the clock (the game panel's header). */
export function panelHeader(ev, hideScores) {
  const sides = orderedSides(ev);
  const score =
    !hideScores && hasScore(ev) && sides.length === 2
      ? `${sides[0].score} – ${sides[1].score}`
      : "vs";
  const live =
    ev.state === "LIVE"
      ? `<span class="sports-badge is-live">${escapeHtml(["LIVE", hideScores ? "" : ev.status].filter(Boolean).join(" · "))}</span>`
      : "";
  if (sides.length !== 2)
    return `<div class="sports-ov-panel-head"><span class="sports-ov-panel-team mui-strong">${escapeHtml(ev.title)}</span><span class="sports-ov-flex"></span>${live}</div>`;
  const paints = sides.map(({ team }) =>
    bandColor(teamColor(team))
      .map((x) => Math.round(x * 0.5))
      .join(",")
  );
  return `
    <div class="sports-ov-panel-head" style="background:linear-gradient(90deg, rgb(${paints[0]}), #242424 50%, rgb(${paints[1]}))">
      ${teamLogo(sides[0].team, 60, "sports-ov-panel-logo")}
      <span class="sports-ov-panel-team mui-strong">${escapeHtml(sides[0].team.name)}</span>
      <span class="sports-ov-panel-center">${live}<span class="sports-ov-panel-score">${escapeHtml(score)}</span></span>
      <span class="sports-ov-panel-team mui-strong">${escapeHtml(sides[1].team.name)}</span>
      ${teamLogo(sides[1].team, 60, "sports-ov-panel-logo")}
    </div>`;
}

/** A small pill button (strip header, Multiview bar). */
export function chip(label, opts = {}) {
  return `<span class="sports-ov-chip${opts.selected ? " is-selected" : ""}${opts.disabled ? " is-disabled" : ""}${opts.focused ? " focused" : ""}" data-zone="${escapeAttribute(opts.zone || "")}" data-pos="${opts.pos}">${opts.icon ? `<span class="sports-ov-chip-icon">${escapeHtml(opts.icon)}</span>` : ""}${escapeHtml(label)}</span>`;
}

/** Colour-key dot for hints. */
export function keyDot(color) {
  return `<span class="sports-ov-key is-${color}"></span>`;
}

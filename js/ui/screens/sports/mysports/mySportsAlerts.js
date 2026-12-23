// Sports (Nuvio + IPTV): reminders, auto-switch, scoring alerts and pinned
// scoreboards wherever you are in the app (Android SportsHost.kt and
// SportsPins.kt). The TV app only runs while it's open, so they run while
// it's open:
//  - a reminder is the app's own dialog (NuvioDialog, on any screen) with
//    Watch on <channel>, Open in Sports and Dismiss; with Auto-switch, ten
//    seconds' warning a minute before the start, then the game;
//  - a scoring alert is a card in the top right corner for a few seconds
//    (never takes the highlight);
//  - pinned scores sit in the top left corner while the player is up.

import { Router } from "../../../navigation/routerState.js";
import { NuvioDialog } from "../../../components/nuvioDialog.js";
import { escapeHtml } from "../../home/homeUtils.js";
import { formatTime } from "../sportsParts.js";
import { leagueOf, orderedSides } from "../../../../livetv/sports/sportsCatalog.js";
import { SportsRepository } from "../../../../livetv/sports/sportsRepository.js";
import { SportsLive } from "../../../../livetv/sports/sportsLive.js";
import { SportsFollows } from "../../../../livetv/sports/sportsFollows.js";
import { SportsMyFeed, mergeEvents } from "../../../../livetv/sports/sportsTeams.js";
import {
  SWITCH_WARNING,
  alertGamesOn,
  dueReminder,
  hasScore,
  pinsToDrop,
  scoringAlerts,
  switchTime
} from "../../../../livetv/sports/sportsAlerts.js";
import {
  dropOldReminders,
  followsEmpty,
  sportsSetting,
  switchesFor
} from "../../../../livetv/sports/sportsFollowsModel.js";
import { gameName, liveHost, openInSports, scoreBands } from "./mySportsParts.js";

const REMINDER_TICK_MS = 15000;
const SCORE_TICK_MS = 45000;
const FEED_TICK_MS = 15 * 60 * 1000;
const ALERT_SHOW_MS = 7000;
const REMINDER_TIMEOUT_MS = 120000;
const SURE = 80;

const shown = new Set();
let reminder = null; // { dialog, ev }
let armed = null; // { ev, match, timer }
let countdown = null; // { dialog, ev, match, timer, left }
const alertQueue = [];
let alertShowing = null;
let snapshot = new Map();
const pinMarks = { over: new Map(), unseen: new Map() };

function on() {
  const settings = SportsRepository.settings();
  return sportsSetting(settings, "showInSidebar") !== false;
}

// The freshest copy of every game: the follow feeds' (kept up to date here), then the Sports page's.
function events() {
  return mergeEvents(SportsMyFeed.events(), SportsRepository.events());
}

// The channel to tune: the best match (a sure one for switching by itself).
function bestChannel(eventId, requireSure) {
  let list = [];
  try {
    list = SportsRepository.matches().get(eventId) || [];
  } catch (_) {
    list = [];
  }
  const best = list[0] || null;
  if (!best) return null;
  return requireSure && !(best.score >= SURE) ? null : best;
}

function play(channel) {
  const host = liveHost();
  if (host) {
    host.play(channel);
    return;
  }
  const params = SportsRepository.playbackParams(channel);
  if (params) Router.navigate("player", params);
}

function disarm() {
  if (armed) clearTimeout(armed.timer);
  armed = null;
}

function closeReminder() {
  if (!reminder) return;
  clearTimeout(reminder.timer);
  const dialog = reminder.dialog;
  reminder = null;
  dialog.destroy();
}

function closeCountdown() {
  if (!countdown) return;
  clearInterval(countdown.timer);
  const dialog = countdown.dialog;
  countdown = null;
  dialog.destroy();
}

function switchNow(ev, match) {
  disarm();
  closeCountdown();
  closeReminder();
  SportsFollows.dropReminder(ev.id);
  play(match.channel);
}

// The game's two bands (no score: it hasn't started) above the dialog's words.
function bandsNode(ev) {
  const node = document.createElement("div");
  node.className = "mysports-reminder-bands";
  node.innerHTML = scoreBands(ev, false, "mysports-mini");
  return node;
}

function detailLine(ev, heading, match) {
  const league = leagueOf(ev.leagueId);
  return [heading, league?.name, match?.channel?.name || ev.broadcasts?.[0]]
    .filter(Boolean)
    .join("  ·  ");
}

function showReminder(ev, heading) {
  const best = bestChannel(ev.id, false);
  const switching = armed && armed.ev.id === ev.id ? armed : null;
  const at = switching ? switchTime(ev.startMs, Date.now()) : null;
  const buttons = [];
  if (best) {
    buttons.push({
      key: "watch",
      label: `Watch on ${best.channel.name}${switching ? " now" : ""}`,
      onAction: () => switchNow(ev, best)
    });
  }
  if (switching) {
    buttons.push({
      key: "noswitch",
      label: "Don't switch to it",
      onAction: () => {
        disarm();
        closeReminder();
        SportsFollows.dropReminder(ev.id);
      }
    });
  }
  buttons.push({
    key: "open",
    label: "Open in Sports",
    onAction: () => {
      disarm();
      closeReminder();
      SportsFollows.dropReminder(ev.id);
      openInSports(ev);
    }
  });
  buttons.push({
    key: "dismiss",
    label: switching ? "Close (it still switches)" : "Dismiss",
    onAction: () => dismissReminder(ev)
  });
  const lines = [detailLine(ev, heading, best)];
  if (switching)
    lines.push(`Switches to ${switching.match.channel.name} by itself at ${formatTime(at)}.`);
  const dialog = new NuvioDialog({
    title: gameName(ev) || ev.title || "Game",
    subtitle: lines.join("\n"),
    panelClassName: "mysports-reminder",
    content: orderedSides(ev).length === 2 ? () => bandsNode(ev) : null,
    buttons,
    onDismiss: () => {
      // Back: as Dismiss (the dialog closes itself).
      if (!reminder) return;
      clearTimeout(reminder.timer);
      reminder = null;
      if (!armed || armed.ev.id !== ev.id) SportsFollows.dropReminder(ev.id);
    }
  });
  dialog.mount(document.body);
  reminder = { dialog, ev, timer: setTimeout(() => dismissReminder(ev), REMINDER_TIMEOUT_MS) };
}

function dismissReminder(ev) {
  closeReminder();
  // Still switching (closing the message doesn't cancel that): keep the reminder until then.
  if (!armed || armed.ev.id !== ev.id) SportsFollows.dropReminder(ev.id);
}

// Ten seconds before switching: Switch now, or Cancel.
function showCountdown(ev, match) {
  closeReminder();
  let left = Math.round(SWITCH_WARNING / 1000);
  const text = () => `SWITCHING IN ${left}  ·  ${match.channel.name}`;
  const dialog = new NuvioDialog({
    title: gameName(ev) || ev.title || "Game",
    subtitle: text(),
    panelClassName: "mysports-reminder",
    content: orderedSides(ev).length === 2 ? () => bandsNode(ev) : null,
    buttons: [
      { key: "switch", label: "Switch now", onAction: () => switchNow(ev, match) },
      {
        key: "cancel",
        label: "Cancel",
        onAction: () => {
          disarm();
          closeCountdown();
          SportsFollows.dropReminder(ev.id);
        }
      }
    ],
    onDismiss: () => {
      if (!countdown) return;
      clearInterval(countdown.timer);
      countdown = null;
      disarm();
      SportsFollows.dropReminder(ev.id);
    }
  });
  dialog.mount(document.body);
  countdown = {
    dialog,
    ev,
    match,
    timer: setInterval(() => {
      left -= 1;
      if (left <= 0) switchNow(ev, match);
      else dialog.setSubtitle(text());
    }, 1000)
  };
}

function arm(ev, match) {
  disarm();
  const at = switchTime(ev.startMs, Date.now());
  armed = {
    ev,
    match,
    timer: setTimeout(
      () => {
        if (armed?.ev.id === ev.id) showCountdown(ev, match);
      },
      Math.max(0, at - SWITCH_WARNING - Date.now())
    )
  };
}

function tickReminders() {
  if (!on()) return;
  const now = Date.now();
  const settings = SportsRepository.settings();
  let follows = SportsFollows.get();
  const kept = dropOldReminders(follows, now);
  if (kept !== follows) follows = SportsFollows.update(() => kept);
  if (reminder || countdown) return;
  const due = dueReminder({ events: events(), follows, settings, now, shown });
  if (!due) return;
  shown.add(due.event.id);
  // Switches by itself (this game's choice, or the setting) to a channel we're sure of.
  const sure = bestChannel(due.event.id, true);
  if (sure && switchesFor(follows, settings, due.event.id)) arm(due.event, sure);
  showReminder(due.event, due.heading);
}

// ---- scoring alerts ---------------------------------------------------------------------

function alertCard(alert) {
  const ev = alert.event;
  const sport = leagueOf(ev.leagueId)?.sport;
  const badge = alert.final
    ? sport === "FOOTBALL" || sport === "HANDBALL"
      ? "FULL TIME"
      : "FINAL"
    : `${String(alert.team?.name || "").toUpperCase()} SCORE!`;
  return `
    <div class="mysports-alert-head">
      <span class="mysports-alert-badge${alert.final ? " is-final" : ""}">${escapeHtml(badge)}</span>
      ${!alert.final && ev.status ? `<span class="mysports-alert-status">${escapeHtml(ev.status)}</span>` : ""}
    </div>
    ${scoreBands(ev, true, "mysports-mini")}`;
}

function nextAlert() {
  const node = document.getElementById("sports-score-alert");
  if (alertShowing) return;
  const playing = SportsLive.watching || liveHost()?.playing()?.eventId;
  let alert = alertQueue.shift();
  while (alert && alert.event.id === playing) alert = alertQueue.shift();
  if (!alert) {
    if (node) node.classList.remove("is-visible");
    return;
  }
  if (SportsRepository.settings().hideScores) {
    alertQueue.length = 0;
    return;
  }
  let card = node;
  if (!card) {
    card = document.createElement("div");
    card.id = "sports-score-alert";
    card.className = "mysports-alert";
    card.setAttribute("role", "status");
    document.body.appendChild(card);
  }
  card.innerHTML = alertCard(alert);
  card.classList.add("is-visible");
  alertShowing = alert;
  setTimeout(() => {
    alertShowing = null;
    nextAlert();
  }, ALERT_SHOW_MS);
}

async function tickScores() {
  if (!on()) return;
  const now = Date.now();
  const settings = SportsRepository.settings();
  const follows = SportsFollows.get();
  const pins = SportsFollows.pinnedScores();
  const watched = alertGamesOn({ events: events(), follows, settings, now });
  const ids = new Set(watched.map((ev) => ev.id).concat(pins));
  if (!ids.size) {
    snapshot = new Map();
    return;
  }
  const leagues = [];
  events().forEach((ev) => {
    if (ids.has(ev.id) && leagues.indexOf(ev.leagueId) === -1) leagues.push(ev.leagueId);
  });
  await SportsMyFeed.refreshToday(leagues);
  const after = events().filter((ev) => ids.has(ev.id));
  const found = scoringAlerts({
    before: Array.from(snapshot.values()),
    after,
    follows,
    settings
  });
  snapshot = new Map(after.map((ev) => [ev.id, ev]));
  if (!settings.hideScores && found.length) {
    found.forEach((alert) => {
      const playing = SportsLive.watching || liveHost()?.playing()?.eventId;
      if (alert.event.id !== playing && alertQueue.length < 8) alertQueue.push(alert);
    });
    nextAlert();
  }
  drawPins();
}

// ---- pinned scoreboards ------------------------------------------------------------------

function pinStrip(ev) {
  const sides = orderedSides(ev);
  if (sides.length !== 2) return "";
  const status = ev.state === "POST" ? "Final" : ev.status || "";
  return `
    <div class="mysports-pin">
      <div class="mysports-pin-sides">${sides
        .map((s) => {
          const c = s.team.color || "#3a4150";
          return `<span class="mysports-pin-side" style="background:${escapeHtml(c)}"><span class="mysports-pin-abbr">${escapeHtml(s.team.abbr || s.team.name)}</span><span class="mysports-pin-score">${escapeHtml(s.score || "")}</span></span>`;
        })
        .join("")}</div>
      ${status ? `<div class="mysports-pin-status">${escapeHtml(status)}</div>` : ""}
    </div>`;
}

// While the player is up (Live TV or a film), as Android shows them.
function drawPins() {
  if (typeof document === "undefined") return;
  const settings = SportsRepository.settings();
  const pins = SportsFollows.pinnedScores();
  let playing = false;
  try {
    playing = Router.getCurrent && Router.getCurrent() === "player";
  } catch (_) {
    playing = false;
  }
  const show =
    on() &&
    pins.length > 0 &&
    playing &&
    sportsSetting(settings, "pinnedScores") &&
    !settings.hideScores;
  let node = document.getElementById("sports-pinned-scores");
  if (!show) {
    if (node) node.classList.remove("is-visible");
    return;
  }
  const byId = new Map(events().map((ev) => [ev.id, ev]));
  const html = pins
    .map((id) => byId.get(id))
    .filter((ev) => ev && hasScore(ev))
    .map(pinStrip)
    .join("");
  if (!node) {
    node = document.createElement("div");
    node.id = "sports-pinned-scores";
    node.className = "mysports-pins";
    document.body.appendChild(node);
  }
  node.innerHTML = html;
  node.classList.toggle("is-visible", Boolean(html));
}

// A finished game goes after two minutes; one that vanished from the lists after ten.
function tidyPins() {
  const pins = SportsFollows.pinnedScores();
  if (!pins.length) return;
  SportsFollows.unpinScores(pinsToDrop(pins, events(), Date.now(), pinMarks));
}

// Your teams' games, kept in the background (as Android's updates), only when you follow something.
function tickFeeds() {
  if (!on()) return;
  const follows = SportsFollows.get();
  if (followsEmpty(follows) && !follows.reminders.length && !follows.alertGames.length) return;
  void SportsMyFeed.load(follows);
}

/** Games pinned from a channel (the player's hook would call this). */
export function pinnedScoreGames() {
  const byId = new Map(events().map((ev) => [ev.id, ev]));
  return SportsFollows.pinnedScores()
    .map((id) => byId.get(id))
    .filter(Boolean);
}

// Only in the app: a test's stand-in page has no elements, and the timers would keep it running.
if (
  typeof window !== "undefined" &&
  typeof document !== "undefined" &&
  typeof document.getElementById === "function"
) {
  setTimeout(() => {
    tickFeeds();
    tickReminders();
  }, 5000);
  setInterval(tickReminders, REMINDER_TICK_MS);
  setInterval(() => {
    tidyPins();
    drawPins();
  }, REMINDER_TICK_MS);
  setInterval(() => void tickScores(), SCORE_TICK_MS);
  setInterval(tickFeeds, FEED_TICK_MS);
  SportsFollows.subscribe(drawPins);
}

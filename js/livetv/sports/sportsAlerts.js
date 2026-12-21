// Sports (Nuvio + IPTV): when a reminder goes off and when a score is worth
// an alert, ported from the Android app (SportsHost.kt reminders,
// SportsRepository.kt noticeScoring, SportsPins.kt housekeeping). Pure
// functions: the app's timers and cards are in
// js/ui/screens/sports/mysports/mySportsAlerts.js.

import { leagueOf } from "./sportsCatalog.js";
import { followsTeam, sportsSetting } from "./sportsFollowsModel.js";

const MINUTE = 60000;
// A reminder still comes up this long after the start (you might have just turned the TV on).
export const REMIND_AFTER_START = 10 * MINUTE;
// Auto-switch: a minute before the start, after ten seconds' warning.
export const SWITCH_BEFORE = MINUTE;
export const SWITCH_WARNING = 10000;

function sidesOf(ev) {
  return [ev?.away, ev?.home].filter(Boolean);
}

/** Two sides with a score each, on or over (Android SportsEvent.hasScore). */
export function hasScore(ev) {
  const sides = sidesOf(ev);
  return (
    (ev?.state === "LIVE" || ev?.state === "POST") &&
    sides.length === 2 &&
    sides.every((side) => side.score != null && String(side.score).trim() !== "")
  );
}

function num(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : null;
}

/** "Starting now", "Starting in a minute", "Starting in 15 minutes". */
export function reminderHeading(startMs, now) {
  const mins = Math.floor((startMs - now) / MINUTE);
  if (mins <= 0) return "Starting now";
  if (mins === 1) return "Starting in a minute";
  return `Starting in ${mins} minutes`;
}

/**
 * The reminder due now, or null: a game you set one on, or (Remind Me About
 * My Teams) a game of a team you follow or an event league you follow, from
 * [remindMinutes] before its start to ten minutes after. [shown]: ids already
 * reminded this session. A reminder whose game isn't in the lists any more
 * still comes up at its time, from what was saved with it.
 */
export function dueReminder({ events, follows, settings, now, shown }) {
  const lead = Math.max(0, Number(sportsSetting(settings, "remindMinutes")) || 0) * MINUTE;
  const seen = shown || new Set();
  const byId = new Map(events.map((ev) => [ev.id, ev]));
  const manual = follows.reminders.map((r) => byId.get(r.eventId)).filter(Boolean);
  const auto = sportsSetting(settings, "remindMyTeams")
    ? events.filter(
        (ev) =>
          ev.state === "PRE" &&
          ev.hasTime &&
          (sidesOf(ev).some((side) => followsTeam(follows, ev.leagueId, side.team?.id)) ||
            (follows.pins.indexOf(ev.leagueId) !== -1 && leagueOf(ev.leagueId)?.kind === "EVENT"))
      )
    : [];
  const picked = new Set();
  const candidates = manual.concat(auto).filter((ev) => {
    if (picked.has(ev.id)) return false;
    picked.add(ev.id);
    return true;
  });
  let next =
    candidates.find(
      (ev) =>
        !seen.has(ev.id) &&
        ev.hasTime &&
        now >= ev.startMs - lead - 30000 &&
        now < ev.startMs + REMIND_AFTER_START
    ) || null;
  if (!next) {
    const r = follows.reminders.find(
      (item) =>
        !seen.has(item.eventId) &&
        !byId.has(item.eventId) &&
        now >= item.startMs - lead &&
        now < item.startMs + REMIND_AFTER_START
    );
    if (r) {
      next = {
        id: r.eventId,
        leagueId: "",
        startMs: r.startMs,
        hasTime: true,
        state: "PRE",
        title: r.title,
        away: null,
        home: null,
        broadcasts: []
      };
    }
  }
  if (!next) return null;
  return { event: next, heading: reminderHeading(next.startMs, now) };
}

/** When an auto-switch happens: a minute before the start, but never sooner than the warning. */
export function switchTime(startMs, now) {
  return Math.max(startMs - SWITCH_BEFORE, now + SWITCH_WARNING);
}

/**
 * Scoring alerts between two looks at the same games: a team you follow (with
 * Scoring Alerts on) or a game you asked alerts for scored, or its game just
 * finished. Returns [{ event, team, final }].
 */
export function scoringAlerts({ before, after, follows, settings }) {
  const alerts = Boolean(sportsSetting(settings, "scoringAlerts"));
  const picked = new Set(follows.alertGames.map((g) => g.eventId));
  if (!alerts && !picked.size) return [];
  const old = new Map(before.map((ev) => [ev.id, ev]));
  const out = [];
  after.forEach((ev) => {
    const prev = old.get(ev.id);
    if (!prev) return;
    const chosen = picked.has(ev.id);
    const mine = (teamId) => alerts && followsTeam(follows, ev.leagueId, teamId);
    // Full time: once, as the game goes from live to finished.
    if (ev.state === "POST" && prev.state === "LIVE") {
      if (hasScore(ev) && (chosen || sidesOf(ev).some((s) => mine(s.team?.id)))) {
        const side = sidesOf(ev).find((s) => mine(s.team?.id)) || sidesOf(ev)[0];
        if (side) out.push({ event: ev, team: side.team, final: true });
      }
      return;
    }
    if (ev.state !== "LIVE" || !hasScore(ev) || !hasScore(prev)) return;
    sidesOf(ev).forEach((side) => {
      if (!chosen && !mine(side.team?.id)) return;
      const was = sidesOf(prev).find((s) => String(s.team?.id) === String(side.team?.id));
      const a = num(was?.score);
      const b = num(side.score);
      if (a != null && b != null && b > a) out.push({ event: ev, team: side.team, final: false });
    });
  });
  return out;
}

/** Games that matter for alerts right now: your teams' or picked games, near or on. */
export function alertGamesOn({ events, follows, settings, now }) {
  const alerts = Boolean(sportsSetting(settings, "scoringAlerts")) && follows.teams.length > 0;
  const picked = new Set(follows.alertGames.map((g) => g.eventId));
  if (!alerts && !picked.size) return [];
  return events.filter(
    (ev) =>
      ev.hasTime &&
      ev.state !== "POST" &&
      ev.state !== "OFF" &&
      now >= ev.startMs - 5 * MINUTE &&
      now < ev.startMs + 6 * 60 * MINUTE &&
      (picked.has(ev.id) ||
        (alerts && sidesOf(ev).some((s) => followsTeam(follows, ev.leagueId, s.team?.id))))
  );
}

/**
 * Pinned scores to take off: a finished game after two minutes, one that went
 * missing from the lists after ten. [marks]: { over: Map, unseen: Map } kept
 * between calls (when each was first seen finished or missing).
 */
export function pinsToDrop(pins, events, now, marks) {
  const byId = new Map(events.map((ev) => [ev.id, ev]));
  return pins.filter((id) => {
    const ev = byId.get(id);
    let since = null;
    if (!ev) {
      if (!marks.unseen.has(id)) marks.unseen.set(id, now);
      since = marks.unseen.get(id);
    } else if (ev.state !== "LIVE") {
      if (!marks.over.has(id)) marks.over.set(id, now);
      since = marks.over.get(id);
    } else {
      marks.over.delete(id);
      marks.unseen.delete(id);
    }
    return since != null && now - since > (ev ? 2 * MINUTE : 10 * MINUTE);
  });
}

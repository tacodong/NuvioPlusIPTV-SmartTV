// Sports (Nuvio + IPTV): what you follow and the games you asked about, as
// the Android app keeps them (SportsModels.kt SportsFollows / SportsSettings,
// SportsRepository.kt toggleTeam, togglePin, toggleReminder…). Plain data
// and pure functions only (no storage), so they can be tested; the stored
// copy is in sportsFollows.js.
//
// Follows (saved under Brian's field names):
//   teams:       [{ leagueId, teamId, name, abbr, color, logo }]
//   leagues:     whole leagues (the older way to follow one; read as pins)
//   pins:        league ids you follow (their row on My Sports, in follow order)
//   unpinned:    leagues taken off (not added back by themselves)
//   words:       names to look for in the guide ("Luke Littler")
//   reminders:   [{ eventId, title, startMs, autoSwitch? }]
//   order:       My Sports' row order ("t:" + team key, "l:" + league id, "w:" + name)
//   alertGames:  [{ eventId, leagueId, startMs }] single games with score alerts on
//   setUp:       true once something has been followed

import { leagueOf } from "./sportsCatalog.js";

const HOUR = 3600000;
// A single game's score alerts are kept this long after its start (Android ALERT_GAME_KEEP).
export const ALERT_GAME_KEEP = 12 * HOUR;
// A reminder is kept this long after its game started.
export const REMINDER_KEEP = 3 * HOUR;

// ---- Sports settings with Android's defaults (SportsSettings) -----------------

export const SPORTS_SETTINGS_DEFAULTS = {
  showInSidebar: true,
  region: "",
  hideScores: false,
  scoreDelaySeconds: 30,
  scoreOnInfoBar: true,
  cornerCard: true,
  pinnedScores: true,
  goalPopups: true,
  bestChannelFirst: true,
  includeHiddenGroups: false,
  remindMyTeams: true,
  remindMinutes: 15,
  autoSwitch: false,
  scoringAlerts: false,
  onlyOnMyChannels: false,
  videoWindow: true,
  showHighlights: true,
  showCondensed: true
};

// Score Delay's choices in seconds (SportsScoreDelay.CHOICES) and Remind Me's in minutes.
export const SCORE_DELAY_CHOICES = [0, 15, 30, 60, 120, 180, 300];
export const REMIND_CHOICES = [0, 5, 10, 15, 30, 60];

export function scoreDelayLabel(seconds) {
  if (seconds <= 0) return "Off";
  if (seconds < 60) return `${seconds} seconds`;
  if (seconds === 60) return "1 minute";
  return `${Math.round(seconds / 60)} minutes`;
}

export function remindLabel(minutes) {
  return minutes <= 0 ? "When it starts" : `${minutes} minutes before`;
}

// A setting as saved, else Android's default.
export function sportsSetting(settings, name) {
  const value = settings ? settings[name] : undefined;
  return value === undefined || value === null ? SPORTS_SETTINGS_DEFAULTS[name] : value;
}

// Every setting with its default filled in.
export function withSportsDefaults(settings) {
  const out = {};
  Object.keys(SPORTS_SETTINGS_DEFAULTS).forEach((name) => {
    out[name] = sportsSetting(settings, name);
  });
  Object.keys(settings || {}).forEach((name) => {
    if (out[name] === undefined) out[name] = settings[name];
  });
  return out;
}

// ---- follows ------------------------------------------------------------------

function strings(list) {
  return Array.isArray(list) ? list.filter((s) => typeof s === "string" && s.trim()) : [];
}

function unique(list) {
  const out = [];
  list.forEach((item) => {
    if (out.indexOf(item) === -1) out.push(item);
  });
  return out;
}

// A saved copy made safe to use (missing or odd fields dropped).
export function normalizeFollows(raw) {
  const o = raw && typeof raw === "object" ? raw : {};
  const teams = (Array.isArray(o.teams) ? o.teams : [])
    .filter((t) => t && t.leagueId && t.teamId)
    .map((t) => ({
      leagueId: String(t.leagueId),
      teamId: String(t.teamId),
      name: String(t.name || ""),
      abbr: String(t.abbr || ""),
      color: t.color || null,
      logo: t.logo || null
    }));
  const reminders = (Array.isArray(o.reminders) ? o.reminders : [])
    .filter((r) => r && r.eventId)
    .map((r) => {
      // autoSwitch: true/false is the game's own choice; null follows the setting.
      return {
        eventId: String(r.eventId),
        title: String(r.title || ""),
        startMs: Number(r.startMs) || 0,
        autoSwitch: typeof r.autoSwitch === "boolean" ? r.autoSwitch : null
      };
    });
  const alertGames = (Array.isArray(o.alertGames) ? o.alertGames : [])
    .filter((g) => g && g.eventId)
    .map((g) => ({
      eventId: String(g.eventId),
      leagueId: String(g.leagueId || ""),
      startMs: Number(g.startMs) || 0
    }));
  const unpinned = unique(strings(o.unpinned));
  const legacy = unique(strings(o.leagues)).filter((id) => unpinned.indexOf(id) === -1);
  return {
    teams,
    // Whole leagues (Android keeps the field; following a league is a pin now).
    leagues: legacy,
    // "Every game" leagues from before there was one Follow are followed leagues too.
    pins: unique(strings(o.pins).concat(legacy)),
    unpinned,
    words: strings(o.words),
    reminders,
    order: strings(o.order),
    alertGames,
    setUp: Boolean(o.setUp)
  };
}

export function emptyFollows() {
  return normalizeFollows({});
}

export function followsEmpty(f) {
  return !f.teams.length && !f.pins.length && !f.words.length;
}

/**
 * Leagues whose team ids are shared: ESPN's football (soccer) competitions all
 * use the same club and country ids, as do its rugby and lacrosse ones.
 */
export function teamFamily(leagueId) {
  const id = String(leagueId || "");
  if (id.indexOf("tsdb/") === 0) return "tsdb";
  if (id.indexOf("soccer/") === 0) return "soccer";
  if (id.indexOf("rugby/") === 0) return "rugby";
  if (id.indexOf("lacrosse/") === 0) return "lacrosse";
  return id;
}

export function teamKey(t) {
  return `${t.leagueId}:${t.teamId}`;
}

/** The followed team this one is (in its league, or any competition of its family). */
export function followedTeam(f, leagueId, teamId) {
  if (teamId == null) return null;
  const family = teamFamily(leagueId);
  return (
    f.teams.find(
      (t) =>
        t.teamId === String(teamId) &&
        (t.leagueId === leagueId || teamFamily(t.leagueId) === family)
    ) || null
  );
}

export function followsTeam(f, leagueId, teamId) {
  return Boolean(followedTeam(f, leagueId, teamId));
}

/** A league you follow (its row on My Sports). */
export function followsLeague(f, leagueId) {
  return f.pins.indexOf(leagueId) !== -1 || f.leagues.indexOf(leagueId) !== -1;
}

function sidesOf(ev) {
  return [ev?.away, ev?.home].filter(Boolean);
}

/** A followed team plays, a followed event league, or a reminder you set (Android isMine). */
export function isMine(ev, f) {
  if (!ev) return false;
  const league = leagueOf(ev.leagueId);
  return (
    (f.pins.indexOf(ev.leagueId) !== -1 && league?.kind === "EVENT") ||
    sidesOf(ev).some((side) => followsTeam(f, ev.leagueId, side.team?.id)) ||
    f.reminders.some((r) => r.eventId === ev.id)
  );
}

export function toggleTeam(f, team) {
  const had = followedTeam(f, team.leagueId, team.id);
  if (had) return { ...f, teams: f.teams.filter((t) => t !== had) };
  // Just the team (following its league is a separate choice).
  return {
    ...f,
    teams: f.teams.concat({
      leagueId: team.leagueId,
      teamId: String(team.id),
      name: team.name || "",
      abbr: team.abbr || "",
      color: team.color || null,
      logo: team.logo || null
    }),
    setUp: true
  };
}

export function removeTeam(f, key) {
  return { ...f, teams: f.teams.filter((t) => teamKey(t) !== key) };
}

/** A league followed (its row on My Sports) or not. */
export function togglePin(f, leagueId) {
  if (f.pins.indexOf(leagueId) !== -1) {
    return {
      ...f,
      pins: f.pins.filter((id) => id !== leagueId),
      leagues: f.leagues.filter((id) => id !== leagueId),
      unpinned: unique(f.unpinned.concat(leagueId))
    };
  }
  return {
    ...f,
    pins: f.pins.concat(leagueId),
    unpinned: f.unpinned.filter((id) => id !== leagueId),
    setUp: true
  };
}

/** Follows (or stops following) all of [ids] at once: a whole sport's leagues. */
export function setPins(f, ids, on) {
  if (on) {
    return {
      ...f,
      pins: f.pins.concat(ids.filter((id) => f.pins.indexOf(id) === -1)),
      unpinned: f.unpinned.filter((id) => ids.indexOf(id) === -1),
      setUp: true
    };
  }
  return {
    ...f,
    pins: f.pins.filter((id) => ids.indexOf(id) === -1),
    leagues: f.leagues.filter((id) => ids.indexOf(id) === -1),
    unpinned: unique(f.unpinned.concat(ids))
  };
}

export function addWord(f, word) {
  const w = String(word || "").trim();
  if (w.length < 3) return f;
  if (f.words.some((x) => x.toLowerCase() === w.toLowerCase())) return f;
  return { ...f, words: f.words.concat(w), setUp: true };
}

export function removeWord(f, word) {
  const w = String(word || "").toLowerCase();
  return { ...f, words: f.words.filter((x) => x.toLowerCase() !== w) };
}

export function reminderFor(f, eventId) {
  return f.reminders.find((r) => r.eventId === eventId) || null;
}

export function toggleReminder(f, ev, now) {
  if (reminderFor(f, ev.id)) {
    return { ...f, reminders: f.reminders.filter((r) => r.eventId !== ev.id) };
  }
  return {
    ...f,
    reminders: f.reminders
      .filter((r) => r.startMs > now - REMINDER_KEEP)
      .concat({ eventId: ev.id, title: ev.title || "", startMs: ev.startMs, autoSwitch: null })
  };
}

/** This game's reminder switches to it by itself, or asks (sets a reminder if there wasn't one). */
export function setAutoSwitch(f, ev, on) {
  if (reminderFor(f, ev.id)) {
    return {
      ...f,
      reminders: f.reminders.map((r) => (r.eventId === ev.id ? { ...r, autoSwitch: on } : r))
    };
  }
  return {
    ...f,
    reminders: f.reminders.concat({
      eventId: ev.id,
      title: ev.title || "",
      startMs: ev.startMs,
      autoSwitch: on
    })
  };
}

/** Whether the game's reminder switches by itself: its own choice, else the setting. */
export function switchesFor(f, settings, eventId) {
  const r = reminderFor(f, eventId);
  if (r && typeof r.autoSwitch === "boolean") return r.autoSwitch;
  return Boolean(sportsSetting(settings, "autoSwitch"));
}

export function dropReminder(f, eventId) {
  return { ...f, reminders: f.reminders.filter((r) => r.eventId !== eventId) };
}

export function dropOldReminders(f, now) {
  const kept = f.reminders.filter((r) => r.startMs >= now - REMINDER_KEEP);
  return kept.length === f.reminders.length ? f : { ...f, reminders: kept };
}

/** Score alerts for just this game (its scores and the final result). */
export function toggleGameAlerts(f, ev, now) {
  if (f.alertGames.some((g) => g.eventId === ev.id)) {
    return { ...f, alertGames: f.alertGames.filter((g) => g.eventId !== ev.id) };
  }
  return {
    ...f,
    alertGames: f.alertGames
      .filter((g) => g.startMs > now - ALERT_GAME_KEEP)
      .concat({ eventId: ev.id, leagueId: ev.leagueId, startMs: ev.startMs })
  };
}

/** This game's scores come as alerts already: a team you follow, with Scoring Alerts on. */
export function alertsFromFollows(f, settings, ev) {
  return (
    Boolean(sportsSetting(settings, "scoringAlerts")) &&
    sidesOf(ev).some((side) => followsTeam(f, ev.leagueId, side.team?.id))
  );
}

// ---- My Sports' rows ------------------------------------------------------------

/** The keys of My Sports' rows (not Live & Upcoming), in your order. */
export function rowKeys(f) {
  const all = [];
  const add = (k) => {
    if (all.indexOf(k) === -1) all.push(k);
  };
  f.teams.forEach((t) => add(`t:${teamKey(t)}`));
  f.pins.forEach((id) => add(`l:${id}`));
  f.words.forEach((w) => add(`w:${w}`));
  const placed = f.order.filter((k) => all.indexOf(k) !== -1);
  return placed.concat(all.filter((k) => placed.indexOf(k) === -1));
}

/** Moves a row of My Sports up (by -1) or down (+1). */
export function moveRow(f, key, by) {
  const keys = rowKeys(f);
  const i = keys.indexOf(key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= keys.length) return f;
  keys.splice(j, 0, keys.splice(i, 1)[0]);
  return { ...f, order: keys };
}

/** Sports you follow something in (a team or a league), in [order]. */
export function followedSports(f, order) {
  const out = [];
  f.teams
    .map((t) => t.leagueId)
    .concat(f.pins)
    .forEach((id) => {
      const sport = leagueOf(id)?.sport;
      if (sport && out.indexOf(sport) === -1) out.push(sport);
    });
  const rank = (s) => {
    const i = (order || []).indexOf(s);
    return i < 0 ? 99 : i;
  };
  return out.sort((a, b) => rank(a) - rank(b));
}

/** Only the follows in [sport] (the top bar's sport buttons). */
export function followsInSport(f, sport) {
  const of = (id) => leagueOf(id)?.sport === sport;
  return {
    ...f,
    teams: f.teams.filter((t) => of(t.leagueId)),
    pins: f.pins.filter(of),
    words: []
  };
}

// ---- pinned scores (Android SportsLive.pins: up to three, in memory only) ------

export const MAX_PINS = 3;

/** Pins or unpins the game; a fourth pin replaces the oldest. */
export function togglePinnedScore(pins, id) {
  if (pins.indexOf(id) !== -1) return pins.filter((p) => p !== id);
  return pins.concat(id).slice(-MAX_PINS);
}

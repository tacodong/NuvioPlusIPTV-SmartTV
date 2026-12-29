import test from "node:test";
import assert from "node:assert/strict";
import {
  SPORTS_SETTINGS_DEFAULTS,
  alertsFromFollows,
  dropOldReminders,
  emptyFollows,
  followedSports,
  followsLeague,
  followsTeam,
  isMine,
  moveRow,
  normalizeFollows,
  remindLabel,
  rowKeys,
  scoreDelayLabel,
  setAutoSwitch,
  setPins,
  sportsSetting,
  switchesFor,
  toggleGameAlerts,
  togglePin,
  toggleReminder,
  toggleTeam
} from "./sportsFollowsModel.js";
import { togglePin as toggleScorePin } from "./sportsLive.js";
import { buildMySports, timeline } from "./sportsRows.js";
import {
  alertGamesOn,
  dueReminder,
  hasScore,
  pinsToDrop,
  reminderHeading,
  scoringAlerts,
  switchTime
} from "./sportsAlerts.js";
import { matchTeams, mergeEvents } from "./sportsTeams.js";

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 21, 22, 0, 0);

const ARSENAL = {
  leagueId: "soccer/eng.1",
  id: "359",
  name: "Arsenal",
  abbr: "ARS",
  color: "#ef0107"
};
const CHELSEA = {
  leagueId: "soccer/eng.1",
  id: "363",
  name: "Chelsea",
  abbr: "CHE",
  color: "#034694"
};
const BEARS = { leagueId: "football/nfl", id: "3", name: "Bears", abbr: "CHI", color: "#0b162a" };
const PACKERS = {
  leagueId: "football/nfl",
  id: "9",
  name: "Packers",
  abbr: "GB",
  color: "#203731"
};

function game(id, leagueId, away, home, { start = NOW + HOUR, state = "PRE", a, h } = {}) {
  return {
    id,
    leagueId,
    startMs: start,
    hasTime: true,
    state,
    title: `${away.name} at ${home.name}`,
    away: { team: away, score: a == null ? null : String(a) },
    home: { team: home, score: h == null ? null : String(h) },
    broadcasts: []
  };
}

test("follows: the saved shape is normalized with Brian's fields", () => {
  const f = normalizeFollows({
    teams: [{ leagueId: "soccer/eng.1", teamId: 359, name: "Arsenal" }, { name: "no ids" }],
    leagues: ["football/nfl"],
    reminders: [{ eventId: "e1", startMs: "5" }],
    junk: true
  });
  assert.deepEqual(Object.keys(f).sort(), [
    "alertGames",
    "leagues",
    "order",
    "pins",
    "reminders",
    "setUp",
    "teams",
    "unpinned",
    "words"
  ]);
  assert.equal(f.teams.length, 1);
  assert.equal(f.teams[0].teamId, "359");
  assert.deepEqual(f.pins, ["football/nfl"]);
  assert.equal(f.reminders[0].autoSwitch, null);
  assert.equal(f.reminders[0].startMs, 5);
  assert.ok(followsLeague(f, "football/nfl"));
});

test("follows: a club followed in one competition is followed in all of them", () => {
  let f = toggleTeam(emptyFollows(), ARSENAL);
  assert.ok(f.setUp);
  assert.ok(followsTeam(f, "soccer/eng.1", "359"));
  assert.ok(followsTeam(f, "soccer/uefa.champions", "359"));
  assert.ok(!followsTeam(f, "football/nfl", "359"));
  f = toggleTeam(f, { ...ARSENAL, leagueId: "soccer/uefa.champions" });
  assert.equal(f.teams.length, 0);
});

test("follows: leagues, whole sports and row order", () => {
  let f = togglePin(emptyFollows(), "football/nfl");
  assert.ok(followsLeague(f, "football/nfl"));
  f = togglePin(f, "football/nfl");
  assert.ok(!followsLeague(f, "football/nfl"));
  assert.deepEqual(f.unpinned, ["football/nfl"]);
  f = setPins(f, ["soccer/eng.1", "soccer/esp.1"], true);
  assert.deepEqual(f.pins, ["soccer/eng.1", "soccer/esp.1"]);
  assert.deepEqual(f.unpinned, ["football/nfl"]);
  f = toggleTeam(f, BEARS);
  assert.deepEqual(rowKeys(f), ["t:football/nfl:3", "l:soccer/eng.1", "l:soccer/esp.1"]);
  f = moveRow(f, "l:soccer/esp.1", -1);
  assert.deepEqual(rowKeys(f), ["t:football/nfl:3", "l:soccer/esp.1", "l:soccer/eng.1"]);
  assert.equal(moveRow(f, "t:football/nfl:3", -1), f);
  assert.deepEqual(followedSports(f, ["FOOTBALL", "AMERICAN_FOOTBALL"]), [
    "FOOTBALL",
    "AMERICAN_FOOTBALL"
  ]);
  f = setPins(f, ["soccer/eng.1", "soccer/esp.1"], false);
  assert.deepEqual(f.pins, []);
});

test("reminders: set, auto-switch from the game or the setting, cancel, expire", () => {
  const ev = game("g1", "football/nfl", BEARS, PACKERS);
  let f = toggleReminder(emptyFollows(), ev, NOW);
  assert.equal(f.reminders.length, 1);
  assert.equal(switchesFor(f, {}, "g1"), false);
  assert.equal(switchesFor(f, { autoSwitch: true }, "g1"), true);
  f = setAutoSwitch(f, ev, false);
  assert.equal(switchesFor(f, { autoSwitch: true }, "g1"), false);
  assert.equal(dropOldReminders(f, NOW), f);
  assert.equal(dropOldReminders(f, NOW + 5 * HOUR).reminders.length, 0);
  f = toggleReminder(f, ev, NOW);
  assert.equal(f.reminders.length, 0);
  assert.ok(isMine(ev, toggleReminder(f, ev, NOW)));
});

test("settings: Brian's defaults and labels", () => {
  assert.equal(SPORTS_SETTINGS_DEFAULTS.scoreDelaySeconds, 30);
  assert.equal(sportsSetting({}, "remindMinutes"), 15);
  assert.equal(sportsSetting({ remindMinutes: 0 }, "remindMinutes"), 0);
  assert.equal(scoreDelayLabel(0), "Off");
  assert.equal(scoreDelayLabel(30), "30 seconds");
  assert.equal(scoreDelayLabel(60), "1 minute");
  assert.equal(scoreDelayLabel(180), "3 minutes");
  assert.equal(remindLabel(0), "When it starts");
  assert.equal(remindLabel(15), "15 minutes before");
});

test("My Sports: Live & Upcoming first, then rows in your order", () => {
  let f = toggleTeam(emptyFollows(), BEARS);
  f = toggleTeam(f, ARSENAL);
  f = togglePin(f, "football/nfl");
  f = moveRow(f, "l:football/nfl", -2);
  const events = [
    game("nfl1", "football/nfl", BEARS, PACKERS, {
      start: NOW - 30 * MIN,
      state: "LIVE",
      a: 7,
      h: 3
    }),
    game("nfl0", "football/nfl", PACKERS, BEARS, {
      start: NOW - 7 * DAY,
      state: "POST",
      a: 10,
      h: 24
    }),
    game("epl1", "soccer/eng.1", CHELSEA, ARSENAL, { start: NOW + DAY }),
    game("ucl1", "soccer/uefa.champions", ARSENAL, CHELSEA, { start: NOW + 2 * DAY })
  ];
  const { heroes, rows } = buildMySports({ events, follows: f, now: NOW });
  assert.deepEqual(
    rows.map((r) => r.key),
    ["up", "l:football/nfl", "t:football/nfl:3", "t:soccer/eng.1:359"]
  );
  assert.deepEqual(
    rows[0].events.map((e) => e.id),
    ["nfl1", "epl1", "ucl1"]
  );
  assert.deepEqual(
    heroes.map((e) => e.id),
    ["nfl1", "epl1", "ucl1"]
  );
  // Arsenal's row has its Champions League game too.
  assert.deepEqual(
    rows[3].events.map((e) => e.id),
    ["epl1", "ucl1"]
  );
  // The Bears' row starts at what's on, after the last result.
  assert.equal(rows[2].startIndex, 1);
  const football = buildMySports({ events, follows: f, now: NOW, sport: "FOOTBALL" });
  assert.deepEqual(
    football.rows.map((r) => r.key),
    ["up", "t:soccer/eng.1:359"]
  );
});

test("timeline: the last results, then the rest", () => {
  const games = [1, 2, 3, 4, 5, 6, 7].map((i) =>
    game(`p${i}`, "football/nfl", BEARS, PACKERS, { start: NOW - i * DAY, state: "POST" })
  );
  games.push(game("next", "football/nfl", BEARS, PACKERS, { start: NOW + DAY }));
  const row = timeline("k", "t", "TEAM", games, NOW);
  assert.equal(row.events.length, 6);
  assert.equal(row.events[5].id, "next");
  assert.equal(row.startIndex, 5);
});

test("reminders come up before the start, and once", () => {
  const ev = game("g1", "football/nfl", BEARS, PACKERS, { start: NOW + 15 * MIN });
  const follows = toggleTeam(emptyFollows(), BEARS);
  const due = dueReminder({ events: [ev], follows, settings: {}, now: NOW, shown: new Set() });
  assert.equal(due.event.id, "g1");
  assert.equal(due.heading, "Starting in 15 minutes");
  assert.equal(
    dueReminder({ events: [ev], follows, settings: {}, now: NOW, shown: new Set(["g1"]) }),
    null
  );
  assert.equal(
    dueReminder({
      events: [ev],
      follows,
      settings: { remindMyTeams: false },
      now: NOW,
      shown: new Set()
    }),
    null
  );
  assert.equal(
    dueReminder({ events: [ev], follows, settings: {}, now: NOW - 10 * MIN, shown: new Set() }),
    null
  );
  // A reminder whose game left the lists still comes up from what was saved.
  const set = toggleReminder(emptyFollows(), ev, NOW);
  const lost = dueReminder({ events: [], follows: set, settings: {}, now: NOW, shown: new Set() });
  assert.equal(lost.event.id, "g1");
  assert.equal(lost.event.title, ev.title);
  assert.equal(reminderHeading(NOW + 30000, NOW), "Starting now");
  assert.equal(reminderHeading(NOW + 90000, NOW), "Starting in a minute");
  assert.equal(switchTime(NOW + HOUR, NOW), NOW + HOUR - MIN);
  assert.equal(switchTime(NOW + 30000, NOW), NOW + 10000);
});

test("scoring alerts: your team scores, a picked game, full time", () => {
  const before = game("g1", "football/nfl", BEARS, PACKERS, { state: "LIVE", a: 0, h: 0 });
  const after = game("g1", "football/nfl", BEARS, PACKERS, { state: "LIVE", a: 7, h: 3 });
  const follows = toggleTeam(emptyFollows(), BEARS);
  assert.deepEqual(scoringAlerts({ before: [before], after: [after], follows, settings: {} }), []);
  const mine = scoringAlerts({
    before: [before],
    after: [after],
    follows,
    settings: { scoringAlerts: true }
  });
  assert.equal(mine.length, 1);
  assert.equal(mine[0].team.name, "Bears");
  const picked = toggleGameAlerts(emptyFollows(), after, NOW);
  assert.equal(
    scoringAlerts({ before: [before], after: [after], follows: picked, settings: {} }).length,
    2
  );
  const over = { ...after, state: "POST" };
  const final = scoringAlerts({ before: [after], after: [over], follows: picked, settings: {} });
  assert.equal(final.length, 1);
  assert.equal(final[0].final, true);
  assert.ok(alertsFromFollows(follows, { scoringAlerts: true }, after));
  assert.ok(!alertsFromFollows(follows, {}, after));
  assert.deepEqual(
    alertGamesOn({
      events: [after],
      follows,
      settings: { scoringAlerts: true },
      now: NOW + HOUR
    }).map((e) => e.id),
    ["g1"]
  );
  assert.ok(hasScore(after));
  assert.ok(!hasScore(game("g2", "football/nfl", BEARS, PACKERS)));
});

test("pinned scores: three at most, finished ones go after two minutes", () => {
  let pins = [];
  ["a", "b", "c", "d"].forEach((id) => (pins = toggleScorePin(pins, id).pins));
  assert.deepEqual(pins, ["b", "c", "d"]);
  assert.deepEqual(toggleScorePin(pins, "c").pins, ["b", "d"]);
  const marks = { over: new Map(), unseen: new Map() };
  const live = game("b", "football/nfl", BEARS, PACKERS, { state: "LIVE", a: 1, h: 0 });
  const done = game("c", "football/nfl", BEARS, PACKERS, { state: "POST", a: 1, h: 0 });
  assert.deepEqual(pinsToDrop(pins, [live, done], NOW, marks), []);
  assert.deepEqual(pinsToDrop(pins, [live, done], NOW + 3 * MIN, marks), ["c"]);
  assert.deepEqual(pinsToDrop(pins, [live, done], NOW + 11 * MIN, marks), ["c", "d"]);
});

test("team search: names, places and abbreviations; a club once", () => {
  const teams = [
    { ...ARSENAL, fullName: "Arsenal", location: "London" },
    { ...ARSENAL, leagueId: "soccer/uefa.champions", fullName: "Arsenal", location: "London" },
    { ...CHELSEA, fullName: "Chelsea", location: "London" },
    { ...BEARS, fullName: "Chicago Bears", location: "Chicago" }
  ];
  assert.deepEqual(
    matchTeams(teams, "arsen").map((t) => t.leagueId),
    ["soccer/eng.1"]
  );
  assert.equal(matchTeams(teams, "london").length, 2);
  assert.equal(matchTeams(teams, "chi").length, 1);
  assert.equal(matchTeams(teams, "a").length, 0);
});

test("merging events: the first list's copy wins", () => {
  const a = game("x", "football/nfl", BEARS, PACKERS, { state: "LIVE", a: 7, h: 0 });
  const b = game("x", "football/nfl", BEARS, PACKERS, { state: "PRE" });
  const c = game("y", "football/nfl", BEARS, PACKERS);
  const merged = mergeEvents([a], [b, c]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((e) => e.id === "x").state, "LIVE");
});

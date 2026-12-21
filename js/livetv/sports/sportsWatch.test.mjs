import test from "node:test";
import assert from "node:assert/strict";

import {
  FILTER_ALL,
  FILTER_LIVE,
  STARTING_SOON_MS,
  channelIdFromParams,
  liveEvent,
  resolveMatch,
  watchFilters,
  watchGames,
  watchRows
} from "./sportsWatch.js";

const NOW = Date.UTC(2026, 11, 20, 18, 0, 0);
const SETTINGS = { region: "US" };

function ev(id, leagueId, state, startMs) {
  return {
    id,
    leagueId,
    state,
    startMs,
    hasTime: true,
    title: id,
    away: { team: { id: `${id}a`, name: `${id} away` }, score: state === "PRE" ? "" : "1" },
    home: { team: { id: `${id}h`, name: `${id} home` }, score: state === "PRE" ? "" : "0" }
  };
}

const live = ev("live1", "football/nfl", "LIVE", NOW - 3600000);
const soon = ev("soon1", "basketball/nba", "PRE", NOW + 10 * 60000);
const later = ev("later1", "basketball/nba", "PRE", NOW + 5 * 3600000);
const over = ev("over1", "football/nfl", "POST", NOW - 5 * 3600000);

function m(id, score) {
  return { channel: { id, name: id }, score, how: "test" };
}

const matches = new Map([
  ["live1", [m("c1", 95), m("c2", 70), m("c1", 60)]],
  ["soon1", [m("c3", 90)]]
]);

test("on now or about to start (Android SportsWatchPolicy.liveEvent)", () => {
  assert.equal(liveEvent(live, NOW), true);
  assert.equal(liveEvent(soon, NOW), true);
  assert.equal(liveEvent(later, NOW), false);
  assert.equal(liveEvent(over, NOW), false);
  assert.equal(liveEvent({ ...soon, startMs: NOW + STARTING_SOON_MS + 1 }, NOW), false);
});

test("games to watch: live first, each channel once", () => {
  const games = watchGames([soon, later, over, live], matches, SETTINGS, NOW);
  assert.deepEqual(
    games.map((g) => g.event.id),
    ["live1", "soon1"]
  );
  assert.deepEqual(
    games[0].channels.map((x) => x.channel.id),
    ["c1", "c2"]
  );
  assert.equal(watchGames([live], matches, { ...SETTINGS, showInSidebar: false }, NOW).length, 0);
});

test("rows follow All Events: Live Now, then Coming Up", () => {
  const rows = watchRows([soon, live], matches, SETTINGS, NOW, FILTER_ALL);
  assert.equal(rows[0].title, "Live Now");
  assert.equal(rows[0].games[0].event.id, "live1");
  assert.ok(rows.some((row) => row.games.some((g) => g.event.id === "soon1")));
  const onlyLive = watchRows([soon, live], matches, SETTINGS, NOW, FILTER_LIVE);
  assert.deepEqual(
    onlyLive.map((r) => r.key),
    ["live"]
  );
  const basketball = watchRows([soon, live], matches, SETTINGS, NOW, "sport:BASKETBALL");
  assert.ok(
    basketball.every((row) => row.games.every((g) => g.event.leagueId === "basketball/nba"))
  );
});

test("Multiview's chips: All Events, Live Now, then each sport", () => {
  const filters = watchFilters(watchGames([soon, live], matches, SETTINGS, NOW), SETTINGS);
  assert.deepEqual(
    filters.slice(0, 2).map((f) => f.label),
    ["All Events", "Live Now"]
  );
  assert.deepEqual(
    filters
      .slice(2)
      .map((f) => f.key)
      .sort(),
    ["sport:AMERICAN_FOOTBALL", "sport:BASKETBALL"]
  );
});

test("an explicit broadcast is never swapped for another", () => {
  const list = matches.get("live1");
  assert.equal(resolveMatch(list, null).channel.id, "c1");
  assert.equal(resolveMatch(list, "c2").channel.id, "c2");
  assert.equal(resolveMatch(list, "gone"), null);
});

test("the channel id comes from the player's item id", () => {
  assert.equal(channelIdFromParams({ itemId: "livetv:src-a-b:xt:123" }, "src-a-b"), "xt:123");
  assert.equal(channelIdFromParams({ itemId: "tt123" }, "src-a-b"), "");
  assert.equal(channelIdFromParams({ itemId: "livetv:src-a-b:xt:1" }, ""), "");
});

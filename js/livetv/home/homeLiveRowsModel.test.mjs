import assert from "node:assert/strict";
import { test } from "node:test";
import {
  WINDOW,
  channelPositions,
  isPlaceholder,
  nowAndNext,
  ownRowTitle,
  rowGames,
  rowHasLeague,
  shownPositions,
  windowStart
} from "./homeLiveRowsModel.js";

const t = (_, fallback, params = []) => fallback.replace("%s", () => params[0]);
const channels = [
  { id: "a", number: "7", group: "News" },
  { id: "b", number: "2", group: "Sports" },
  { id: "c", group: "News" },
  { id: "d", number: "10", group: "" },
  { id: "e", number: "1", group: "News" }
];
const row = (fields) => ({ kind: "channels", source: "favorites", sort: "yours", ...fields });
const lookup = (fields) => ({ isFavorite: () => false, isHidden: () => false, ...fields });

test("favorites, a group, a custom group and recents, without hidden channels", () => {
  const isFavorite = (channel) => "abe".includes(channel.id);
  const isHidden = (channel) => channel.id === "e";
  assert.deepEqual(channelPositions(row(), channels, lookup({ isFavorite, isHidden })), [0, 1]);
  assert.deepEqual(channelPositions(row({ source: "group:News" }), channels, lookup()), [0, 2, 4]);
  assert.deepEqual(channelPositions(row({ source: "group:Other" }), channels, lookup()), [3]);
  assert.deepEqual(
    channelPositions(row({ source: "group:mine" }), channels, lookup({ custom: ["e", "a"] })),
    [0, 4]
  );
  assert.deepEqual(
    channelPositions(
      row({ source: "recents" }),
      channels,
      lookup({ recentIds: ["d", "gone", "e", "a"], isHidden })
    ),
    [3, 0]
  );
});

test("by number, with channels without one last", () => {
  const all = lookup({ everything: true });
  assert.deepEqual(
    channelPositions(row({ source: "group:__all__", sort: "number" }), channels, all),
    [4, 1, 0, 3, 2]
  );
});

test("what's on now and next, and filler listings", () => {
  const list = [
    { start: 0, end: 10, title: "Old" },
    { start: 10, end: 20, title: "Now" },
    { start: 20, end: 30, title: "Then" }
  ];
  assert.equal(nowAndNext(list, 15).current.title, "Now");
  assert.equal(nowAndNext(list, 15).next.title, "Then");
  assert.equal(nowAndNext(list, 20).current.title, "Then");
  assert.deepEqual(nowAndNext(null, 1), { current: null, next: null });
  assert.equal(isPlaceholder({ title: "No Information" }), true);
  assert.equal(isPlaceholder({ title: "News" }), false);
  assert.equal(isPlaceholder(null), true);
});

test("hides channels with no listing and sorts by what ends first", () => {
  const guide = [
    [{ start: 0, end: 90, title: "Late" }],
    null,
    [{ start: 0, end: 50, title: "Soon" }],
    [{ start: 0, end: 60, title: "No information" }]
  ];
  const options = { programmesAt: (position) => guide[position], now: 10 };
  const base = [0, 1, 2, 3];
  assert.equal(shownPositions(row(), base, options), base);
  assert.deepEqual(shownPositions(row({ hidePlaceholders: true }), base, options), [0, 2]);
  assert.deepEqual(shownPositions(row({ sort: "ending" }), base, options), [2, 0, 1, 3]);
});

test("the window always has a neighbour on both sides of the highlight", () => {
  for (const total of [1, 23, 24, 25, 31, 100, 16000]) {
    const last = Math.min(total, 400);
    let start = 0;
    const walk = (index) => {
      start = windowStart(index, start, total);
      assert.ok(start >= 0 && start <= Math.max(0, total - WINDOW), `${total}/${index}`);
      assert.ok(index >= start && index < start + WINDOW);
      assert.ok(index === 0 || index > start, `left of ${index} of ${total}`);
      assert.ok(index === total - 1 || index + 1 < start + WINDOW);
      assert.equal(windowStart(index, start, total), start, "settled");
    };
    for (let index = 0; index < last; index += 1) walk(index);
    for (let index = last - 1; index >= 0; index -= 1) walk(index);
    assert.equal(start, 0);
  }
});

test("games on now come first, and coming ones fill an empty day", () => {
  const hour = 3600000;
  const now = 1000 * hour;
  const game = (id, state, startMs, leagueId = "x") => ({
    id,
    state,
    startMs,
    leagueId,
    hasTime: true
  });
  const isLive = (ev) => ev.state === "LIVE" || Math.abs(ev.startMs - now) < hour / 2;
  const events = [
    game("later", "PRE", now + 5 * hour),
    game("soon", "PRE", now + 60000),
    game("on", "LIVE", now - hour),
    game("on", "LIVE", now - hour),
    game("other", "LIVE", now, "y"),
    game("far", "PRE", now + 24 * 8 * hour)
  ];
  const ids = (list) => rowGames(list, new Set(["x"]), { isLive, now }).map((ev) => ev.id);
  assert.deepEqual(ids(events), ["on", "soon"]);
  assert.deepEqual(ids(events.filter((ev) => ev.id === "later" || ev.id === "far")), ["later"]);
  assert.deepEqual(ids([]), []);
});

test("a sports row is about everything, a sport or one league", () => {
  const league = { id: "football/nfl", sport: "AMERICAN_FOOTBALL" };
  assert.ok(rowHasLeague({ source: "" }, league));
  assert.ok(rowHasLeague({ source: "sport:AMERICAN_FOOTBALL" }, league));
  assert.ok(rowHasLeague({ source: "league:football/nfl" }, league));
  assert.ok(!rowHasLeague({ source: "league:football/college" }, league));
});

test("rows have a name of their own", () => {
  assert.equal(ownRowTitle(row(), t), "Favorite Channels");
  assert.equal(ownRowTitle(row({ source: "group:x", sourceName: "US$& News" }), t), "US$& News");
  assert.equal(
    ownRowTitle({ kind: "sports", source: "league:x", sourceName: "NFL $&" }, t),
    "Live Now: NFL $&"
  );
});

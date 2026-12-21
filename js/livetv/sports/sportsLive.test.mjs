import test from "node:test";
import assert from "node:assert/strict";

import {
  MAX_PINS,
  PIN_FINAL_MS,
  PIN_GONE_MS,
  goalHeading,
  goalPopupAllowed,
  liveGamesByChannel,
  pinsToDrop,
  scoreSnapshot,
  scoringSide,
  togglePin
} from "./sportsLive.js";

function team(id, name) {
  return { id, name, abbr: name.slice(0, 3).toUpperCase() };
}

function game(id, leagueId, state, away, home) {
  return {
    id,
    leagueId,
    state,
    title: `${away[0].name} v ${home[0].name}`,
    away: { team: away[0], score: away[1] },
    home: { team: home[0], score: home[1] }
  };
}

const ARS = team("ars", "Arsenal");
const CHE = team("che", "Chelsea");
const BEARS = team("chi", "Bears");
const LIONS = team("det", "Lions");

const football = game("g1", "soccer/eng.1", "LIVE", [ARS, "1"], [CHE, "0"]);
const nfl = game("g2", "football/nfl", "LIVE", [BEARS, "7"], [LIONS, "3"]);
const nba = game(
  "g3",
  "basketball/nba",
  "LIVE",
  [team("bos", "Celtics"), "50"],
  [team("nyk", "Knicks"), "48"]
);

function match(id, score) {
  return { channel: { id, name: id }, score, how: "test" };
}

test("a sure match is the game on the channel", () => {
  const matches = new Map([
    ["g1", [match("c1", 90)]],
    ["g2", [match("c1", 60)]]
  ]);
  const { cards, scores } = liveGamesByChannel([football, nfl], matches, null);
  assert.equal(cards.get("c1").id, "g1");
  assert.equal(scores.get("c1").id, "g1");
});

test("two likely games on one channel and nothing sure: no game", () => {
  const matches = new Map([
    ["g1", [match("c1", 60)]],
    ["g2", [match("c1", 60)]]
  ]);
  const { cards } = liveGamesByChannel([football, nfl], matches, null);
  assert.equal(cards.has("c1"), false);
});

test("the game you picked on a channel wins", () => {
  const matches = new Map([
    ["g1", [match("c1", 95)]],
    ["g2", [match("c1", 40)]]
  ]);
  const { cards } = liveGamesByChannel([football, nfl], matches, {
    channelId: "c1",
    eventId: "g2"
  });
  assert.equal(cards.get("c1").id, "g2");
});

test("games that aren't live don't show", () => {
  const done = { ...football, state: "POST" };
  const { cards } = liveGamesByChannel([done], new Map([["g1", [match("c1", 95)]]]), null);
  assert.equal(cards.size, 0);
});

test("a goal is the score going up on the same game", () => {
  const before = { eventId: "g1", scores: scoreSnapshot(football) };
  const after = { ...football, home: { team: CHE, score: "1" } };
  assert.equal(scoringSide(before, after).team.id, "che");
  assert.equal(scoringSide(before, football), null);
  assert.equal(scoringSide(null, after), null, "the first look at a game is no goal");
  assert.equal(scoringSide({ eventId: "other", scores: before.scores }, after), null);
});

test("goal pop-ups only for sports where a score is an event", () => {
  assert.equal(goalPopupAllowed(football, {}), true);
  assert.equal(goalPopupAllowed(nfl, {}), true);
  assert.equal(goalPopupAllowed(nba, {}), false);
  assert.equal(goalPopupAllowed(football, { goalPopups: false }), false);
  assert.equal(goalPopupAllowed(football, { hideScores: true }), false);
});

test("goal heading wording follows Android", () => {
  assert.equal(goalHeading(football, ARS), "GOAL · ARSENAL");
  assert.equal(goalHeading(nfl, BEARS), "BEARS SCORE!");
});

test("pins: three at most, the oldest goes", () => {
  let pins = [];
  ["a", "b", "c", "d"].forEach((id) => (pins = togglePin(pins, id).pins));
  assert.equal(pins.length, MAX_PINS);
  assert.deepEqual(pins, ["b", "c", "d"]);
  const off = togglePin(pins, "c");
  assert.equal(off.pinned, false);
  assert.deepEqual(off.pins, ["b", "d"]);
});

test("pins: a final shows two minutes, a vanished game ten", () => {
  const seen = {};
  const byId = new Map([["g1", { ...football, state: "POST" }]]);
  assert.deepEqual(pinsToDrop(["g1", "gone"], byId, 0, seen), []);
  assert.deepEqual(pinsToDrop(["g1", "gone"], byId, PIN_FINAL_MS + 1, seen), ["g1"]);
  assert.deepEqual(pinsToDrop(["gone"], byId, PIN_GONE_MS + 1, seen), ["gone"]);
});

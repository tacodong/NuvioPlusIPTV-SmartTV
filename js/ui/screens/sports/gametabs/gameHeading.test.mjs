import assert from "node:assert/strict";
import test from "node:test";
import { gameHeading, ordinal } from "./gameHeader.js";
import { infoHtml } from "./gamePanels.js";

const away = { team: { id: "a", name: "Away" }, score: "111", record: "4-3" };
const home = { team: { id: "b", name: "Home" }, score: "122", record: "6-1", home: true };
const game = {
  id: "test-game",
  leagueId: "nba",
  home,
  away,
  status: "Final/OT",
  state: "POST",
  venue: "Arena"
};

test("the compact and spoiler-safe headers reflect game state", () => {
  const shown = gameHeading(game, false, 0, true);
  assert.match(shown.score, /is-compact/);
  assert.match(shown.score, /111 – 122|122 – 111/);
  assert.match(shown.score, /FINAL\/OT/);
  const hidden = gameHeading(game, true, 0, false);
  assert.doesNotMatch(hidden.score, /111|122|FINAL\/OT|is-compact/);
  assert.match(hidden.score, />vs</);
  assert.equal(hidden.detail, "Arena");
  assert.deepEqual([1, 2, 3, 11, 12, 13, 21].map(ordinal), [
    "1st",
    "2nd",
    "3rd",
    "11th",
    "12th",
    "13th",
    "21st"
  ]);
});

test("info omits absent fields and preserves Android field order", () => {
  const html = infoHtml(
    { round: "Round 5", broadcasts: ["Station A"] },
    { venue: "<Ground>", referee: "Ref", tempF: 68 },
    { sport: "FOOTBALL", us: false }
  );
  assert.match(html, /Stadium.*&lt;Ground&gt;.*Referee.*Weather.*20°C.*On TV.*Round 5/);
  assert.doesNotMatch(html, /Kick-off|Attendance/);
});

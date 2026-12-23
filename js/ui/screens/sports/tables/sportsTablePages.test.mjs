import assert from "node:assert/strict";
import test from "node:test";
import { networkProgramme } from "./sportsLeagueNetworks.js";
import { standingsWindow } from "./sportsTables.js";
import { followingGridRows } from "../mysports/mySportsEditor.js";
import { emptyFollows } from "../../../../livetv/sports/sportsFollowsModel.js";
import {
  changeSportsSetting,
  gameAutoplay,
  gameAutoplayChecks,
  sportsSettingsRows
} from "../mysports/mySportsSettings.js";

test("standings render no more than twenty rows, including at either end", () => {
  assert.deepEqual(standingsWindow(0, 0), [0, 0]);
  assert.deepEqual(standingsWindow(8, 6), [0, 8]);
  assert.deepEqual(standingsWindow(500, 0), [0, 20]);
  assert.deepEqual(standingsWindow(500, 25), [19, 39]);
  assert.deepEqual(standingsWindow(500, 499), [480, 500]);
});

test("network guide selects the current show and earliest future show", () => {
  const early = { title: "Before", start: 0, end: 20 };
  const current = { title: "Now", start: 20, end: 40 };
  const next = { title: "Next", start: 40, end: 60 };
  const later = { title: "Later", start: 60, end: 80 };
  assert.deepEqual(networkProgramme([later, early, current, next], 20), { current, next });
  assert.deepEqual(networkProgramme([early], 20), { current: undefined, next: null });
});

test("following rows restart their columns at every section", () => {
  assert.deepEqual(followingGridRows([6, 3, 0, 5]), [
    [0, 4],
    [4, 2],
    [6, 3],
    [9, 4],
    [13, 1]
  ]);
});

test("Sports settings keep Android's section order and the existing card style key", () => {
  const rows = sportsSettingsRows({ settings: () => ({}) }, emptyFollows());
  assert.deepEqual(
    rows.filter((r) => r.kind === "heading").map((r) => r.title),
    ["Your Teams", "Watching", "Reminders", "Channels", "Replays & Highlights"]
  );
  const design = rows.find((r) => r.title === "Match Card Design");
  assert.equal(design.name, "cardStyle");
  assert.equal(design.label(undefined), "Gradient");
  assert.equal(design.label("split"), "Split");
});

test("autoplay defaults to off and three checks, and round-trips the saved Android keys", () => {
  const settings = {};
  const host = {
    settings: () => settings,
    render() {},
    repo: {
      updateSettings(patch) {
        Object.assign(settings, patch);
      }
    }
  };
  const find = (name) => sportsSettingsRows(host, emptyFollows()).find((r) => r.name === name);
  assert.equal(gameAutoplay(settings), "OFF");
  assert.equal(gameAutoplayChecks(settings), 3);
  assert.equal(find("gameAutoplayChecks"), undefined);
  changeSportsSetting(host, {}, find("gameAutoplay"), 1);
  assert.equal(gameAutoplay(settings), "IMMEDIATE");
  changeSportsSetting(host, {}, find("gameAutoplay"), 1);
  assert.equal(gameAutoplay(settings), "CHECK");
  changeSportsSetting(host, {}, find("gameAutoplayChecks"), 1);
  assert.equal(gameAutoplayChecks(settings), 4);
  assert.deepEqual(settings, { gameAutoplay: "CHECK", gameAutoplayChecks: 4 });
  assert.equal(gameAutoplay({ gameAutoplay: "invalid" }), "OFF");
  assert.equal(gameAutoplayChecks({ gameAutoplayChecks: 10 }), 3);
});

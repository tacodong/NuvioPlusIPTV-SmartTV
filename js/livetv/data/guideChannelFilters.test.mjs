import test from "node:test";
import assert from "node:assert/strict";
import {
  guideFeedLabel,
  matchesGuideLanguage,
  matchesGuideListings
} from "./guideChannelFilters.js";

test("numbered feeds put the matchup first and leave regular channel names alone", () => {
  assert.deepEqual(guideFeedLabel("NBA #12: Boston at LA (ESPN)"), [
    "Boston at LA",
    "ESPN · NBA #12"
  ]);
  assert.deepEqual(guideFeedLabel("News at 10:30"), ["News at 10:30", ""]);
  assert.deepEqual(guideFeedLabel("News Channel"), ["News Channel", ""]);
});

test("guide filters distinguish language labels, missing listings and unfetched feeds", () => {
  assert.equal(matchesGuideLanguage({ name: "English Football League" }, "en", false), false);
  assert.equal(matchesGuideLanguage({ name: "Sports [Español]" }, "es", false), true);
  assert.equal(matchesGuideLanguage({ name: "Sports", group: "Deportes" }, "es", false), true);
  assert.equal(matchesGuideLanguage({ name: "Sports" }, "en", true), true);
  assert.equal(matchesGuideListings([], 1, 1000), false);
  assert.equal(matchesGuideListings([], 2, 1000), true);
  assert.equal(matchesGuideListings(null, 1, 1000), true);
  assert.equal(matchesGuideListings([{ start: 1500, end: 2000 }], 1, 1000), true);
});

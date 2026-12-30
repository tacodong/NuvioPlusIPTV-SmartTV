import test from "node:test";
import assert from "node:assert/strict";
import { channelLogo, formatTime, matchBadge, matchCard } from "../sportsParts.js";
import { resultLabel } from "../mysports/mySportsParts.js";

const event = {
  id: "fixture",
  leagueId: "basketball/nba",
  state: "POST",
  startMs: new Date(2026, 10, 20, 19).getTime(),
  hasTime: true,
  away: { team: { name: "West", abbr: "W" }, score: "0" },
  home: { team: { name: "East", abbr: "E" }, score: "2" }
};

test("match badges prioritize playing, live, safe final scores, and start time", () => {
  const sides = [event.away, event.home];
  const options = { start: true };
  assert.equal(matchBadge(event, sides, options), "0 – 2");
  assert.equal(matchBadge(event, sides, { ...options, hide: true }), formatTime(event.startMs));
  assert.equal(matchBadge(event, [event.away, { score: "" }], options), formatTime(event.startMs));
  assert.equal(matchBadge({ ...event, state: "LIVE" }, sides, { hide: true }), "LIVE");
  assert.equal(matchBadge({ ...event, state: "LIVE" }, sides, { playing: true }), "PLAYING");
  assert.equal(matchBadge(event, sides, { hide: true, start: false }), "");
});

test("hidden results retain abbreviations and never include the scores", () => {
  assert.equal(resultLabel(event, true), "W – E");
  assert.equal(resultLabel(event, false), "W 0 – 2 E");
  assert.equal(resultLabel({ ...event, home: { ...event.home, score: null } }, false), "W – E");
});

test("match metadata keeps channel and extra-feed count separate and omits today's date", () => {
  const options = { ev: event, channel: "US: Local HD", more: 2, zone: "list", pos: 1 };
  const sameDay = matchCard({ ...options, now: event.startMs });
  assert.match(sameDay, /sports-match-channel">Local<\/span><span class="sports-match-more">\+2/);
  assert.doesNotMatch(sameDay, /sports-match-date/);
  assert.match(
    matchCard({ ...options, now: event.startMs + 86400000 }),
    /sports-match-date">Fri 20 Nov/
  );
});

test("a channel without a logo shows letters, never half an emoji", () => {
  const letters = (name) => channelLogo({ name }).replace(/<[^>]+>/g, "");
  assert.equal(letters("🌐 Sports · Channel not listed"), "SC");
  assert.equal(letters("US: Fox Sports"), "FS");
  assert.equal(letters("Éurosport 1"), "É1");
  assert.equal(letters("🌐"), "");
});

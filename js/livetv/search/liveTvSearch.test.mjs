import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_HITS,
  UPCOMING_WINDOW_MS,
  channelInitials,
  cleanChannelName,
  nameMatchTier,
  qualityRank,
  searchLiveTvChannels,
  startsInLabel
} from "./liveTvSearch.js";

// The Android app has no unit tests for LiveTvSearch.kt; these pin the rules
// ported from it (and the examples in its comments).

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 21, 18, 0);

function channel(id, name, extra = {}) {
  return { id, name, group: "G", ...extra };
}

function names(hits) {
  return hits.map((hit) => hit.channel.name);
}

test("cleanChannelName drops the region prefix and quality tags", () => {
  assert.equal(cleanChannelName("US: TNT HD"), "tnt");
  assert.equal(cleanChannelName("UK | TNT Sports 1"), "tnt sports 1");
  assert.equal(cleanChannelName("US: CNN HD"), "cnn");
  assert.equal(cleanChannelName("Sky-News_FHD backup"), "sky news");
  assert.equal(cleanChannelName("A: B | C 4K"), "c");
});

test("qualityRank orders 4K, FHD, HD, no tag, SD, then backups", () => {
  assert.equal(qualityRank("ESPN 4K"), 0);
  assert.equal(qualityRank("ESPN UHD"), 0);
  assert.equal(qualityRank("ESPN (2160p)"), 0);
  assert.equal(qualityRank("ESPN FHD"), 1);
  assert.equal(qualityRank("ESPN [1080p]"), 1);
  assert.equal(qualityRank("ESPN HD"), 2);
  assert.equal(qualityRank("ESPN HEVC"), 2);
  assert.equal(qualityRank("ESPN"), 3);
  assert.equal(qualityRank("ESPN SD"), 4);
  assert.equal(qualityRank("ESPN 4K backup"), 5);
  assert.equal(qualityRank("US|ESPN-backup"), 5);
});

test("nameMatchTier: exact, starts with, a word starts with, contains", () => {
  assert.equal(nameMatchTier("US: CNN HD", "cnn"), 0);
  assert.equal(nameMatchTier("UK | TNT Sports 1", "tnt"), 1);
  assert.equal(nameMatchTier("BBC News", "news"), 2);
  assert.equal(nameMatchTier("Newsmax", "ews"), 3);
  // Quality words typed in the search are dropped like the ones in names.
  assert.equal(nameMatchTier("US: TNT HD", "tnt hd"), 0);
  // A query of only quality words is kept as typed.
  assert.equal(nameMatchTier("HD Channel", "hd"), 3);
  assert.equal(nameMatchTier("Fox", "FOX"), 0);
});

test("channelInitials and startsInLabel match the Android card", () => {
  assert.equal(channelInitials("US: Fox News HD"), "FN");
  assert.equal(channelInitials("UK | bbc one"), "BO");
  assert.equal(channelInitials("(Test)"), "");
  assert.equal(startsInLabel(10 * 1000), "in 1 min");
  assert.equal(startsInLabel(25 * 60 * 1000), "in 25 min");
  assert.equal(startsInLabel(125 * 60 * 1000), "in 2h 5m");
  assert.equal(startsInLabel(3 * 24 * HOUR), "in 3 days");
});

test("queries under 2 characters (after trimming) find nothing", () => {
  const channels = [channel("1", "News")];
  assert.deepEqual(searchLiveTvChannels({ channels, query: "n" }), []);
  assert.deepEqual(searchLiveTvChannels({ channels, query: "  n  " }), []);
  assert.equal(searchLiveTvChannels({ channels, query: " ne " }).length, 1);
});

test("names match case-insensitively; numbers match exactly", () => {
  const channels = [
    channel("1", "CNN International", { number: "101" }),
    channel("2", "Sky News", { number: "1010" }),
    channel("3", "Cartoon", { number: 10 }),
    channel("4", "Weather")
  ];
  assert.deepEqual(names(searchLiveTvChannels({ channels, query: "NEWS" })), ["Sky News"]);
  assert.deepEqual(names(searchLiveTvChannels({ channels, query: "101" })), ["CNN International"]);
  assert.deepEqual(names(searchLiveTvChannels({ channels, query: "10" })), ["Cartoon"]);
});

test("ranks by match tier, then clean name, then quality, then playlist order", () => {
  const channels = [
    channel("1", "Newsmax"), // tier 1 "newsmax"
    channel("2", "UK: Sky News HD"), // tier 2
    channel("3", "US: NEWS backup"), // tier 0, backup
    channel("4", "Fox News"), // tier 2
    channel("5", "News 4K"), // tier 0, 4K
    channel("6", "News"), // tier 0, no tag
    channel("7", "Channel 5 newsroom"), // tier 2 (word starts with)
    channel("8", "Euronews"), // tier 3
    channel("9", "News FHD") // tier 0, FHD
  ];
  const hits = searchLiveTvChannels({ channels, query: "news" });
  assert.deepEqual(names(hits), [
    "News 4K",
    "News FHD",
    "News",
    "US: NEWS backup",
    "Newsmax",
    "Channel 5 newsroom",
    "Fox News",
    "UK: Sky News HD",
    "Euronews"
  ]);
  assert.ok(hits.every((hit) => hit.matchedProgramme === false));
});

test("a number match ranks with exact names", () => {
  const channels = [channel("1", "ABC 24"), channel("2", "Zed", { number: "24" })];
  assert.deepEqual(names(searchLiveTvChannels({ channels, query: "24" })), ["Zed", "ABC 24"]);
});

test("equal keys keep playlist order on large lists", () => {
  const channels = Array.from({ length: 40 }, (_, index) => channel(String(index), "News"));
  const hits = searchLiveTvChannels({ channels, query: "news" });
  assert.deepEqual(
    hits.map((hit) => hit.channel.id),
    channels.map((entry) => entry.id)
  );
});

test("name hits carry what's on now", () => {
  const onNow = { start: NOW - HOUR, end: NOW + HOUR, title: "Evening" };
  const later = { start: NOW + HOUR, end: NOW + 2 * HOUR, title: "Late" };
  const channels = [channel("1", "News One"), channel("2", "News Two")];
  const guide = new Map([["1", [onNow, later]]]);
  const hits = searchLiveTvChannels({
    channels,
    query: "news",
    now: NOW,
    programmesFor: (entry) => guide.get(entry.id) || null
  });
  assert.equal(hits[0].programme, onNow);
  assert.equal(hits[1].programme, null);
});

test("then channels with a matching programme now or within 24 hours", () => {
  const channels = [
    channel("1", "Sports 1"),
    channel("2", "BBC One"),
    channel("3", "ITV"),
    channel("4", "Channel 4"),
    channel("5", "World News"),
    channel("6", "Xtream not cached")
  ];
  const guide = new Map([
    ["1", [{ start: NOW - HOUR, end: NOW + HOUR, title: "Sports Tonight" }]],
    [
      "2",
      [
        { start: NOW - 2 * HOUR, end: NOW - HOUR, title: "Morning News" },
        { start: NOW + 22 * HOUR, end: NOW + 23 * HOUR, title: "Six O'Clock NEWS" }
      ]
    ],
    ["3", [{ start: NOW + UPCOMING_WINDOW_MS + 1, end: NOW + 25 * HOUR, title: "News at Ten" }]],
    ["4", [{ start: NOW - HOUR, end: NOW + HOUR, title: "Channel 4 News" }]],
    ["5", [{ start: NOW - HOUR, end: NOW + HOUR, title: "News Hour" }]]
  ]);
  const hits = searchLiveTvChannels({
    channels,
    query: "news",
    now: NOW,
    programmesFor: (entry) => guide.get(entry.id) || null
  });
  assert.deepEqual(names(hits), ["World News", "BBC One", "Channel 4"]);
  assert.equal(hits[0].matchedProgramme, false);
  assert.equal(hits[1].matchedProgramme, true);
  assert.equal(hits[1].programme.title, "Six O'Clock NEWS");
  assert.equal(hits[2].programme.title, "Channel 4 News");
});

test("stops at 200 hits", () => {
  const channels = Array.from({ length: 260 }, (_, index) =>
    channel(String(index), `News ${index}`)
  );
  const guide = { start: NOW, end: NOW + HOUR, title: "news" };
  channels.push(channel("x", "Other"));
  const hits = searchLiveTvChannels({
    channels,
    query: "news",
    now: NOW,
    programmesFor: () => [guide]
  });
  assert.equal(hits.length, MAX_HITS);
  assert.ok(hits.every((hit) => !hit.matchedProgramme));
});

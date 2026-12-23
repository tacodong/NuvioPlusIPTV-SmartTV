import assert from "node:assert/strict";
import test from "node:test";
import {
  feedQuality,
  matchingFeeds,
  nextFeedAfterFailure,
  stationIdentity
} from "./stationBackups.js";

function fixture(rows) {
  const feeds = rows.map(([id, name, tvgId, group], i) => ({
    source: { id },
    channel: { id: String(i), name, tvgId, group }
  }));
  const catalogs = feeds.map(({ source, channel }) => ({ source, channels: [channel] }));
  return { feeds, backups: (i) => matchingFeeds(feeds[i], catalogs) };
}

test("Android GuideStations: provider decorations match ESPN but not distinct airings or service variants", () => {
  const { feeds, backups } = fixture([
    ["a", "US| ESPN 1 HD (S)", "1861102", "|US| ✪ SLING SPORTS"],
    ["b", "US: ESPN HD", "ESPN.us"],
    ["a", "US| ESPN ᴴᴰ ²⁵ᶠᵖˢ", "ESPN.us"],
    ["c", "AT&T: ESPN ᴿᴬᵂ", "2163095", "US| AT&T ᴿᴬᵂ ⁶⁰ᶠᵖˢ"],
    ["d", "SP - ESPN 1 HD", "ESPN.us", "|NA| USA SPORTS"],
    ["e", "US| ESPN USA", "espn.us"],
    ["e", "US| ESPN 1 HD (S)", "1861102"],
    ["e", "UK| ESPN 1 HD", "ESPN.uk"],
    ["e", "US| ESPN HD", "ESPN.uk"],
    ["e", "US| ESPN DEPORTES HD", "ESPNDeportes.us"],
    ["e", "US| ESPN +1", "ESPN.us"],
    ["e", "US| ESPN HD", "ESPNeast.us"]
  ]);
  assert.deepEqual(backups(0), [feeds[1], feeds[3], feeds[4], feeds[5], feeds[2]]);
  for (const i of [6, 7, 8, 9, 10, 11]) assert.deepEqual(backups(i), []);
});

test("Android GuideStations: true local affiliates match; markets, subchannels and placeholders stay separate", () => {
  const { feeds, backups } = fixture([
    ["a", "US| NBC 11 PITTSBURGH PA (WPXI)", "WPXI.us", "US| NBC NETWORK"],
    ["b", "US: PITTSBURGH, PA WPXI NBC 11 (A) RAW", "1820328", "US| NBC HD/RAW"],
    ["c", "US: NBC (WPXI) PITTSBURGH, PA (D) RAW", "1820387", "US| NBC HD/RAW"],
    ["b", "US: NBC (KNBC) LOS ANGELES (A) RAW", "KNBC.us", "US| NBC HD/RAW"],
    ["b", "US: NBC 11.2 PITTSBURGH (WPXI) HD", "WPXI-DT2.us", "US| NBC HD/RAW"],
    ["b", "Event 1", "0"],
    ["c", "Event 1", "0"],
    ["b", "NBC HD"],
    ["c", "NBC FHD"]
  ]);
  assert.deepEqual(backups(0), [feeds[1], feeds[2]]);
  for (let i = 3; i < feeds.length; i += 1) assert.deepEqual(backups(i), []);
});

test("Android station aliases and reusable quality matching", () => {
  for (const [a, b] of [
    [{ name: "US| FOX NEWS HD" }, { name: "US| FOX NEWS CHANNEL 4K" }],
    [{ name: "US| FOX SPORTS 1 HD" }, { name: "US-P| FS1 HD", group: "|US| * PRIME SPORTS" }],
    [{ name: "US| SPORTSNET PITTSBURGH HD" }, { name: "|US| AT&T SPORTSNET [PITTSBURGH]" }],
    [
      { name: "NHL TEAM| PITTSBURGH PENGUINS", group: "US| NHL PACKAGE" },
      { name: "NHL PITTSBURGH PENGUINS", group: "|NA| USA NHL" }
    ]
  ])
    assert.equal(stationIdentity(a).name, stationIdentity(b).name);
  assert.equal(feedQuality("Stage FHD"), "FHD");
  assert.equal(feedQuality("Stage"), "");
  assert.equal(feedQuality("Stage HD"), "HD");
});

test("terminal failures retry once per feed without cycling", () => {
  const {
    feeds: [a, b, c]
  } = fixture([
    ["one", "A"],
    ["two", "B"],
    ["three", "C"]
  ]);
  const retry = nextFeedAfterFailure(a, [b, c]);
  assert.equal(retry.feed, a);
  const switch1 = nextFeedAfterFailure(a, [b, c], retry.state);
  assert.equal(switch1.feed, b);
  const retry2 = nextFeedAfterFailure(b, [a, c], switch1.state);
  const switch2 = nextFeedAfterFailure(b, [a, c], retry2.state);
  assert.equal(switch2.feed, c);
  const retry3 = nextFeedAfterFailure(c, [a, b], switch2.state);
  assert.equal(nextFeedAfterFailure(c, [a, b], retry3.state), null);
});

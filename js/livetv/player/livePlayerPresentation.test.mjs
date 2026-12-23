import test from "node:test";
import assert from "node:assert/strict";
import {
  BAR_LAYOUT,
  audioFormat,
  groupBackupFeeds,
  pictureQuality,
  playerPreferences,
  wrapIndex
} from "./livePlayerPresentation.js";

test("Android defaults preserve explicit switches and normalize legacy Full width to Fade", () => {
  const defaults = playerPreferences();
  assert.equal(defaults.style, "fade");
  assert.equal(defaults.seconds, 5);
  assert.equal(defaults.darkness, "Standard");
  assert.equal(defaults.backupGrouping, "Source");
  assert.equal(defaults.quickRecent, true);
  assert.equal(defaults.quickFavorites, false);
  assert.deepEqual(
    Object.keys(defaults.layout),
    BAR_LAYOUT.map(([key]) => key)
  );
  assert.ok(Object.values(defaults.layout).every(Boolean));
  const saved = playerPreferences({
    style: "full",
    seconds: 8,
    layout: { identity: false },
    quick: false
  });
  assert.equal(saved.style, "fade");
  assert.equal(saved.seconds, 8);
  assert.equal(saved.layout.identity, false);
  assert.equal(saved.layout.poster, true);
  assert.equal(saved.quick, false);
});

test("channel stepping wraps in both directions without dividing by zero", () => {
  assert.equal(wrapIndex(0, -1, 6), 5);
  assert.equal(wrapIndex(5, 1, 6), 0);
  assert.equal(wrapIndex(0, -1, 0), 0);
});

test("decoded quality and sound tags never invent missing metadata", () => {
  assert.equal(pictureQuality(0, 60), "");
  assert.equal(pictureQuality(2000, 59.94), "4K · 60 FPS");
  assert.equal(pictureQuality(1000), "FHD");
  assert.equal(pictureQuality(700), "HD");
  assert.equal(pictureQuality(699), "SD");
  assert.equal(audioFormat(), "");
  assert.equal(audioFormat({ codec: "AAC", channels: 2 }), "STEREO");
  assert.equal(audioFormat({ codec: "eac3", channels: "5.1" }), "DD+ 5.1");
  assert.equal(audioFormat({ codec: "eac3", profile: "JOC" }), "ATMOS");
});

test("backup quality aliases share a heading, with stable order inside groups", () => {
  const feed = (id, name, source) => ({ channel: { id, name }, source: { name: source } });
  const entries = [
    feed("a", "Test HD", "One"),
    feed("b", "Test 1080p", "Two"),
    feed("c", "Test 720p", "One"),
    feed("d", "Test", "Two")
  ];
  const rows = groupBackupFeeds(entries, "Quality");
  assert.deepEqual(
    rows.map(({ feed: { channel }, heading, count }) => [channel.id, heading, count]),
    [
      ["b", "FHD · 1080P", 1],
      ["a", "HD · 720P", 2],
      ["c", "", 2],
      ["d", "OTHER QUALITY", 1]
    ]
  );
  assert.deepEqual(
    groupBackupFeeds(entries, "Source").map(({ heading }) => heading),
    ["One", "", "Two", ""]
  );
  assert.deepEqual(
    groupBackupFeeds(entries, "Off").map(({ feed }) => feed),
    entries
  );
});

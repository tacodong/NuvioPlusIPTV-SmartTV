import assert from "node:assert/strict";
import test from "node:test";

const saved = new Map();
globalThis.localStorage = {
  getItem: (key) => (saved.has(key) ? saved.get(key) : null),
  setItem: (key, value) => saved.set(key, String(value)),
  removeItem: (key) => saved.delete(key),
  key: (index) => Array.from(saved.keys())[index] ?? null,
  get length() {
    return saved.size;
  }
};

const { LiveTvChannelPrefs } = await import("./liveTvChannelPrefs.js");

test("a channel hidden from any screen counts, until it's shown again", () => {
  assert.equal(LiveTvChannelPrefs.hasHidden("one"), false);
  LiveTvChannelPrefs.update("one", "channels", "harbor-news", { favorite: true });
  assert.equal(LiveTvChannelPrefs.hasHidden("one"), false);

  // What the player's Hide channel saves.
  LiveTvChannelPrefs.update("one", "channels", "harbor-news", { hidden: true });
  assert.equal(LiveTvChannelPrefs.hasHidden("one"), true);
  assert.equal(LiveTvChannelPrefs.isHidden("one", { id: "harbor-news" }), true);
  assert.equal(LiveTvChannelPrefs.hasHidden("two"), false);

  LiveTvChannelPrefs.update("one", "channels", "harbor-news", { hidden: false });
  assert.equal(LiveTvChannelPrefs.hasHidden("one"), false);
});

test("a hidden category counts", () => {
  LiveTvChannelPrefs.update("three", "groups", "Harbor Sports", { hidden: true });
  assert.equal(LiveTvChannelPrefs.hasHidden("three"), true);
});

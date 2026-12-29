import assert from "node:assert/strict";
import test from "node:test";

const storage = new Map();
globalThis.localStorage ||= {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key)
};

const { SportsFollows } = await import("./sportsFollows.js");
const { SportsLive } = await import("./sportsLive.js");

test("a score pinned on the game page and one pinned in the player are the same list", () => {
  assert.equal(SportsFollows.togglePinnedScore("a"), true);
  assert.deepEqual(SportsLive.pins, ["a"]);
  assert.equal(SportsLive.togglePin("b"), true);
  assert.equal(SportsFollows.isPinned("b"), true);
  assert.equal(SportsLive.togglePin("a"), false);
  assert.deepEqual(SportsFollows.pinnedScores(), ["b"]);
  SportsFollows.unpinScores(["b"]);
  assert.deepEqual(SportsLive.pins, []);
});

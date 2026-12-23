import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};
const { LiveTvRecents } = await import("./liveTvRecents.js");

test("recents keep the newest first, once each, per playlist", () => {
  ["a", "b", "a", "c"].forEach((id) => LiveTvRecents.note("one", id));
  LiveTvRecents.note("two", "z");
  assert.deepEqual(LiveTvRecents.ids("one"), ["c", "a", "b"]);
  LiveTvRecents.clear("one");
  assert.deepEqual(LiveTvRecents.ids("one"), []);
  assert.deepEqual(LiveTvRecents.ids("two"), ["z"]);
  for (let i = 0; i < 60; i += 1) LiveTvRecents.note("one", `n${i}`);
  assert.equal(LiveTvRecents.ids("one").length, 50);
  assert.equal(LiveTvRecents.ids("one")[0], "n59");
});

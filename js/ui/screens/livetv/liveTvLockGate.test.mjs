import assert from "node:assert/strict";
import test from "node:test";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};
// No #app: the PIN dialog can't open, so a locked channel must stay closed.
globalThis.document = { getElementById: () => null };

const lock = await import("../../../livetv/data/liveTvLock.js");
const { unlockParams } = await import("./liveTvLockGate.js");

const channel = { id: "xt:1", group: "Kids" };
const params = {
  streamUrl: "http://example.test/1.ts",
  lockedSourceId: "src",
  lockedChannelId: "xt:1",
  lockedChannel: channel
};

test("an ordinary channel passes through untouched", async () => {
  const open = { streamUrl: "http://example.test/2.ts" };
  assert.equal(await unlockParams(open), open);
});

test("a locked channel or category only opens after its PIN", async () => {
  assert.equal(await lock.setPin("1234"), true);
  lock.setLocked("src", "groups", "Kids", true);
  assert.equal(await unlockParams(params), null);

  assert.equal(await lock.unlock("src", channel, "9999"), false);
  assert.equal(await unlockParams(params), null);

  assert.equal(await lock.unlock("src", channel, "1234"), true);
  assert.deepEqual(await unlockParams(params), { streamUrl: "http://example.test/1.ts" });
});

test("params that don't say which category the channel is in stay closed", async () => {
  assert.equal(await unlockParams({ ...params, lockedChannel: undefined }), null);
});

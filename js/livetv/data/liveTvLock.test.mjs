import test from "node:test";
import assert from "node:assert/strict";
import { hasPin, setPin, clearPin, verify, setLocked, isLocked, unlock } from "./liveTvLock.js";
import { LiveTvRepository } from "./liveTvRepository.js";

test("stores a salted verifier, throttles misses, and unlocks a category only for the session", async () => {
  const backing = new Map();
  globalThis.localStorage = {
    getItem: (key) => backing.get(key) ?? null,
    setItem: (key, v) => backing.set(key, v),
    removeItem: (key) => backing.delete(key)
  };
  assert.equal(hasPin(), false);
  assert.equal(await setPin("12"), false);
  assert.equal(await setPin("1357"), true);
  const first = JSON.parse(backing.get("nuvioIptv.liveTvPin.v1"));
  assert.deepEqual(Object.keys(first).sort(), ["hash", "salt"]);
  assert.match(first.salt, /^[a-f0-9]{32}$/);
  assert.match(first.hash, /^[a-f0-9]{64}$/);
  const one = { id: "one", url: "https://fixture.test/one", group: "News" };
  const two = { id: "two", group: "News" };
  const source = { id: "p", type: "m3u" };
  setLocked("p", "groups", "News", true);
  assert.equal(isLocked("p", one), true);
  assert.equal(LiveTvRepository.playbackParams(source, one).lockedChannelId, "one");
  assert.equal(isLocked("q", one), false);
  for (let i = 0; i < 3; i++) assert.equal(await verify("0000"), false);
  assert.equal(await verify("1357"), false);
  const realNow = Date.now;
  Date.now = () => realNow() + 1100;
  try {
    assert.equal(await unlock("p", one, "1357"), true);
  } finally {
    Date.now = realNow;
  }
  assert.equal(isLocked("p", two), false);
  assert.equal(LiveTvRepository.playbackParams(source, one).lockedSourceId, undefined);
  setLocked("p", "channels", "two", true);
  assert.equal(isLocked("p", two), true);
  assert.equal(await clearPin("1357"), true);
  assert.equal(await setPin("1357"), true);
  assert.notEqual(JSON.parse(backing.get("nuvioIptv.liveTvPin.v1")).salt, first.salt);
});

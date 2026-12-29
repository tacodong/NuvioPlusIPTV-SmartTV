import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};

const { LiveTvGuideDisplay, use12HourClock } = await import("./liveTvGuideDisplay.js");

test("guide display starts on the Android defaults", () => {
  const display = LiveTvGuideDisplay.get();
  assert.equal(display.showInfo, true);
  assert.equal(display.smallHeader, false);
  assert.equal(display.showPreview, true);
  assert.equal(display.showTimes, false);
  assert.equal(LiveTvGuideDisplay.update({ showPreview: true }).showPreview, true);
  assert.equal(LiveTvGuideDisplay.update({ showPreview: false }).showPreview, false);
  assert.match([...store.values()].join(""), /"showPreview":false/);
  assert.equal(display.size, "standard");
  assert.equal(display.darkness, "darker");
  assert.equal(display.use24HourClock, null);
  assert.equal(LiveTvGuideDisplay.showsPart("description"), true);
});

test("parts, sizes and darkness change and are saved", () => {
  LiveTvGuideDisplay.togglePart("description");
  assert.equal(LiveTvGuideDisplay.showsPart("description"), false);
  LiveTvGuideDisplay.togglePart("description");
  assert.equal(LiveTvGuideDisplay.showsPart("description"), true);
  assert.equal(LiveTvGuideDisplay.cycle("size", ["compact", "standard", "large"]).size, "large");
  assert.equal(LiveTvGuideDisplay.cycle("size", ["compact", "standard", "large"]).size, "compact");
  assert.equal(LiveTvGuideDisplay.update({ size: "huge" }).size, "standard");
  LiveTvGuideDisplay.update({ showNames: false });
  assert.match([...store.values()].join(""), /"showNames":false/);
});

test("the clock follows the TV until its switch is changed", () => {
  const tv = /am|pm/i.test(new Date(2020, 0, 1, 13, 0).toLocaleTimeString());
  LiveTvGuideDisplay.update({ use24HourClock: null });
  assert.equal(use12HourClock(), tv);
  LiveTvGuideDisplay.update({ use24HourClock: true });
  assert.equal(use12HourClock(), false);
  LiveTvGuideDisplay.update({ use24HourClock: false });
  assert.equal(use12HourClock(), true);
});

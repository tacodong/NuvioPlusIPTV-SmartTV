import test from "node:test";
import assert from "node:assert/strict";
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};
store.set(
  "nuvioIptv.liveTvGuideDisplay.v1",
  JSON.stringify({ showPreview: false, size: "large", use24HourClock: null })
);
const { LiveTvGuideDisplay } = await import("../../../livetv/data/liveTvGuideDisplay.js");
const { displaySections, renderDisplayPanel } = await import("./liveTvDisplayPanel.js");

test("saved preview, legacy size and system clock survive live display changes", () => {
  assert.equal(LiveTvGuideDisplay.get().showPreview, false);
  assert.equal(LiveTvGuideDisplay.get().use24HourClock, null);
  LiveTvGuideDisplay.update({ groupIcons: false });
  assert.equal(LiveTvGuideDisplay.get().size, "large");
  const groups = displaySections(0, "", false);
  assert.equal(groups[1].rows[0][0].on, false);
  assert.equal(displaySections(1, "parts", false)[0].rows.flat().length, 8);
  assert.match(renderDisplayPanel(groups, 0, ""), /Live TV display/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { channelWindow, feedRow } from "./gameChannelRows.js";

const sourceOf = (channel) => channel.source;
const feed = (index, source) => [{ channel: { id: index, source, name: `Feed ${index}` } }];

test("group labels follow consecutive source runs and keep their pitch across the window", () => {
  const rows = Array.from({ length: 36 }, (_, i) => feed(i, i < 6 || i >= 21 ? "A" : "B"));
  const start = channelWindow(rows, 0, sourceOf);
  const middle = channelWindow(rows, 20, sourceOf);
  const end = channelWindow(rows, 35, sourceOf);
  assert.deepEqual([start.start, start.end], [0, 12]);
  assert.deepEqual([end.start, end.end], [24, 36]);
  assert.deepEqual(
    rows.map((_, i) => (middle.heading(i) ? i : -1)).filter((i) => i >= 0),
    [0, 6, 21]
  );
  for (const page of [start, middle, end]) {
    const headings = rows
      .slice(page.start, page.end)
      .filter((_, i) => page.heading(i + page.start)).length;
    assert.equal(page.before + 12 * 109 + headings * 50 + page.after, 36 * 109 + 150);
  }
  assert.equal(channelWindow(rows.slice(0, 4), 0, sourceOf).heading(0), false);
});

test("unavailable feeds stay selectable but lose BEST and the guide progress", () => {
  const match = {
    ...feed(0, "A")[0],
    best: true,
    quality: { tier: "FHD", rateBadge: "50fps", sizeMeasured: true }
  };
  const guide = { kind: "now", text: "<Program>", progress: 40 };
  const normal = feedRow([match], 2, "A", guide, {}, true, true);
  assert.match(normal, /PLAYING.*BEST.*FHD.*50fps/);
  assert.match(normal, /is-fhd is-measured/);
  assert.doesNotMatch(normal, /is-rate is-measured/);
  assert.match(normal, /&lt;Program&gt;/);
  assert.match(normal, /width:40%/);
  const missing = feedRow(
    [match],
    2,
    "A",
    guide,
    { dim: true, line: { text: "Unavailable" } },
    false,
    false
  );
  assert.match(missing, /data-pos="2"/);
  assert.match(missing, /Unavailable/);
  assert.doesNotMatch(missing, /BEST|sports-feed-progress/);
});

import test from "node:test";
import assert from "node:assert/strict";

import {
  LAYOUTS,
  LAYOUT_CHOICES,
  backAction,
  layoutFor,
  nextFullPane,
  nextPane,
  paneCount,
  paneRects
} from "./sportsMultiviewLayout.js";
import { decoderConflict } from "./sportsMultiviewPlayers.js";

test("Android's eight layouts, each offered in the picker", () => {
  assert.deepEqual(
    Object.keys(LAYOUTS).sort(),
    [
      "FOUR",
      "FOUR_WIDE_TOP",
      "ONE",
      "THREE",
      "THREE_BIG_LEFT",
      "THREE_WIDE_TOP",
      "TWO",
      "TWO_STACKED"
    ].sort()
  );
  assert.deepEqual(LAYOUT_CHOICES.map((c) => c.id).sort(), Object.keys(LAYOUTS).sort());
  assert.equal(layoutFor(1), "ONE");
  assert.equal(layoutFor(3), "THREE");
  assert.equal(layoutFor(9), "FOUR");
  assert.equal(paneCount("THREE_BIG_LEFT"), 3);
});

test("panes fill the area without overlapping", () => {
  Object.keys(LAYOUTS).forEach((layout) => {
    const rects = paneRects(layout, 1920, 1080, 4);
    let area = 0;
    rects.forEach((r, i) => {
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= 1920 && r.y + r.height <= 1080, layout);
      area += (r.width + 8) * (r.height + 8);
      rects.slice(i + 1).forEach((o) => {
        const apart =
          r.x + r.width <= o.x ||
          o.x + o.width <= r.x ||
          r.y + r.height <= o.y ||
          o.y + o.height <= r.y;
        assert.ok(apart, `${layout}: panes ${r.id} and ${o.id} overlap`);
      });
    });
    assert.ok(Math.abs(area - 1920 * 1080) < 1920 * 30, `${layout} leaves gaps`);
  });
});

test("arrows move between neighbouring panes and stop at the edges", () => {
  assert.equal(nextPane("TWO", 0, "right"), 1);
  assert.equal(nextPane("TWO", 1, "right"), 1);
  assert.equal(nextPane("FOUR", 0, "down"), 2);
  assert.equal(nextPane("FOUR", 3, "left"), 2);
  assert.equal(
    nextPane("FOUR", 1, "up"),
    1,
    "Up from the top row stays (the screen opens the bar)"
  );
  assert.equal(nextPane("THREE", 1, "down"), 2);
  assert.equal(nextPane("THREE_BIG_LEFT", 2, "left"), 0);
  assert.equal(nextPane("FOUR_WIDE_TOP", 0, "down"), 2);
  assert.equal(nextPane("FOUR_WIDE_TOP", 3, "up"), 0);
});

test("full screen Left/Right goes round the panes with a picture", () => {
  assert.equal(nextFullPane([0, 2, 3], 3, true), 0);
  assert.equal(nextFullPane([0, 2, 3], 0, false), 3);
  assert.equal(nextFullPane([], 1, true), 1);
});

test("Back steps out one level at a time", () => {
  assert.equal(backAction(true, true, true), "closePicker");
  assert.equal(backAction(false, true, true), "allPanes");
  assert.equal(backAction(false, true, false), "hideOverlays");
  assert.equal(backAction(false, false, false), "leave");
});

test("one picture at a time is detected from what the panes did", () => {
  const now = 100000;
  assert.equal(
    decoderConflict(
      [
        { id: 0, status: "playing", startedAt: 1000 },
        { id: 1, status: "starting", startedAt: now - 20000 }
      ],
      now
    ),
    "stuck"
  );
  assert.equal(
    decoderConflict(
      [
        { id: 0, status: "playing", startedAt: 1000, stalledSince: now - 9000 },
        { id: 1, status: "playing", startedAt: now - 10000 }
      ],
      now
    ),
    "stall"
  );
  assert.equal(
    decoderConflict(
      [
        { id: 0, status: "playing", startedAt: 1000 },
        { id: 1, status: "playing", startedAt: 2000 }
      ],
      now
    ),
    null
  );
});

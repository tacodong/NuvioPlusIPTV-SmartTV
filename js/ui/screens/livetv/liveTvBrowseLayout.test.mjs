import test from "node:test";
import assert from "node:assert/strict";
import { titleMarks } from "../../../livetv/data/titleMarks.js";
import { guideFlagArtwork, initialGuideStart, minuteScale, MINUTE } from "./liveTvBrowseLayout.js";

test("guide flags don't duplicate an emoji or invent a badge", () => {
  assert.ok(guideFlagArtwork("US | General"));
  assert.equal(guideFlagArtwork("🇺🇸 US | General"), "");
  assert.equal(guideFlagArtwork("Garden & Home 4K"), "");
  assert.equal(guideFlagArtwork("AU | General"), "");
});

test("timeline scale uses 195 minutes and clamps at the Android limits", () => {
  assert.equal(minuteScale(1732, 589), 1143 / 195);
  assert.equal(minuteScale(650, 400), 3.4 * 1.416);
  assert.equal(minuteScale(3500, 500), 6.5 * 1.416);
  assert.equal(initialGuideStart(625 * MINUTE, 610 * MINUTE), 600 * MINUTE);
  assert.equal(initialGuideStart(625 * MINUTE, 100 * MINUTE), 510 * MINUTE);
});

test("adjacent raised words are separate title marks", () => {
  assert.deepEqual(titleMarks("Evening Voyage ᴺᴱᵂ ᴸᶦᵛᵉ"), {
    title: "Evening Voyage",
    live: true,
    isNew: true
  });
  assert.deepEqual(titleMarks("Evening Voyage ᴸᶦᵛᵉ ᴴᴰ"), {
    title: "Evening Voyage ᴸᶦᵛᵉ ᴴᴰ",
    live: false,
    isNew: false
  });
});

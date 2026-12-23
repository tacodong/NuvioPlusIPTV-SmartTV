import test from "node:test";
import assert from "node:assert/strict";
import { cardColorRgb, matchCardArt, matchCardStyle } from "./sportsCardLook.js";

test("Android TeamCardColorTest gamut reference values", () => {
  assert.deepEqual(cardColorRgb([0.5, 0, 0]), [99, 99, 99]);
  assert.deepEqual(cardColorRgb([0.55, 0.45, 34]), [203, 46, 0]);
  assert.deepEqual(cardColorRgb([0.8, 0.5, 276]), [172, 184, 255]);
  assert.deepEqual(cardColorRgb([0, 0, 0]), [0, 0, 0]);
  assert.deepEqual(cardColorRgb([1, 0, 0]), [255, 255, 255]);
});

test("gradient builds a dark bridge and two blooms; obsolete styles fall back", () => {
  const a = [200, 12, 40],
    b = [13, 118, 44];
  const art = matchCardArt(a, b, "gradient");
  assert.equal(art.stops.length, 15);
  assert.equal(art.blooms.length, 2);
  const light = ([r, g, b]) => 0.21 * r + 0.72 * g + 0.07 * b;
  assert.ok(light(art.stops[7]) < Math.min(light(art.stops[0]), light(art.stops[14])));
  for (const old of [null, "ghost", "studio", "blend", "Gradient 2"]) {
    assert.equal(matchCardStyle(old), "gradient");
    assert.deepEqual(matchCardArt(a, b, old), art);
  }
});

test("Split separates identical team hues by lightness", () => {
  const a = [223, 44, 57];
  const { halves } = matchCardArt(a, a, "split");
  assert.equal(halves.length, 2);
  assert.equal(halves[0].length, 3);
  assert.notDeepEqual(halves[0][1], halves[1][1]);
});

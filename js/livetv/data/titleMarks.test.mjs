// The cases come from nuvio-fork-features (features/tivimate-guide/fixtures),
// the same files the Android TV and Desktop forks test against. They are
// copied into shared/nuvio-fork-features by that repository's
// tools/vendor.mjs; SOURCE.json there names the commit.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { titleMarks, smallWords, withoutSmallMarks } from "./titleMarks.js";
import { decodeBase64Text } from "./xtreamClient.js";

function fixture(name) {
  const url = new URL(
    `../../../shared/nuvio-fork-features/features/tivimate-guide/fixtures/${name}`,
    import.meta.url
  );
  return JSON.parse(readFileSync(url, "utf8"));
}

const marks = fixture("title-marks.json");
const base64 = fixture("base64-text.json");

test("LIVE / NEW marks come off programme titles (shared fixtures)", () => {
  assert.ok(marks.titleMarks.length > 0);
  for (const { input, expected } of marks.titleMarks) {
    assert.deepEqual(titleMarks(input), expected, JSON.stringify(input));
  }
});

test("small raised letters read as plain words (shared fixtures)", () => {
  for (const { input, expected } of marks.smallWords) {
    assert.deepEqual(smallWords(input), expected, JSON.stringify(input));
  }
  for (const { input, expected } of marks.withoutSmallMarks) {
    assert.equal(withoutSmallMarks(input), expected, JSON.stringify(input));
  }
});

test("guide text is decoded from base64 only when it really is base64 (shared fixtures)", () => {
  assert.ok(base64.cases.length > 0);
  for (const { input, expected } of base64.cases) {
    assert.equal(decodeBase64Text(input), expected, JSON.stringify(input));
  }
});

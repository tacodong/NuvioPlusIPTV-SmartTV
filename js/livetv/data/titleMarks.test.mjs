import test from "node:test";
import assert from "node:assert/strict";
import { titleMarks, smallWords, withoutSmallMarks } from "./titleMarks.js";
import { decodeBase64Text } from "./xtreamClient.js";

test("small raised LIVE / NEW marks come off the title", () => {
  assert.deepEqual(titleMarks("Squawk Box ᴸᶦᵛᵉ"), {
    title: "Squawk Box",
    live: true,
    isNew: false
  });
  assert.deepEqual(titleMarks("Morning Call ᴺᴱᵂ"), {
    title: "Morning Call",
    live: false,
    isNew: true
  });
  assert.deepEqual(smallWords("Game ᴴᴰ ᴸᴵⱽᴱ"), ["hdlive"]);
  assert.equal(withoutSmallMarks("Game ʟɪᴠᴇ"), "Game");
});

test("LIVE: and (NEW) marks come off the title", () => {
  assert.deepEqual(titleMarks("LIVE: NFL Football"), {
    title: "NFL Football",
    live: true,
    isNew: false
  });
  assert.deepEqual(titleMarks("Frasier (NEW)"), { title: "Frasier", live: false, isNew: true });
  assert.deepEqual(titleMarks("Live and Kicking"), {
    title: "Live and Kicking",
    live: false,
    isNew: false
  });
});

test("guide text is decoded from base64 only when it really is base64", () => {
  assert.equal(decodeBase64Text(Buffer.from("Morning Joe").toString("base64")), "Morning Joe");
  assert.equal(decodeBase64Text(Buffer.from("Café Society").toString("base64")), "Café Society");
  assert.equal(decodeBase64Text("Morning Joe"), "Morning Joe");
  assert.equal(decodeBase64Text("Business"), "Business");
  assert.equal(decodeBase64Text("Deadline"), "Deadline");
  assert.equal(decodeBase64Text("FOX & Friends"), "FOX & Friends");
  assert.equal(decodeBase64Text(""), "");
});

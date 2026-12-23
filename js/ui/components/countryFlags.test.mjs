import test from "node:test";
import assert from "node:assert/strict";
import { flagCodeFor, flagMarkup } from "./countryFlags.js";

test("country prefixes, multilingual names and worldwide categories", () => {
  assert.equal(flagCodeFor("FR-TF1"), "fr");
  assert.equal(flagCodeFor("UK | Sports"), "gb");
  assert.equal(flagCodeFor("Algérie"), "dz");
  assert.equal(flagCodeFor("المغرب"), "ma");
  assert.equal(flagCodeFor("AR | World Sports"), "*globe");
  assert.equal(flagCodeFor("English Audio"), "");
  assert.equal(flagCodeFor("Generic News"), "");
  assert.match(flagMarkup("gb-eng"), /^<svg/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { mixHex, muiColors } from "./muiLook.js";

test("mixes towards the second colour", () => {
  assert.equal(mixHex("#000000", "#ffffff", 0.5), "#808080");
  assert.equal(mixHex("#16161a", "#6a4fd0", 0.13), "#211d32");
});

test("Match Theme on White is flat grey", () => {
  const colors = muiColors({ themeName: "WHITE" });
  assert.equal(colors["--mui-page"], "#0d0d0d");
  assert.equal(colors["--mui-glow"], "none");
  assert.equal(colors["--mui-card"], "#242424");
  assert.equal(colors["--mui-focus"], "#505050");
});

test("Match Theme takes the theme's background", () => {
  assert.deepEqual(
    muiColors({ themeName: "OCEAN", accent: "#1e88e5" })["--mui-card"],
    muiColors({ background: "arctic" })["--mui-card"]
  );
  assert.notEqual(muiColors({ themeName: "CRIMSON", accent: "#e53935" })["--mui-glow"], "none");
});

test("a picked background tints the page and cards; Onyx is black", () => {
  const original = muiColors({ background: "original" });
  assert.equal(original["--mui-page"], "#05040a");
  assert.match(original["--mui-glow"], /rgba\(106, 79, 208, 0\.3\)/);
  const onyx = muiColors({ background: "onyx" });
  assert.equal(onyx["--mui-page"], "#000000");
  assert.equal(onyx["--mui-card"], "#242424");
});

test("Super AMOLED keeps near-black cards with an outline", () => {
  const deep = muiColors({ amoled: true, deep: true });
  assert.equal(deep["--mui-page"], "#000000");
  assert.equal(deep["--mui-card"], "#0b0b0b");
  assert.match(deep["--mui-outline"], /#2b2b2b/);
});

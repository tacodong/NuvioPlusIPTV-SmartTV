import assert from "node:assert/strict";
import test from "node:test";

const storage = new Map();
globalThis.localStorage ||= {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key)
};
globalThis.window ||= { addEventListener() {}, removeEventListener() {} };

const { Router } = await import("../../navigation/routerState.js");
Router.getCurrent = () => "home";
const { collectionGlowColor } = await import("./collectionGlow.js");
const { createPosterCardMarkup } =
  await import("./homeScreenHelpers-15-create-poster-card-markup.js");

test("Focus Glow gives a collection's cards a steady color, and off gives none", () => {
  assert.match(collectionGlowColor("Movies:Mine"), /^rgba\(\d+, \d+, \d+, 0\.92\)$/);
  assert.equal(collectionGlowColor("Movies:Mine"), collectionGlowColor("Movies:Mine"));
  assert.notEqual(collectionGlowColor("Movies:Mine"), collectionGlowColor("Shows:Mine"));

  const card = (focusGlowEnabled, folder = {}) => {
    const collection = { id: "c", title: "Mine", focusGlowEnabled };
    return createPosterCardMarkup(
      { id: "f", folderId: "f", title: "Movies", ...folder },
      0,
      0,
      "movie",
      {
        rowKind: "collection",
        collectionId: "c",
        collectionTitle: "Mine",
        collection
      }
    );
  };
  assert.match(card(true), /has-focus-glow" style="--collection-glow: rgba\(/);
  assert.match(card(undefined), /has-focus-glow/);
  assert.doesNotMatch(card(false), /has-focus-glow|--collection-glow/);
  // Hidden titles still tell the cards apart.
  const color = (title) =>
    /--collection-glow: ([^"]+)/.exec(card(true, { title, hideTitle: true }))[1];
  assert.notEqual(color("Movies"), color("Shows"));
});

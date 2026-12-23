import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

const storage = new Map();
globalThis.localStorage = {
  get length() {
    return storage.size;
  },
  key: (index) => Array.from(storage.keys())[index] ?? null,
  getItem: (key) => (storage.has(String(key)) ? storage.get(String(key)) : null),
  setItem: (key, value) => storage.set(String(key), String(value)),
  removeItem: (key) => storage.delete(String(key)),
  clear: () => storage.clear()
};

const { HomeLiveRowsStore } = await import("./homeLiveRowsStore.js");
const { homeLiveRowKey } = await import("./homeLiveRowsKeys.js");
const { HomeCatalogStore } = await import("../../data/local/homeCatalogStore.js");
const { buildOrderedHomeCatalogItems, withLocalMediaServerPrefs } =
  await import("../../core/addons/homeCatalogs.js");

beforeEach(() => storage.clear());

test("there are no rows until one is added, and looking writes nothing", () => {
  assert.deepEqual(HomeLiveRowsStore.list(), []);
  assert.deepEqual(HomeLiveRowsStore.enabled(), []);
  assert.equal(
    Array.from(storage.keys()).some((key) => /homeLiveRows/.test(key)),
    false
  );
});

test("a new row goes to the top, can be turned off, changed and removed", () => {
  HomeCatalogStore.set({ order: ["movies", "shows"] }, { silentSync: true });
  const first = HomeLiveRowsStore.add({ kind: "channels", source: "favorites" });
  const second = HomeLiveRowsStore.add({ kind: "sports", source: "" });
  const keys = [homeLiveRowKey(second.id), homeLiveRowKey(first.id)];
  assert.deepEqual(HomeCatalogStore.get().order, [...keys, "movies", "shows"]);
  assert.equal(first.showNext, true);
  assert.equal(first.hidePlaceholders, false);

  HomeCatalogStore.toggleDisabled(keys[1], { silentSync: true });
  assert.deepEqual(
    HomeLiveRowsStore.enabled().map((row) => row.id),
    [second.id]
  );
  HomeLiveRowsStore.update(first.id, { sort: "ending", title: "  Mine  " });
  assert.equal(HomeLiveRowsStore.get(first.id).sort, "ending");
  assert.equal(HomeLiveRowsStore.get(first.id).title, "Mine");

  HomeLiveRowsStore.remove(first.id);
  assert.deepEqual(HomeCatalogStore.get().order, [keys[0], "movies", "shows"]);
  assert.deepEqual(HomeCatalogStore.get().disabled, []);
});

test("rows of a newer version are kept but not listed", () => {
  const row = HomeLiveRowsStore.add({ kind: "channels", source: "recents" });
  const key = Array.from(storage.keys()).find((entry) => /homeLiveRows/.test(entry));
  const saved = JSON.parse(storage.get(key));
  Object.values(saved.profiles)[0].rows.push({ id: "x", kind: "vod", list: "new" });
  storage.set(key, JSON.stringify(saved));
  assert.deepEqual(
    HomeLiveRowsStore.list().map((entry) => entry.id),
    [row.id]
  );
  HomeLiveRowsStore.update(row.id, { sort: "number" });
  assert.match(storage.get(key), /"list":"new"/);
});

test("the account's Home settings don't move or drop the rows", () => {
  const pulled = withLocalMediaServerPrefs(
    { order: ["shows", "movies"], disabled: [], customTitles: {} },
    { order: ["livetv_a", "movies", "livetv_b", "shows"], disabled: ["livetv_b"] }
  );
  assert.deepEqual(pulled.order, ["livetv_a", "shows", "livetv_b", "movies"]);
  assert.deepEqual(pulled.disabled, ["livetv_b"]);
});

test("the order screen lists them among the catalogs", () => {
  const items = buildOrderedHomeCatalogItems(
    [],
    [{ id: "c", title: "C", folders: [] }],
    ["livetv_a", "collection_c"],
    ["livetv_a"],
    {},
    [{ key: "livetv_a", isLive: true, catalogName: "Favorite Channels", type: "livetv" }]
  );
  assert.deepEqual(
    items.map((item) => [item.key, item.isDisabled, item.canMoveUp]),
    [
      ["livetv_a", true, false],
      ["collection_c", false, true]
    ]
  );
});

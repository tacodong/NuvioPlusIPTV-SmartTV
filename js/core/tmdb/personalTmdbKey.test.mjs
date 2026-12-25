import assert from "node:assert/strict";
import { test } from "node:test";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};
globalThis.__NUVIO_ENV__ = { TMDB_API_KEY: "built-in" };
const { checkTmdbKey, readPersonalTmdbKey, savePersonalTmdbKey } =
  await import("./personalTmdbKey.js");
const KEY = "0123456789abcdef0123456789abcdef";

test("your own key wins over the built-in one, and clearing it brings that back", async () => {
  assert.equal((await import("../../config.js?none")).TMDB_API_KEY, "built-in");
  assert.equal(savePersonalTmdbKey(` ${KEY} `), true);
  assert.equal((await import("../../config.js?own")).TMDB_API_KEY, KEY);
  assert.equal(savePersonalTmdbKey(""), true);
  assert.equal(readPersonalTmdbKey(), "");
  assert.equal((await import("../../config.js?cleared")).TMDB_API_KEY, "built-in");
});

test("a TV that can't store the key says so", () => {
  const { setItem } = globalThis.localStorage;
  globalThis.localStorage.setItem = () => {
    throw new Error("full");
  };
  assert.equal(savePersonalTmdbKey(KEY), false);
  globalThis.localStorage.setItem = setItem;
});

test("checking a key tells a typo, a refused key and no connection apart", async () => {
  let asked = 0;
  const answer = (reply) => {
    globalThis.fetch = async () => {
      asked += 1;
      if (reply instanceof Error) throw reply;
      return { ok: reply === 200, status: reply };
    };
  };
  answer(200);
  assert.equal(await checkTmdbKey("too-short"), "format");
  assert.equal(asked, 0);
  assert.equal(await checkTmdbKey(KEY), "ok");
  answer(401);
  assert.equal(await checkTmdbKey(KEY), "invalid");
  answer(503);
  assert.equal(await checkTmdbKey(KEY), "network");
  answer(new TypeError("offline"));
  assert.equal(await checkTmdbKey(KEY), "network");
});

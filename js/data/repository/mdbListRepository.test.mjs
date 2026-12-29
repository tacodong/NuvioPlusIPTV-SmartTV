import assert from "node:assert/strict";
import test from "node:test";

const storage = new Map();
globalThis.localStorage ||= {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key)
};
globalThis.window ||= { addEventListener() {}, removeEventListener() {} };

const { MdbListSettingsStore } = await import("../local/mdbListSettingsStore.js");
const { mdbListRepository } = await import("./mdbListRepository.js");
const { MdbListAccount } = await import("./mdbListAccount.js");

test("MDBList ratings use the imdbId supplied by catalog mapping when the item id is kitsu:", async (t) => {
  const originalFetch = globalThis.fetch;
  const urls = [];
  MdbListSettingsStore.set({ enabled: true, apiKey: "test-key" }, { silentCredentialSync: true });
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return {
      ok: true,
      json: async () => ({ ratings: [{ source: "imdb", value: 7.5 }] })
    };
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
    MdbListSettingsStore.set({ enabled: false, apiKey: "" }, { silentCredentialSync: true });
  });

  const result = await mdbListRepository.getRatingsForMeta(
    { id: "kitsu:123", imdbId: "tt5550001", apiType: "series" },
    "kitsu:123",
    "series"
  );
  assert.equal(result?.ratings?.imdb, 7.5);
  assert.equal(urls.length, 1);
  assert.match(urls[0], /\/imdb\/show\/tt5550001\?/);
});

test("MDBList ratings use the connected account when no key is typed", async (t) => {
  const originalFetch = globalThis.fetch;
  const original = { connected: MdbListAccount.connected, api: MdbListAccount.api };
  const calls = [];
  globalThis.fetch = async () => assert.fail("no request with a key");
  MdbListAccount.api = async (_scope, path, options) => {
    calls.push([path, options.query]);
    return { payload: { ratings: [{ source: "imdb", value: 8.1 }] } };
  };
  MdbListSettingsStore.set({ enabled: true, apiKey: "" }, { silentCredentialSync: true });
  t.after(() => {
    globalThis.fetch = originalFetch;
    Object.assign(MdbListAccount, original);
    MdbListSettingsStore.set({ enabled: false, apiKey: "" }, { silentCredentialSync: true });
  });

  const load = () => mdbListRepository.getRatingsForMeta({ id: "tt5550002" }, "tt5550002", "movie");
  MdbListAccount.connected = () => false;
  assert.equal(mdbListRepository.credentialId(), "");
  assert.equal(await load(), null);
  MdbListAccount.connected = () => true;
  assert.match(mdbListRepository.credentialId(), /^account:/);
  assert.equal((await load())?.ratings?.imdb, 8.1);
  assert.deepEqual(calls, [["/imdb/movie/tt5550002/", { append_to_response: "keyword" }]]);
});

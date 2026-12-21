import assert from "node:assert/strict";
import { test } from "node:test";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(String(key)) ? store.get(String(key)) : null),
  setItem: (key, value) => store.set(String(key), String(value)),
  removeItem: (key) => store.delete(String(key)),
  clear: () => store.clear(),
  key: (index) => Array.from(store.keys())[index] ?? null,
  get length() {
    return store.size;
  }
};
globalThis.__NUVIO_ENV__ = { LIVETV_SYNC_URL: "https://sync.test/" };

function jwt(sub) {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  return `${part({ alg: "HS256" })}.${part({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
}

// The stand-in's behaviour: one copy per account, saves name their base revision.
const server = { revision: 0, data: null, puts: [], beforePut: null, tokens: [] };
globalThis.fetch = async (url, options = {}) => {
  assert.equal(url, "https://sync.test/v1/setup");
  server.tokens.push(options.headers.Authorization);
  const reply = (status, body) => ({ status, json: async () => body });
  if (options.method === "GET") {
    return server.data
      ? reply(200, { revision: server.revision, data: server.data })
      : reply(404, {});
  }
  const body = JSON.parse(options.body);
  if (server.beforePut) {
    const change = server.beforePut;
    server.beforePut = null;
    change();
  }
  if (body.baseRevision !== server.revision) return reply(409, { error: "conflict" });
  server.revision += 1;
  server.data = body.data;
  server.puts.push(body);
  return reply(200, { revision: server.revision });
};

const { AuthManager } = await import("../../core/auth/authManager.js");
const { AuthState } = await import("../../core/auth/authState.js");
const { SessionStore } = await import("../../core/storage/sessionStore.js");
const { LiveTvSources } = await import("../data/liveTvSources.js");
const { LiveTvSetupSync } = await import("./liveTvSetupSyncService.js");
const { readCloudPlaylists, withCloudPlaylists } = await import("./liveTvSetupSync.js");

SessionStore.accessToken = jwt("user-1");
AuthManager.state = AuthState.AUTHENTICATED;
AuthManager.refreshSessionIfNeeded = async () => true;

const strong = {
  id: "p1",
  name: "Strong",
  xtreamServer: "http://strong.example",
  xtreamUsername: "me",
  xtreamPassword: "secret",
  catchupTimezone: "Europe/London"
};

test("a signed-in TV takes the account's playlists, then shares its own, keeping other settings", async () => {
  server.data = withCloudPlaylists({ favorites: { t: "s", v: ["x"] } }, [strong]);
  server.revision = 4;
  assert.equal(LiveTvSetupSync.available(), true);

  await LiveTvSetupSync.syncNow();
  assert.equal(LiveTvSetupSync.status.state, "ok");
  assert.deepEqual(
    LiveTvSources.list().map((s) => s.id),
    ["p1"]
  );
  assert.equal(LiveTvSources.getActive().id, "p1");
  assert.equal(server.puts.length, 0);
  assert.equal(server.tokens.at(-1), `Bearer ${SessionStore.accessToken}`);

  LiveTvSources.add({ type: "m3u", name: "Free", url: "http://free.example/a.m3u" });
  // Another device saves first: the TV's save is refused once and combined again.
  server.beforePut = () => {
    server.data = withCloudPlaylists(server.data, [
      ...readCloudPlaylists(server.data),
      { id: "p5", name: "Phone", url: "http://five.example/b.m3u" }
    ]);
    server.revision += 1;
  };
  await LiveTvSetupSync.syncNow();
  assert.equal(LiveTvSetupSync.status.state, "ok");
  const saved = readCloudPlaylists(server.data);
  assert.deepEqual(
    saved.map((raw) => raw.name),
    ["Strong", "Phone", "Free"]
  );
  assert.equal(saved[0].catchupTimezone, "Europe/London");
  assert.deepEqual(server.data.favorites, { t: "s", v: ["x"] });
  assert.equal(server.revision, 6);
  assert.deepEqual(
    LiveTvSources.list()
      .map((s) => s.name)
      .sort(),
    ["Free", "Phone", "Strong"]
  );

  // Removed on this TV: removed from the saved copy too.
  LiveTvSources.remove("p5");
  await LiveTvSetupSync.syncNow();
  assert.deepEqual(
    readCloudPlaylists(server.data).map((raw) => raw.name),
    ["Strong", "Free"]
  );
});

test("turned off for this account, it leaves the saved copy alone", async () => {
  const before = server.revision;
  LiveTvSetupSync.setEnabled(false);
  LiveTvSources.add({ type: "m3u", name: "Local only", url: "http://local.example" });
  await LiveTvSetupSync.syncNow();
  assert.equal(LiveTvSetupSync.status.state, "off");
  assert.equal(server.revision, before);
  LiveTvSetupSync._reset();
});

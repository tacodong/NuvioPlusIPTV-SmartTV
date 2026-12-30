import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
  removeItem: (key) => store.delete(key)
};
const { buildTmdbKeyPage, handleTmdbKeyPhoneRequest } = await import("./settingsTmdbKeyPhone.js");
const { readPersonalTmdbKey } = await import("../../../core/tmdb/personalTmdbKey.js");
const phone = createRequire(import.meta.url)("../../../../services/phone-config.cjs");
const realFetch = globalThis.fetch;
const KEY = "0123456789abcdef0123456789abcdef";

function tmdbAnswers(status) {
  globalThis.fetch = async (url, options) =>
    String(url).startsWith("https://api.themoviedb.org/")
      ? { ok: status === 200, status }
      : realFetch(url, options);
}
const post = (key) => ({ method: "POST", path: "/api/key", body: { key } });

test("a key pasted on the phone is checked, saved and put to use", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  store.clear();
  tmdbAnswers(200);
  let reloads = 0;
  const answer = await handleTmdbKeyPhoneRequest(post(` ${KEY}\n`), () => (reloads += 1));
  assert.deepEqual(answer, { json: { status: "saved" } });
  assert.equal(readPersonalTmdbKey(), KEY);
  assert.equal(reloads, 0, "the phone is answered before the app reloads");
  context.mock.timers.tick(2000);
  assert.equal(reloads, 1);
});

test("a wrong key leaves the saved one alone and tells the phone why", async () => {
  store.clear();
  tmdbAnswers(200);
  const typo = await handleTmdbKeyPhoneRequest(post("too-short"));
  assert.equal(typo.status, 400);
  assert.match(typo.json.message, /32 letters/);
  assert.equal((await handleTmdbKeyPhoneRequest({ ...post(""), body: null })).status, 400);
  tmdbAnswers(401);
  const refused = await handleTmdbKeyPhoneRequest(post(KEY));
  assert.match(refused.json.message, /doesn't accept/);
  assert.equal(readPersonalTmdbKey(), "");
});

test("the phone can't read the saved key", async () => {
  store.set("nuvioIptv.tmdbKey.v1", KEY);
  assert.ok(!buildTmdbKeyPage({}).includes(KEY));
  const read = await handleTmdbKeyPhoneRequest({ method: "GET", path: "/api/key", body: null });
  assert.equal(read.status, 404);
  assert.ok(!JSON.stringify(read).includes(KEY));
});

test("the page works through the TV's own service", async () => {
  store.clear();
  tmdbAnswers(200);
  const token = "a".repeat(64);
  const session = await phone.start({ token, html: buildTmdbKeyPage({}) });
  try {
    const base = `http://127.0.0.1:${session.port}/${token}`;
    const page = await (await realFetch(`${base}/`)).text();
    const scripts = page.match(/<script nonce="a+">([\s\S]*?)<\/script>/g);
    assert.equal(scripts.length, 2);
    scripts.forEach((script) => new Function(script.replace(/<\/?script[^>]*>/g, "")));
    const call = realFetch(`${base}/api/key`, {
      method: "POST",
      body: JSON.stringify({ key: KEY })
    });
    let requests = [];
    for (let i = 0; i < 100 && !requests.length; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      requests = phone.read(token).requests;
    }
    const [{ id, method, path, body }] = requests;
    const answer = await handleTmdbKeyPhoneRequest(
      { method, path, body: JSON.parse(body) },
      () => {}
    );
    phone.respond(token, id, answer.status || 200, JSON.stringify(answer.json));
    assert.deepEqual(await (await call).json(), { status: "saved" });
    assert.equal(readPersonalTmdbKey(), KEY);
  } finally {
    phone.stop(token);
  }
});

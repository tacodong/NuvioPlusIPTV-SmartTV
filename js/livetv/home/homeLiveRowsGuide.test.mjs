import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => (storage.has(String(key)) ? storage.get(String(key)) : null),
  setItem: (key, value) => storage.set(String(key), String(value)),
  removeItem: (key) => storage.delete(String(key))
};
const { LiveTvGuide } = await import("../data/liveTvGuide.js");

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const stamp = (ms) => `${new Date(ms).toISOString().replace(/[-:T]/g, "").slice(0, 14)} +0000`;
const HOUR = 3600000;

test("Home reads only its own channels' next hours from a playlist's guide", async () => {
  const now = Date.now();
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    let xml = "<tv>";
    for (const id of ["one", "two", "other"])
      for (const hour of [-1, 0, 1, 20])
        xml += `<programme start="${stamp(now + hour * HOUR - 60000)}" stop="${stamp(now + (hour + 1) * HOUR - 60000)}" channel="${id}"><title>${id} ${hour}</title></programme>`;
    return new Response(`${xml}</tv>`, { status: 200 });
  };
  const source = { id: "s1", type: "m3u", url: "http://127.0.0.1/list" };
  const channel = (id) => ({ id: `m3u:${id}`, sourceId: "s1", name: id, tvgId: id, epgId: id });
  const channels = ["one", "two", "other"].map(channel);
  const data = { sourceId: "s1", epgUrl: "http://127.0.0.1/guide.xml", channels };
  const loaded = new Promise((resolve) => {
    const undo = LiveTvGuide.subscribe(() => {
      if (!LiveTvGuide.programmesFor(channels[0]).length) return;
      undo();
      resolve();
    });
  });
  LiveTvGuide.attachHome(source, data, channels.slice(0, 2));
  await loaded;
  const titles = LiveTvGuide.programmesFor(channels[0]).map((entry) => entry.title);
  assert.ok(titles.includes("one 0"));
  assert.ok(!titles.includes("one 20"), "not the whole day");
  assert.equal(LiveTvGuide.programmesFor(channels[2]).length, 0, "not other channels");
  // Asking again, or coming back to Home, doesn't download it again.
  LiveTvGuide.attachHome(source, data, channels.slice(0, 1));
  LiveTvGuide.leaveHome();
  LiveTvGuide.attachHome(source, data, channels.slice(0, 2));
  assert.equal(requests, 1);
});

test("Home gets listings itself when the guide's own are old or failed", async () => {
  const realNow = Date.now;
  const source = { id: "s2", type: "m3u", url: "http://127.0.0.1/list" };
  const channels = [{ id: "m3u:a", sourceId: "s2", name: "a", tvgId: "a", epgId: "a" }];
  const data = { sourceId: "s2", epgUrl: "http://127.0.0.1/guide2.xml", channels };
  let title = "";
  globalThis.fetch = async () => {
    if (!title) throw new Error("offline");
    const now = Date.now();
    return new Response(
      `<tv><programme start="${stamp(now - 60000)}" stop="${stamp(now + HOUR)}" channel="a"><title>${title}</title></programme></tv>`,
      { status: 200 }
    );
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
  const showing = () => LiveTvGuide.programmesFor(channels[0]).map((entry) => entry.title);
  try {
    LiveTvGuide.attach(source, data);
    await settle();
    assert.deepEqual(showing(), []);
    title = "Recovered";
    LiveTvGuide.attachHome(source, data, channels);
    await settle();
    assert.deepEqual(showing(), ["Recovered"]);
    LiveTvGuide.attach(source, data);
    await settle();
    title = "Next day";
    Date.now = () => realNow() + 24 * HOUR;
    LiveTvGuide.attachHome(source, data, channels);
    await settle();
    assert.deepEqual(showing(), ["Next day"]);
  } finally {
    Date.now = realNow;
  }
});

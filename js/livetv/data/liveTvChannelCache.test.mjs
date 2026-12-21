import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { LiveTvChannelCache, playlistSignature } from "./liveTvChannelCache.js";
import { ALL_CHANNELS_GROUP, LiveTvRepository, PLAYLIST_REFRESH_MS } from "./liveTvRepository.js";

const realRead = LiveTvChannelCache.read;
const realWrite = LiveTvChannelCache.write;

function savedRecord(names, savedAt) {
  const channels = names.map((name, index) => ({ id: `c${index}`, name, group: "News" }));
  return {
    savedAt,
    channels,
    groups: [
      { id: ALL_CHANNELS_GROUP, name: "All channels", count: channels.length },
      { id: "News", name: "News", count: channels.length }
    ],
    account: null,
    epgUrl: ""
  };
}

async function withPlaylist(run) {
  let requests = 0;
  const server = http.createServer((request, response) => {
    requests += 1;
    response.end(
      [
        "#EXTM3U",
        '#EXTINF:-1 group-title="News",One',
        "http://p/1.ts",
        '#EXTINF:-1 group-title="News",Two',
        "http://p/2.ts",
        '#EXTINF:-1 group-title="News",Three',
        "http://p/3.ts"
      ].join("\n")
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${server.address().port}/list.m3u`;
  try {
    await run({ id: "m1", type: "m3u", url }, () => requests);
  } finally {
    LiveTvRepository.forget();
    LiveTvChannelCache.read = realRead;
    LiveTvChannelCache.write = realWrite;
    await new Promise((resolve) => server.close(resolve));
  }
}

test("a saved list less than a day old opens without downloading the playlist", async () => {
  await withPlaylist(async (source, requests) => {
    LiveTvChannelCache.read = async () => savedRecord(["Saved"], Date.now() - 60 * 1000);
    const loaded = await LiveTvRepository.load(source);
    assert.equal(loaded.fromCache, true);
    assert.deepEqual(
      loaded.channels.map((c) => c.name),
      ["Saved"]
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(requests(), 0);
  });
});

test("a saved list over a day old opens at once and is replaced in the background", async () => {
  await withPlaylist(async (source, requests) => {
    LiveTvChannelCache.read = async () =>
      savedRecord(["Old"], Date.now() - PLAYLIST_REFRESH_MS - 1000);
    LiveTvChannelCache.write = async () => true;
    const refreshed = new Promise((resolve) => {
      const stop = LiveTvRepository.onRefresh((data) => {
        stop();
        resolve(data);
      });
    });
    const loaded = await LiveTvRepository.load(source);
    assert.deepEqual(
      loaded.channels.map((c) => c.name),
      ["Old"]
    );
    const data = await refreshed;
    assert.deepEqual(
      data.channels.map((c) => c.name),
      ["One", "Two", "Three"]
    );
    assert.equal(LiveTvRepository.getLoaded(source.id), data);
    assert.equal(requests(), 1);
  });
});

test("reloading on purpose skips the saved list", async () => {
  await withPlaylist(async (source, requests) => {
    LiveTvChannelCache.read = async () => savedRecord(["Saved"], Date.now());
    LiveTvChannelCache.write = async () => true;
    const loaded = await LiveTvRepository.load(source, { force: true });
    assert.equal(loaded.fromCache, undefined);
    assert.equal(loaded.channels.length, 3);
    assert.equal(requests(), 1);
  });
});

test("a playlist's saved list stops matching once its address or login changes", () => {
  const source = { type: "xtream", server: "http://a", username: "u", password: "p" };
  assert.equal(playlistSignature(source), playlistSignature({ ...source }));
  assert.notEqual(playlistSignature(source), playlistSignature({ ...source, password: "q" }));
  assert.notEqual(playlistSignature(source), playlistSignature({ ...source, server: "http://b" }));
  assert.equal(playlistSignature(source).includes("p"), false);
});

test("without IndexedDB the cache quietly has nothing", async () => {
  assert.equal(await realRead({ id: "x", type: "m3u", url: "http://a" }), null);
  assert.equal(await realWrite({ id: "x" }, { channels: [], groups: [] }), false);
});

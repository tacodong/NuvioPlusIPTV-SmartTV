import test from "node:test";
import assert from "node:assert/strict";
import { LiveTvSources } from "./liveTvSources.js";
import { LiveTvRepository } from "./liveTvRepository.js";
import { LiveTvGuide } from "./liveTvGuide.js";
import { LiveTvChannelCache, playlistSignature } from "./liveTvChannelCache.js";
import { LiveTvChannelPrefs } from "./liveTvChannelPrefs.js";

const primary = {
  id: "first",
  type: "xtream",
  server: "https://first.test",
  username: "u",
  password: "p"
};
const sport = { ...primary, id: "sport", server: "https://sport.test", sportsOnly: true };
function record(source) {
  return {
    channels: [{ id: "xt:7", streamId: "7", name: source.id, group: "Sport" }],
    groups: [],
    savedAt: Date.now(),
    account: { formats: [source.sportsOnly ? "m3u8" : "ts"] }
  };
}

function setup(t) {
  const values = new Map();
  const old = globalThis.localStorage;
  globalThis.localStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value)
  };
  t.after(() => {
    globalThis.localStorage = old;
    LiveTvRepository.forget();
    LiveTvGuide.forget();
    LiveTvGuide.removeSports(sport.id);
  });
}

test("Sports sources start with the normal active playlist and contain no repeats", (t) => {
  setup(t);
  LiveTvSources.replaceAll([sport, primary, sport]);
  LiveTvSources.setActive(sport.id);
  assert.equal(LiveTvSources.getActive().id, primary.id);
  assert.deepEqual(
    LiveTvSources.forSports().map(({ id }) => id),
    [primary.id, sport.id]
  );
  LiveTvSources.replaceAll([sport]);
  assert.equal(LiveTvSources.getActive().id, sport.id);
  assert.equal(LiveTvSources.forSports().length, 1);
  LiveTvSources.replaceAll([{ ...sport, sportsOnly: undefined }], { fromSync: true });
  assert.equal(LiveTvSources.getActive().sportsOnly, undefined);
});

test("Sports snapshots preserve active identity, version and playlist-specific playback and guide", async (t) => {
  setup(t);
  t.mock.method(LiveTvChannelCache, "read", async (source) => record(source));
  t.mock.method(globalThis, "fetch", async (url) => {
    const name = new URL(url).hostname;
    const now = Math.floor(Date.now() / 1000);
    return Response.json({
      epg_listings: [
        { title: `Listings for ${name}`, start_timestamp: now - 30, stop_timestamp: now + 30 }
      ]
    });
  });
  LiveTvSources.replaceAll([primary]);
  await LiveTvRepository.loadForSports();
  const active = LiveTvRepository.getLoaded(primary.id);
  assert.equal(LiveTvRepository.sportsChannels().channels, active.channels);
  LiveTvSources.replaceAll([primary, sport]);
  await LiveTvRepository.loadForSports();
  assert.equal(LiveTvRepository.getLoaded(primary.id), active);
  const snapshot = LiveTvRepository.sportsChannels();
  const [one, two] = snapshot.channels;
  assert.equal(one, active.channels[0]);
  assert.deepEqual(
    [one.id, one.sourceId, two.id, two.sourceId],
    ["xt:7", "first", "sport/xt:7", "sport"]
  );
  assert.equal(LiveTvRepository.sportsChannels().channels, snapshot.channels);
  assert.equal(
    LiveTvRepository.sportsChannels({ includeHidden: true }).channels,
    snapshot.channels
  );
  assert.match(LiveTvRepository.playbackParams(primary, one).streamUrl, /\.ts$/);
  assert.match(LiveTvRepository.playbackParams(sport, two).streamUrl, /\.m3u8$/);
  LiveTvChannelPrefs.update(sport.id, "groups", "Sport", { hidden: true });
  const filtered = LiveTvRepository.sportsChannels();
  assert.notEqual(filtered.version, snapshot.version);
  assert.deepEqual(filtered.channels, [one]);
  assert.equal(LiveTvRepository.isHidden(two), true);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error("Guide did not arrive"));
    }, 1000);
    const unsubscribe = LiveTvGuide.subscribe(() => {
      if (!LiveTvGuide.programmesFor(one)?.length || !LiveTvGuide.programmesFor(two)?.length)
        return;
      clearTimeout(timer);
      unsubscribe();
      resolve();
    });
    LiveTvGuide.request([one, two]);
  });
  assert.equal(LiveTvGuide.programmesFor(one)[0].title, "Listings for first.test");
  assert.equal(LiveTvGuide.programmesFor(two)[0].title, "Listings for sport.test");
});

test("superseded loads cannot overwrite a newer saved lineup", async (t) => {
  setup(t);
  let release;
  const old = new Promise((resolve) => {
    release = resolve;
  });
  t.mock.method(LiveTvChannelCache, "read", (source) =>
    source.lineupM3uUrl ? Promise.resolve(record(source)) : old
  );
  const obsolete = LiveTvRepository.load(primary);
  const newest = LiveTvRepository.load({ ...primary, lineupM3uUrl: "https://example.test/lineup" });
  const expected = await newest;
  release(record(primary));
  assert.equal(await obsolete, expected);
  assert.equal(LiveTvRepository.getLoaded(primary.id), expected);
});

test("unused new source options keep the old playlist cache signature", () => {
  const text = ["xtream", "", "https://first.test", "u", "p", "", ""].join("\u0001");
  let hash = 0x811c9dc5;
  for (const char of text) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193) >>> 0;
  const signature = `${text.length}:${hash.toString(16)}`;
  assert.equal(playlistSignature(primary), signature);
  assert.equal(
    playlistSignature({ ...primary, sportsOnly: false, xtreamBackupHosts: [], lineupM3uUrl: "" }),
    signature
  );
  for (const change of [
    { sportsOnly: true },
    { xtreamBackupHosts: ["https://backup.test"] },
    { lineupM3uUrl: "https://example.test/lineup" }
  ]) {
    assert.notEqual(playlistSignature({ ...primary, ...change }), signature);
  }
});

test("a Sports download is cached with original ids and works on the next load", async (t) => {
  setup(t);
  LiveTvRepository.removeSaved(sport.id);
  let saved;
  let calls = 0;
  t.mock.method(LiveTvChannelCache, "read", async (source) =>
    source.id === sport.id ? structuredClone(saved) : record(source)
  );
  t.mock.method(LiveTvChannelCache, "write", async (source, data) => {
    if (source.id === sport.id) saved = { ...structuredClone(data), savedAt: Date.now() };
    return true;
  });
  t.mock.method(globalThis, "fetch", async (url) => {
    calls += 1;
    const action = new URL(url).searchParams.get("action");
    if (action === "get_live_streams")
      return Response.json([{ stream_id: 7, name: "Sports archive" }]);
    if (action === "get_live_categories") return Response.json([]);
    return Response.json({ user_info: { auth: 1, allowed_output_formats: ["m3u8"] } });
  });
  LiveTvSources.replaceAll([primary, sport]);
  await LiveTvRepository.loadForSports();
  assert.equal(saved.channels[0].id, "xt:7");
  assert.equal(LiveTvRepository.sportsChannels().channels[1].id, "sport/xt:7");
  const downloaded = calls;
  LiveTvSources.replaceAll([primary]);
  await LiveTvRepository.loadForSports();
  LiveTvSources.replaceAll([primary, sport]);
  await LiveTvRepository.loadForSports();
  assert.equal(LiveTvRepository.sportsChannels().channels[1].id, "sport/xt:7");
  assert.equal(calls, downloaded);
  LiveTvSources.replaceAll([sport]);
  await LiveTvRepository.loadForSports();
  assert.equal(LiveTvRepository.getLoaded(sport.id).channels[0].id, "xt:7");
  assert.equal(calls, downloaded);
});

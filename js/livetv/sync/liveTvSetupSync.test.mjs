import test from "node:test";
import assert from "node:assert/strict";
import {
  mergePlaylists,
  readCloudPlaylists,
  sourceFingerprint,
  toCloudPlaylist,
  toTvSource,
  withCloudPlaylists
} from "./liveTvSetupSync.js";

const xtreamRaw = {
  id: "p1",
  name: "Strong",
  url: "",
  enabled: true,
  userAgent: "",
  xtreamServer: "http://strong.example:80",
  xtreamUsername: "me",
  xtreamPassword: "secret",
  importLive: true,
  importVod: true,
  catchupTimezone: "Europe/London",
  guidesOff: ["g1"]
};
const m3uRaw = { id: "p2", name: "Free", url: "http://free.example/list.m3u", enabled: true };
const stalkerRaw = { id: "p3", name: "Portal", sourceType: "stalker", stalkerConfig: { mac: "x" } };

function baseOf(sources) {
  return Object.fromEntries(sources.map((source) => [source.id, sourceFingerprint(source)]));
}

test("Android's playlist entries read as this app's sources, and unknown kinds are left out", () => {
  assert.deepEqual(toTvSource(xtreamRaw), {
    id: "p1",
    name: "Strong",
    userAgent: "",
    type: "xtream",
    server: "http://strong.example:80",
    username: "me",
    password: "secret"
  });
  assert.equal(toTvSource(m3uRaw).type, "m3u");
  assert.equal(toTvSource(stalkerRaw), null);
  assert.equal(toTvSource({ ...m3uRaw, enabled: false }), null);
});

test("the saved setup keeps every other key, and playlists stay a JSON string", () => {
  const data = {
    favorites: { t: "s", v: ["a"] },
    playlists: { t: "str", v: JSON.stringify([m3uRaw]) }
  };
  assert.deepEqual(readCloudPlaylists(data), [m3uRaw]);
  const next = withCloudPlaylists(data, [xtreamRaw]);
  assert.deepEqual(next.favorites, data.favorites);
  assert.equal(typeof next.playlists.v, "string");
  assert.deepEqual(readCloudPlaylists(next), [xtreamRaw]);
  assert.deepEqual(readCloudPlaylists({ playlists: { t: "str", v: "not json" } }), null);
  assert.deepEqual(readCloudPlaylists({}), []);
});

test("a TV with no playlists takes the saved ones", () => {
  const result = mergePlaylists({ base: null, local: [], remote: [xtreamRaw, m3uRaw, stalkerRaw] });
  assert.deepEqual(
    result.local.map((s) => s.id),
    ["p1", "p2"]
  );
  assert.equal(result.localChanged, true);
  assert.equal(result.remoteChanged, false);
});

test("the first sync matches the same playlist by address instead of doubling it", () => {
  const local = [
    {
      id: "src-1",
      type: "xtream",
      name: "Strong",
      server: "HTTP://strong.example/",
      username: "me",
      password: "secret",
      userAgent: ""
    },
    { id: "src-2", type: "m3u", name: "Mine", url: "http://mine.example/a.m3u" }
  ];
  const result = mergePlaylists({ base: null, local, remote: [xtreamRaw] });
  assert.deepEqual(result.renamed, { "src-1": "p1" });
  assert.deepEqual(
    result.local.map((s) => s.id),
    ["p1", "src-2"]
  );
  assert.deepEqual(
    result.remote.map((raw) => raw.id),
    ["p1", "src-2"]
  );
  assert.equal(result.remote[1].url, "http://mine.example/a.m3u");
  assert.equal(result.remote[1].importLive, true);
});

test("adds and removals carry over in both directions", () => {
  const p1 = toTvSource(xtreamRaw);
  const p2 = toTvSource(m3uRaw);
  const base = baseOf([p1, p2]);
  // This TV removed p2 and added p4; another device added p5.
  const p4 = { id: "p4", type: "m3u", name: "New here", url: "http://four.example" };
  const p5raw = { id: "p5", name: "New there", url: "http://five.example" };
  const result = mergePlaylists({
    base,
    local: [p1, p4],
    remote: [xtreamRaw, m3uRaw, stalkerRaw, p5raw]
  });
  assert.deepEqual(result.local.map((s) => s.id).sort(), ["p1", "p4", "p5"]);
  assert.deepEqual(
    result.remote.map((raw) => raw.id),
    ["p1", "p3", "p5", "p4"]
  );
  assert.equal(result.remoteChanged, true);
  assert.equal(result.localChanged, true);
  // A removal on another device removes it here.
  const gone = mergePlaylists({ base, local: [p1, p2], remote: [xtreamRaw] });
  assert.deepEqual(
    gone.local.map((s) => s.id),
    ["p1"]
  );
  assert.equal(gone.remoteChanged, false);
});

test("an edit wins over an unchanged side, the saved copy wins a clash, and other fields survive", () => {
  const p1 = toTvSource(xtreamRaw);
  const base = baseOf([p1]);
  const editedHere = { ...p1, password: "new" };
  const mine = mergePlaylists({ base, local: [editedHere], remote: [xtreamRaw] });
  assert.equal(mine.remote[0].xtreamPassword, "new");
  assert.equal(mine.remote[0].catchupTimezone, "Europe/London");
  assert.deepEqual(mine.remote[0].guidesOff, ["g1"]);
  assert.equal(mine.remote[0].importVod, true);

  const editedThere = { ...xtreamRaw, name: "Strong 2" };
  const theirs = mergePlaylists({ base, local: [p1], remote: [editedThere] });
  assert.equal(theirs.local[0].name, "Strong 2");
  assert.equal(theirs.remoteChanged, false);

  const both = mergePlaylists({ base, local: [editedHere], remote: [editedThere] });
  assert.equal(both.local[0].name, "Strong 2");
  assert.equal(both.local[0].password, "secret");
});

test("a new TV playlist is saved in Android's shape", () => {
  const raw = toCloudPlaylist({
    id: "src-9",
    type: "xtream",
    name: "",
    server: "http://s",
    username: "u",
    password: "p"
  });
  assert.equal(raw.sourceType, "xtream");
  assert.equal(raw.name, "Xtream");
  assert.equal(raw.xtreamServer, "http://s");
  assert.equal(raw.enabled, true);
  assert.equal(raw.importLive, true);
  assert.equal(raw.importVod, false);
  assert.deepEqual(toTvSource(raw), {
    id: "src-9",
    name: "Xtream",
    userAgent: "",
    type: "xtream",
    server: "http://s",
    username: "u",
    password: "p"
  });
});

test("Sports only, backup servers and the channel lineup sync under Android's names", () => {
  const raw = {
    ...xtreamRaw,
    sportsOnly: true,
    xtreamBackupHosts: ["http://two.example", " "],
    lineupM3uUrl: "http://lineup.example/tv.m3u"
  };
  const source = toTvSource(raw);
  assert.equal(source.sportsOnly, true);
  assert.deepEqual(source.xtreamBackupHosts, ["http://two.example"]);
  assert.equal(source.lineupM3uUrl, "http://lineup.example/tv.m3u");

  // Synced by a version that didn't know them: they arrive, nothing is sent back.
  const before = toTvSource(xtreamRaw);
  const arrived = mergePlaylists({ base: baseOf([before]), local: [before], remote: [raw] });
  assert.equal(arrived.local[0].sportsOnly, true);
  assert.equal(arrived.remoteChanged, false);

  // Turned off on this TV: removed from the saved copy, and the lineup is cleared, not left out.
  const off = { ...before };
  const sent = mergePlaylists({ base: baseOf([source]), local: [off], remote: [raw] });
  assert.equal("sportsOnly" in sent.remote[0], false);
  assert.equal("xtreamBackupHosts" in sent.remote[0], false);
  assert.equal(sent.remote[0].lineupM3uUrl, "");
  assert.equal(sent.remote[0].catchupTimezone, "Europe/London");

  // Turned off on another device: turned off here too.
  const cleared = mergePlaylists({ base: baseOf([source]), local: [source], remote: [xtreamRaw] });
  assert.equal(Boolean(cleared.local[0].sportsOnly), false);
  assert.equal(cleared.local[0].lineupM3uUrl, undefined);

  // A playlist without them has the same fingerprint as before.
  assert.equal(JSON.parse(sourceFingerprint(before)).length, 6);
});

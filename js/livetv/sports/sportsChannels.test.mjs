// Stream checks, channel order, regions and your own channel picks for a
// Sports game page (Android probe/*, SportsChannelSort, SportsChannelRegion,
// SportsPickedChannels, ChannelPickerSearch).
import test from "node:test";
import assert from "node:assert/strict";

import {
  ProbeStatus,
  SportsProbeAccounts,
  SportsProbeCache,
  bestChannelKey,
  checkSummary,
  needsRecheck,
  probeFrameRate,
  probeHistoryKey,
  probeResult,
  probeStatusLine,
  sportsGameChannelRows,
  sportsRowQuality
} from "./sportsProbe.js";
import {
  TsAnalyzer,
  chooseVariant,
  createProbeEngine,
  parseH264Sps,
  parsePlaylist,
  resolveUrl,
  sniffFormat
} from "./sportsProbeEngine.js";
import { SportsProbeQueue } from "./sportsProbeQueue.js";
import {
  ENGLISH,
  channelRegionCode,
  regionChoicesFor,
  regionIncludes,
  regionShortName,
  regionView
} from "./sportsChannelRegion.js";
import {
  channelSort,
  moved,
  orderCustomized,
  qualityOrder,
  sourceOrder,
  sourceOrderChange
} from "./sportsChannelSort.js";
import {
  applyPicks,
  blockChange,
  channelIndex,
  channelPickerSearch,
  pickChange,
  pickKey,
  pickedMatches,
  picksSignature,
  resultsFor,
  teamChannelKey,
  withPicks
} from "./sportsPickedChannels.js";
import { preferenceRank } from "./sportsMatcher.js";

const NOW = Date.UTC(2026, 11, 21, 18, 0, 0);
const ch = (id, name, group = "", extra = {}) => ({ id, name, group, ...extra });
const match = (channel, score = 90, quality = null) => ({
  channel,
  score,
  how: "test",
  program: null,
  quality: quality || { height: 0, frameRate: 0, label: "" }
});
const ok = (fields = {}) => probeResult(ProbeStatus.WORKING, { checkedAtMs: NOW, ...fields });
const bad = (fields = {}) =>
  probeResult(ProbeStatus.UNAVAILABLE, { checkedAtMs: NOW, detail: "HTTP 404", ...fields });

// ---- presentation -------------------------------------------------------------------

test("check summary reads like Brian's", () => {
  assert.equal(checkSummary([null, null], NOW), null);
  assert.deepEqual(checkSummary([probeResult(ProbeStatus.QUEUED), null], NOW), {
    text: "Checking channels…",
    tone: "dim"
  });
  const eight = [ok(), ok(), ok(), ok(), ok(), ok(), ok(), ok()];
  assert.deepEqual(checkSummary(eight, NOW + 2 * 60000), {
    text: "All 8 working · checked 2m ago",
    tone: "good"
  });
  const six = [ok(), ok(), ok(), ok(), ok(), ok(), bad(), bad()];
  assert.deepEqual(checkSummary(six, NOW + 30000), {
    text: "6 of 8 working · checked just now",
    tone: "warn"
  });
  const unchecked = [ok()].concat([null, null, null, null, null, null, null]);
  assert.equal(checkSummary(unchecked, NOW).text, "1 working · 7 not checked · checked just now");
  const notChecked = [probeResult(ProbeStatus.UNVERIFIED, { checkedAtMs: NOW })].concat([
    null,
    null,
    null,
    null,
    null,
    null
  ]);
  assert.equal(checkSummary(notChecked, NOW).text, "7 not checked · checked just now");
  assert.equal(checkSummary([ok()], NOW).text, "Working · checked just now");
});

test("a card's check line", () => {
  assert.deepEqual(probeStatusLine(bad(), NOW + 3 * 60000), {
    text: "Unavailable · HTTP 404 · 3m ago",
    tone: "bad"
  });
  assert.equal(probeStatusLine(ok(), NOW).text, "Working · Size unknown");
  assert.equal(probeStatusLine(ok({ height: 1080 }), NOW).tone, "good");
  assert.equal(
    probeStatusLine(
      probeResult(ProbeStatus.UNVERIFIED, { detail: "Timed out", checkedAtMs: NOW }),
      NOW + 7200000
    ).text,
    "Unverified · Timed out · 2h ago"
  );
  assert.equal(probeStatusLine(null, NOW).text, "Not checked");
  assert.equal(needsRecheck(null), true);
  assert.equal(needsRecheck(ok()), false);
  assert.equal(needsRecheck(probeResult(ProbeStatus.DEFERRED, { waitingForAccount: true })), false);
});

test("row quality prefers what was measured", () => {
  const m = match(ch("a", "UK: Sky Sports Main Event FHD"));
  const named = sportsRowQuality(m, null);
  assert.equal(named.tier, "FHD");
  assert.equal(named.sizeMeasured, false);
  const measured = sportsRowQuality(m, ok({ width: 1280, height: 720, frameRate: 50 }));
  assert.equal(measured.tier, "HD");
  assert.equal(measured.label, "1280×720 · 50 fps");
  assert.equal(measured.rateBadge, "50fps");
  assert.equal(measured.sizeMeasured && measured.rateMeasured, true);
  assert.equal(sportsRowQuality(match(ch("b", "ESPN")), null), null);
});

test("BEST goes to the biggest working picture, only when it stands out", () => {
  const a = match(ch("a", "ESPN HD"));
  const b = match(ch("b", "ESPN FHD"));
  const c = match(ch("c", "ESPN 4K"));
  const checks = new Map([["c", bad()]]);
  assert.equal(bestChannelKey([a, b, c], checks), "b");
  assert.equal(bestChannelKey([a], new Map()), null);
  assert.equal(bestChannelKey([a, match(ch("d", "ESPN 2 HD"))], new Map()), null);
});

test("frame rate from presentation times, steady cadence only", () => {
  const step = 20000; // 50 fps in µs
  const times = [];
  for (let i = 0; i < 24; i += 1) times.push(1000000 + i * step);
  // B-frames arrive out of order.
  const shuffled = times.slice(0, 6).concat([times[8], times[6], times[7]]).concat(times.slice(9));
  assert.equal(Math.round(probeFrameRate(shuffled)), 50);
  assert.equal(probeFrameRate(times.slice(0, 8)), 0);
  const ragged = times.map((t, i) => (i === 10 ? t + 9000 : t));
  assert.equal(probeFrameRate(ragged), 0);
});

// ---- order ------------------------------------------------------------------------

test("working feeds first, then quality; broken ones last", () => {
  const a = match(ch("a", "ESPN HD"));
  const b = match(ch("b", "ESPN FHD"));
  const c = match(ch("c", "ESPN SD"));
  const groups = [[a, b, c]];
  const checks = new Map([
    ["a", ok({ height: 720 })],
    ["b", bad()],
    ["c", ok({ height: 576 })]
  ]);
  const rows = sportsGameChannelRows(groups, checks, true, true, null);
  assert.deepEqual(
    rows.map((r) => r[0].channel.id),
    ["a", "c", "b"]
  );
  // Checks off, best first: every feed its own row by quality.
  const byQuality = sportsGameChannelRows(groups, new Map(), false, true, null);
  assert.deepEqual(
    byQuality.map((r) => r[0].channel.id),
    ["b", "a", "c"]
  );
  // Neither: the groups as they came.
  assert.equal(sportsGameChannelRows(groups, new Map(), false, false, null), groups);
});

test("your channel order: picks stay first, then quality order and groups", () => {
  const settings = { backupQualityOrder: "FHD,4K,HD,SD,?", preferredGroups: ["UK Sports"] };
  const sort = channelSort(settings);
  assert.equal(sort.enabled, true);
  const pick = match(ch("p", "My Pick SD"), 200);
  const uhd = match(ch("u", "Sky 4K", "UK Sports"));
  const fhd = match(ch("f", "Sky FHD", "Other"));
  const fhdUk = match(ch("g", "Sky FHD", "uk  sports"));
  const out = sort.ordered([uhd, fhd, pick, fhdUk]);
  assert.deepEqual(
    out.map((m) => m.channel.id),
    ["p", "g", "f", "u"]
  );
  assert.equal(channelSort({}).enabled, false);
  assert.deepEqual(qualityOrder({ backupQualityOrder: "HD,bogus" }), [
    "HD",
    "4K",
    "FHD",
    "SD",
    "?"
  ]);
  assert.deepEqual(moved(["a", "b", "c"], 2, -1), ["a", "c", "b"]);
  assert.equal(moved(["a"], 0, -1), null);
});

test("your channel order: the playlist or add-on you put first leads", () => {
  const from = (id, name, sourceId, extra) =>
    match({ ...ch(id, name, "Sports"), sourceId, ...extra });
  const mainUhd = from("a", "Sky 4K", "main");
  const mainHd = from("b", "Sky HD", "main");
  const second = from("c", "Sky HD", "second");
  const addon = from("d", "Sky FHD", "addon:sports", { sourceName: "Games" });
  const pick = { ...from("e", "Mine SD", "main"), score: 200 };
  const list = [mainUhd, mainHd, second, addon, pick];
  const ids = (settings) =>
    channelSort(settings)
      .ordered(list)
      .map((m) => m.channel.id);
  const settings = { backupSourceOrder: "addon|Games\nsecond" };
  assert.equal(orderCustomized(settings), true);
  // Your own pick stays on top; playlists not in the order come last, as they were.
  assert.deepEqual(ids(settings), ["e", "d", "c", "a", "b"]);
  // Quality only decides inside a playlist.
  assert.deepEqual(ids({ backupSourceOrder: "second\nmain", backupQualityOrder: "HD,4K" }), [
    "e",
    "c",
    "b",
    "a",
    "d"
  ]);
  // A game with too many channels keeps the preferred playlist's first.
  const rank = preferenceRank({ ...settings, preferredGroups: ["Sports"] }, "en");
  assert.ok(rank(addon.channel) > rank(second.channel));
  assert.ok(rank(second.channel) > rank(mainUhd.channel));
});

test("your channel order: moving playlists keeps the places of ones not shown", () => {
  assert.deepEqual(sourceOrder({}, ["main", "addon|Games"]), ["main", "addon|Games"]);
  const settings = { backupSourceOrder: "gone\nmain\nsecond" };
  assert.deepEqual(sourceOrder(settings, ["new", "second", "main"]), ["main", "second", "new"]);
  assert.deepEqual(sourceOrderChange(settings, ["second", "main", "new"]), {
    backupSourceOrder: "gone\nsecond\nmain\nnew"
  });
});

// ---- regions -----------------------------------------------------------------------

test("channels from a region", () => {
  assert.equal(channelRegionCode(ch("1", "UK: Sky Sports 1")), "UK");
  assert.equal(channelRegionCode(ch("2", "ESPN", "USA Sports")), "US");
  assert.equal(channelRegionCode(ch("3", "ES: DAZN LaLiga")), "lang:es");
  assert.equal(channelRegionCode(ch("4", "beIN Sports [FR]")), "lang:fr");
  assert.equal(channelRegionCode(ch("5", "Sky Sports")), null);
  assert.equal(regionIncludes("UK", ENGLISH), true);
  assert.equal(regionIncludes("lang:es", ENGLISH), false);
  assert.equal(regionShortName("US"), "USA");
  assert.deepEqual(regionChoicesFor(["UK", "UK", "US", "lang:es", null], ""), [
    [ENGLISH, 3],
    ["UK", 2],
    ["US", 1],
    ["lang:es", 1]
  ]);
  assert.deepEqual(regionChoicesFor(["UK"], "lang:fr"), [
    ["UK", 1],
    ["lang:fr", 0]
  ]);
  const list = [
    match(ch("1", "UK: Sky Sports 1")),
    match(ch("2", "US: ESPN")),
    match(ch("3", "ES: DAZN"), 200)
  ];
  const view = regionView(list, "UK", false);
  assert.deepEqual(
    view.shown.map((m) => m.channel.id),
    ["1", "3"]
  );
  assert.equal(view.elsewhere, 1);
  assert.equal(regionView(list, "CA", false).noneInRegion, false);
  assert.equal(regionView([list[1]], "CA", false).noneInRegion, true);
});

// ---- picks -----------------------------------------------------------------------------

const GAME = {
  id: "401",
  leagueId: "soccer/eng.1",
  title: "Arsenal v Chelsea",
  startMs: NOW,
  broadcasts: ["Peacock", "USA Net"],
  away: { team: { id: "359", name: "Arsenal" } },
  home: { team: { id: "363", name: "Chelsea" } }
};

test("picks are saved by playlist, tvg-id and name and survive a rename", () => {
  const sky = ch("m3u:4", "Sky Sports Premier League HD", "UK", { tvgId: "skypl.uk" });
  const key = pickKey("src1", sky);
  assert.equal(key, "src1|skypl.uk|Sky Sports Premier League HD");
  const renamed = [
    ch("m3u:9", "UK: Sky Sports PL FHD", "UK", { tvgId: "skypl.uk" }),
    ch("m3u:10", "Other")
  ];
  assert.equal(channelIndex(renamed, "src1").find(key).id, "m3u:9");
  assert.equal(channelIndex(renamed, "src2").find(key), null);
  const xt = ch("xt:77", "ESPN", "", { streamId: "77" });
  assert.equal(
    channelIndex([ch("xt:77", "ESPN HD", "", { streamId: "77" })], "s").find(pickKey("s", xt)).id,
    "xt:77"
  );
});

test("Fix channel: picks join the game's list first, blocked ones leave it", () => {
  const sky = ch("m3u:1", "Sky Sports Main Event", "UK", { tvgId: "sky.me" });
  const peacock = ch("m3u:2", "Peacock 1", "US");
  const usa = ch("m3u:3", "USA Network HD", "US");
  const channels = [sky, peacock, usa];
  const index = channelIndex(channels, "s");
  let settings = {};
  settings = {
    ...settings,
    ...pickChange(settings, GAME, pickKey("s", sky), sky.id, { forTeam: GAME.away.team }, NOW)
  };
  assert.equal(settings.eventChannels["401"], `${pickKey("s", sky)}|${NOW}`);
  assert.equal(settings.teamChannels[teamChannelKey("soccer/eng.1", "359")], pickKey("s", sky));
  assert.equal(teamChannelKey("soccer/uefa.champions", "359"), "soccer|359");
  const picks = pickedMatches(GAME, index, settings);
  assert.equal(picks.length, 1);
  assert.equal(picks[0].score, 200);
  const found = [match(peacock, 90), match(usa, 62)];
  const list = withPicks(found, picks, GAME, settings, "en");
  assert.deepEqual(
    list.map((m) => m.channel.id),
    ["m3u:1", "m3u:2", "m3u:3"]
  );
  // "Not this channel" on Peacock, then on the pick.
  settings = { ...settings, ...blockChange(settings, GAME, pickKey("s", peacock), peacock.id) };
  settings = { ...settings, ...blockChange(settings, GAME, pickKey("s", sky), sky.id) };
  assert.deepEqual(settings.blocked, ["401|m3u:2", "401|m3u:1"]);
  assert.equal(settings.eventChannels["401"], undefined);
  assert.equal(settings.teamChannels[teamChannelKey("soccer/eng.1", "359")], undefined);
  const after = withPicks(found, pickedMatches(GAME, index, settings), GAME, settings, "en");
  assert.deepEqual(
    after.map((m) => m.channel.id),
    ["m3u:3"]
  );
  // A network pick: every Peacock game.
  const net = pickChange({}, GAME, pickKey("s", usa), usa.id, { forNetwork: "Peacock" }, NOW);
  assert.equal(
    net.networkChannels.peacock || Object.values(net.networkChannels)[0],
    pickKey("s", usa)
  );
  // Old one-game picks are dropped after three days.
  const old = pickChange(
    { eventChannels: { x: `k|${NOW - 4 * 86400000}` } },
    GAME,
    "k2",
    "id",
    {},
    NOW
  );
  assert.equal(old.eventChannels.x, undefined);
});

test("matcher step 4: your picks reach every game's matches (the hub's pill)", () => {
  const sky = ch("m3u:1", "Sky Sports Main Event", "UK", { tvgId: "sky.me" });
  const peacock = ch("m3u:2", "Peacock 1", "US");
  const channels = [sky, peacock];
  const later = { ...GAME, id: "402", startMs: NOW + 9 * 86400000 };
  const off = { ...GAME, id: "403", state: "OFF" };
  const other = { ...GAME, id: "404", away: null, home: null, broadcasts: [] };
  const events = [GAME, later, off, other];
  // Nothing picked: the matcher's answer is left alone.
  const plain = new Map([["401", [match(peacock, 90)]]]);
  assert.equal(applyPicks(plain, events, channels, "s", {}), plain);
  assert.deepEqual(
    plain.get("401").map((m) => m.channel.id),
    ["m3u:2"]
  );
  assert.equal(picksSignature({}), "");
  // A team pick: first for this game, and for the team's game next week too,
  // which the matcher didn't look at yet; never for a game that's off.
  const settings = pickChange(
    {},
    GAME,
    pickKey("s", sky),
    sky.id,
    { forTeam: GAME.away.team },
    NOW
  );
  const matches = new Map([["401", [match(peacock, 90)]]]);
  applyPicks(matches, events, channels, "s", settings, "en");
  assert.deepEqual(
    matches.get("401").map((m) => m.channel.id),
    ["m3u:1", "m3u:2"]
  );
  assert.equal(matches.get("401")[0].picked, true);
  assert.deepEqual(
    matches.get("402").map((m) => [m.channel.id, m.score]),
    [["m3u:1", 150]]
  );
  assert.equal(matches.has("403"), false);
  assert.equal(matches.has("404"), false);
  // The matcher's cache sees a new pick.
  assert.notEqual(picksSignature(settings), picksSignature({ ...settings, eventChannels: {} }));
  // "Not this channel" keeps it out, even as a team pick.
  const blocked = { ...settings, blocked: ["402|m3u:1"] };
  const again = applyPicks(new Map(), [later], channels, "s", blocked, "en");
  assert.equal((again.get("402") || []).length, 0);
});

test("the channel picker finds names from two letters", () => {
  const channels = [ch("1", "Sky Sports Main Event"), ch("2", "SKY SPORTS F1"), ch("3", "ESPN")];
  assert.deepEqual(channelPickerSearch(channels, "s").channels, []);
  const found = channelPickerSearch(channels, "sky sp");
  assert.deepEqual(
    found.channels.map((c) => c.id),
    ["1", "2"]
  );
  assert.deepEqual(resultsFor(found, "sky"), []);
  assert.equal(resultsFor(found, "sky sp").length, 2);
});

// ---- history and accounts -------------------------------------------------------------

test("history keeps completed checks for an hour", () => {
  const cache = new SportsProbeCache();
  const key = probeHistoryKey(["src", "m3u:1", "http://example.invalid/live/u/p/1.ts"]);
  assert.equal(key.indexOf("example"), -1);
  assert.equal(
    cache.remember(key, probeResult(ProbeStatus.QUEUED), NOW).status,
    ProbeStatus.QUEUED
  );
  assert.equal(cache.find(key, NOW), null);
  cache.remember(key, ok({ height: 1080 }), NOW);
  assert.equal(cache.find(key, NOW + 59 * 60000).height, 1080);
  assert.equal(cache.find(key, NOW + 61 * 60000), null);
  cache.recordBackup(key, NOW);
  assert.equal(cache.remember(key, ok(), NOW).failedOver, true);
});

test("accounts: a busy one-slot account holds the check", async () => {
  let reads = 0;
  let changed = 0;
  const accounts = new SportsProbeAccounts({
    readUsage: async () => {
      reads += 1;
      return { active: 1, max: 1 };
    },
    onUsageChanged: () => {
      changed += 1;
    }
  });
  const src = { id: "s" };
  assert.equal(accounts.holdReason(src, src), "Waiting for connection status");
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(accounts.holdReason(src, src), "Busy · check later");
  assert.equal(reads, 1);
  assert.equal(changed, 1);
  assert.equal(accounts.holdReason(src, null), "Waiting for connection status");
  accounts.reset();
});

// ---- the queue ---------------------------------------------------------------------------

function settle() {
  return new Promise((r) => setTimeout(r, 15));
}

test(
  "the queue checks one at a time, in order, and waits during playback",
  { timeout: 3000 },
  async (t) => {
    function watched(options) {
      let pending = null;
      const queue = new SportsProbeQueue({
        ...options,
        onChange() {
          pending?.();
        }
      });
      t.after(() => queue.close());
      return [
        queue,
        (condition) =>
          new Promise((resolve) => {
            pending = () => {
              if (condition()) {
                pending = null;
                resolve();
              }
            };
            pending();
          })
      ];
    }
    const order = [];
    let running = 0;
    let most = 0;
    let playing = false;
    const engine = {
      async check(channel) {
        running += 1;
        most = Math.max(most, running);
        order.push(channel.id);
        await new Promise((r) => setTimeout(r, 3));
        running -= 1;
        return channel.id === "b" ? bad() : ok({ height: 720 });
      }
    };
    const [queue, wait] = watched({
      engine,
      busy: () => playing,
      now: () => NOW,
      watchMs: 2
    });
    const list = [ch("a", "A"), ch("b", "B"), ch("c", "C")];
    queue.open("g1", list, false);
    assert.equal(order.length, 0, "manual checks wait for Recheck");
    assert.equal(queue.recheck("g1"), true);
    await wait(() => queue.results.get("c")?.status === ProbeStatus.WORKING);
    assert.deepEqual(order, ["a", "b", "c"]);
    assert.equal(most, 1);
    assert.equal(queue.results.get("b").status, ProbeStatus.UNAVAILABLE);
    assert.equal(
      checkSummary(
        list.map((c) => queue.results.get(c.id)),
        NOW
      ).text,
      "2 of 3 working · checked just now"
    );
    // Only the broken one goes again.
    assert.equal(queue.recheck("g1"), true);
    await wait(
      () => order.length === 4 && queue.results.get("b")?.status === ProbeStatus.UNAVAILABLE
    );
    assert.deepEqual(order, ["a", "b", "c", "b"]);
    // Another visit: the history answers without checking.
    const [again, waitAgain] = watched({ engine, now: () => NOW, cache: queue.cache, watchMs: 2 });
    again.open("g2", list, true);
    await waitAgain(() => again.results.get("a")?.status === ProbeStatus.WORKING);
    // Playback: nothing starts.
    playing = true;
    const [paused, waitPaused] = watched({
      engine,
      busy: () => playing,
      now: () => NOW,
      watchMs: 2
    });
    paused.open("g3", [ch("z", "Z")], true);
    await waitPaused(() => paused.blockedByPlayback);
    assert.equal(paused.results.get("z").detail, "Video playing");
    assert.equal(paused.blockedByPlayback, true);
    playing = false;
    paused.refresh();
    await waitPaused(() => paused.results.get("z")?.status === ProbeStatus.WORKING);
  }
);

test("a check in progress stops when playback starts", async () => {
  let playing = false;
  let aborted = false;
  const engine = {
    check(channel, { signal }) {
      return new Promise((resolve) => {
        signal.onCancel(() => {
          aborted = true;
        });
        setTimeout(() => resolve(ok()), 200);
      });
    }
  };
  const queue = new SportsProbeQueue({ engine, busy: () => playing, now: () => NOW, watchMs: 2 });
  queue.open("g", [ch("a", "A")], true);
  await settle();
  assert.equal(queue.results.get("a").status, ProbeStatus.CHECKING);
  playing = true;
  await settle();
  assert.equal(aborted, true);
  assert.equal(queue.results.get("a").detail, "Video playing");
  queue.dispose();
});

// ---- the stream check ---------------------------------------------------------------------

// Builds an H.264 SPS for a size (baseline profile, no cropping unless needed).
function bitsWriter() {
  const bits = [];
  return {
    u(n, v) {
      for (let i = n - 1; i >= 0; i -= 1) bits.push((v >> i) & 1);
    },
    ue(v) {
      const x = v + 1;
      const len = Math.floor(Math.log2(x));
      for (let i = 0; i < len; i += 1) bits.push(0);
      for (let i = len; i >= 0; i -= 1) bits.push((x >> i) & 1);
    },
    bytes() {
      const out = [];
      bits.push(1);
      while (bits.length % 8) bits.push(0);
      for (let i = 0; i < bits.length; i += 8) {
        let b = 0;
        for (let j = 0; j < 8; j += 1) b = b * 2 + bits[i + j];
        out.push(b);
      }
      return out;
    }
  };
}

function h264Sps(width, height) {
  const w = bitsWriter();
  w.u(8, 66);
  w.u(16, 0x001e);
  w.ue(0);
  w.ue(0); // log2_max_frame_num
  w.ue(0); // poc type 0
  w.ue(0);
  w.ue(1); // refs
  w.u(1, 0);
  const mbW = Math.ceil(width / 16);
  const mbH = Math.ceil(height / 16);
  w.ue(mbW - 1);
  w.ue(mbH - 1);
  w.u(1, 1); // frame_mbs_only
  w.u(1, 1); // direct_8x8
  const cropBottom = (mbH * 16 - height) / 2;
  if (cropBottom > 0) {
    w.u(1, 1);
    w.ue(0);
    w.ue(0);
    w.ue(0);
    w.ue(cropBottom);
  } else w.u(1, 0);
  w.u(1, 0); // vui
  return w.bytes();
}

test("H.264 SPS gives the picture size", () => {
  assert.deepEqual(parseH264Sps(h264Sps(1920, 1080)), { width: 1920, height: 1080 });
  assert.deepEqual(parseH264Sps(h264Sps(1280, 720)), { width: 1280, height: 720 });
});

// A tiny MPEG-TS stream: PAT, PMT (H.264 on PID 0x100), then frames at 50 fps.
function tsStream(frames, { width = 1920, height = 1080, fps = 50 } = {}) {
  const packets = [];
  const packet = (pid, start, payload) => {
    const p = [0x47, (start ? 0x40 : 0) | ((pid >> 8) & 0x1f), pid & 0xff, 0x10];
    const room = 184;
    if (payload.length < room) {
      // Adaptation field padding.
      const pad = room - payload.length;
      p[3] = 0x30;
      p.push(pad - 1);
      if (pad > 1) {
        p.push(0);
        for (let i = 2; i < pad; i += 1) p.push(0xff);
      }
    }
    return p.concat(payload.slice(0, room));
  };
  const pat = [0, 0x00, 0xb0, 13, 0, 1, 0xc1, 0, 0, 0, 1, 0xe0 | 0x10, 0x00, 0, 0, 0, 0];
  packets.push(packet(0, true, pat));
  const pmt = [
    0, 0x02, 0xb0, 18, 0, 1, 0xc1, 0, 0, 0xe1, 0x00, 0xf0, 0, 0x1b, 0xe1, 0x00, 0xf0, 0, 0, 0, 0, 0
  ];
  packets.push(packet(0x1000, true, pmt));
  const sps = h264Sps(width, height);
  for (let f = 0; f < frames; f += 1) {
    const pts = 900000 + Math.round((f * 90000) / fps);
    const header = [
      0,
      0,
      1,
      0xe0,
      0,
      0,
      0x80,
      0x80,
      5,
      0x21 | ((Math.floor(pts / 1073741824) & 7) << 1),
      Math.floor(pts / 4194304) & 0xff,
      ((Math.floor(pts / 32768) & 0x7f) << 1) | 1,
      Math.floor(pts / 128) & 0xff,
      ((pts & 0x7f) << 1) | 1
    ];
    const es =
      f === 0
        ? [0, 0, 0, 1, 0x67].concat(sps).concat([0, 0, 0, 1, 0x65, 1, 2, 3])
        : [0, 0, 0, 1, 0x41, 9, 9, 9];
    packets.push(packet(0x100, true, header.concat(es)));
  }
  return packets.map((p) => String.fromCharCode.apply(null, p)).join("");
}

test("an MPEG-TS stream tells its size and frame rate", () => {
  const ts = new TsAnalyzer();
  const data = tsStream(30, { width: 1280, height: 720, fps: 50 });
  // In awkward pieces, like the network delivers it.
  for (let i = 0; i < data.length; i += 1000) ts.push(data.slice(i, i + 1000));
  assert.equal(ts.width, 1280);
  assert.equal(ts.height, 720);
  assert.equal(Math.round(ts.frameRate()), 50);
  assert.equal(ts.enough(), true);
  assert.equal(sniffFormat(data), "ts");
  assert.equal(sniffFormat("#EXTM3U\n"), "hls");
  assert.equal(sniffFormat("<html>" + " ".repeat(700)), "unknown");
});

test("HLS: master renditions, relative links", () => {
  const master = [
    "#EXTM3U",
    '#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.4d401e,mp4a.40.2"',
    "low/index.m3u8",
    '#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080,FRAME-RATE=50.000,CODECS="avc1.640028,mp4a.40.2"',
    "hi/index.m3u8",
    '#EXT-X-STREAM-INF:BANDWIDTH=64000,CODECS="mp4a.40.2"',
    "audio.m3u8"
  ].join("\n");
  const list = parsePlaylist(master);
  assert.equal(list.master, true);
  const v = chooseVariant(list.variants);
  assert.equal(v.height, 1080);
  assert.equal(v.frameRate, 50);
  assert.equal(
    resolveUrl("http://h.invalid/a/b/master.m3u8?t=1", v.uri),
    "http://h.invalid/a/b/hi/index.m3u8"
  );
  assert.equal(resolveUrl("http://h.invalid/a/b/m.m3u8", "/x/y.ts"), "http://h.invalid/x/y.ts");
  assert.equal(resolveUrl("http://h.invalid/a/b/m.m3u8", "../c.ts"), "http://h.invalid/a/c.ts");
  const media = parsePlaylist(
    '#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES,URI="k",KEYFORMAT="com.widevine"\n#EXTINF:6,\nseg1.ts\n'
  );
  assert.equal(media.segments.length, 1);
  assert.equal(media.key.method, "SAMPLE-AES");
});

// A fake XMLHttpRequest serving fixed answers.
function fakeXhr(routes, log) {
  return () => {
    const xhr = {
      readyState: 0,
      status: 0,
      responseText: "",
      responseURL: "",
      headers: {},
      open(method, url) {
        this.url = url;
      },
      overrideMimeType() {},
      setRequestHeader(name, value) {
        this.headers[name] = value;
      },
      getResponseHeader() {
        return null;
      },
      abort() {
        this.aborted = true;
      },
      send() {
        log.push(this.url);
        const route = routes[this.url];
        setTimeout(() => {
          if (this.aborted) return;
          if (!route) {
            this.onerror?.();
            return;
          }
          if (route.hang) return;
          this.status = route.status || 200;
          this.responseURL = this.url;
          this.readyState = 2;
          this.onreadystatechange?.();
          if (this.status >= 400 || this.aborted) return;
          this.responseText = route.body || "";
          this.readyState = 3;
          this.onreadystatechange?.();
          if (this.aborted || route.endless) return;
          this.readyState = 4;
          this.onreadystatechange?.();
        }, 1);
      }
    };
    return xhr;
  };
}

test("the engine: a TS stream works, a 404 doesn't, a silent one times out", async () => {
  const log = [];
  const routes = {
    "http://p.invalid/live/1.ts": { body: tsStream(30), endless: true },
    "http://p.invalid/live/2.ts": { status: 404 },
    "http://p.invalid/live/3.ts": { hang: true }
  };
  const engine = createProbeEngine({ createXhr: fakeXhr(routes, log), now: () => Date.now() });
  const one = await engine.check({
    candidates: [{ url: "http://p.invalid/live/1.ts", headers: { "User-Agent": "x" } }]
  });
  assert.equal(one.status, ProbeStatus.WORKING);
  assert.equal(one.height, 1080);
  assert.equal(Math.round(one.frameRate), 50);
  const two = await engine.check({ candidates: [{ url: "http://p.invalid/live/2.ts" }] });
  assert.equal(two.status, ProbeStatus.UNAVAILABLE);
  assert.equal(two.detail, "HTTP 404");
  const three = await engine.check(
    { candidates: [{ url: "http://p.invalid/live/3.ts" }] },
    { timeoutMs: 30 }
  );
  assert.equal(three.status, ProbeStatus.UNVERIFIED);
  assert.equal(three.detail, "Timed out");
  // The player's fallback link counts: .ts gone, .m3u8 fine.
  const both = await engine.check({
    candidates: [{ url: "http://p.invalid/live/2.ts" }, { url: "http://p.invalid/live/1.ts" }]
  });
  assert.equal(both.status, ProbeStatus.WORKING);
});

test("the engine: HLS master gives size and frame rate, then one segment is fetched", async () => {
  const log = [];
  const routes = {
    "http://h.invalid/c/master.m3u8": {
      body: "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,FRAME-RATE=59.94\nhi.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=640x360\nlo.m3u8\n"
    },
    "http://h.invalid/c/hi.m3u8": {
      body: "#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nseg100.ts\n#EXTINF:6,\nseg101.ts\n"
    },
    "http://h.invalid/c/seg100.ts": { body: tsStream(12, { width: 1920, height: 1080, fps: 60 }) },
    "http://h.invalid/d/master.m3u8": {
      body: "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=1280x720\ngone.m3u8\n"
    },
    "http://h.invalid/d/gone.m3u8": { status: 404 }
  };
  const engine = createProbeEngine({ createXhr: fakeXhr(routes, log) });
  const out = await engine.check({ candidates: [{ url: "http://h.invalid/c/master.m3u8" }] });
  assert.equal(out.status, ProbeStatus.WORKING);
  assert.equal(out.height, 1080);
  assert.deepEqual(log, [
    "http://h.invalid/c/master.m3u8",
    "http://h.invalid/c/hi.m3u8",
    "http://h.invalid/c/seg100.ts"
  ]);
  const gone = await engine.check({ candidates: [{ url: "http://h.invalid/d/master.m3u8" }] });
  assert.equal(gone.status, ProbeStatus.UNAVAILABLE);
  assert.equal(gone.detail, "HTTP 404");
});

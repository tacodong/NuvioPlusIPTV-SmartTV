import test from "node:test";
import assert from "node:assert/strict";
import { SportsScoreBackoff, SportsScoreRefusals, MINUTE } from "./sportsFeedPolicy.js";
import { orderedLeagues, moveLeague, leagueOf } from "./sportsCatalog.js";
import { normalizeFollows } from "./sportsFollowsModel.js";
import { replaySummaryMatches } from "./sportsReplays.js";
import { bestChannelKey, ProbeStatus } from "./sportsProbe.js";
import { SportsRepository } from "./sportsRepository.js";
import { LiveTvGuide } from "../data/liveTvGuide.js";
import { pickKey } from "./sportsPickedChannels.js";

const NOW = Date.UTC(2026, 11, 22, 12);

test("ESPN refuses only the affected league, then retries", () => {
  const refusals = new SportsScoreRefusals();
  refusals.record("nfl", 403, NOW);
  assert.equal(refusals.codeFor("nfl", "ESPN", NOW), 403);
  assert.equal(refusals.codeFor("nba", "ESPN", NOW), null);
  assert.equal(refusals.codeFor("nfl", "OTHER", NOW), null);
  assert.equal(refusals.codeFor("nfl", "ESPN", NOW + 2 * MINUTE), null);
  refusals.record("nfl", 200, NOW);
  assert.equal(refusals.codeFor("nfl", "ESPN", NOW), null);
});

test("bad score endpoints back off to twenty minutes, unlike an offline round", () => {
  const retries = new SportsScoreBackoff();
  const fails = new Set(["nfl"]);
  retries.recordBatch(new Set(), new Set(["nfl", "nba"]), NOW);
  assert.equal(retries.isDue("nfl", NOW), true);
  const good = new Set(["nba"]);
  [1, 2, 4, 8, 16, 20, 20].forEach((minutes, i) => {
    const start = NOW + i * 30 * MINUTE;
    retries.recordBatch(good, fails, start);
    assert.equal(retries.isDue("nba", start), true);
    assert.equal(retries.isDue("nfl", start + minutes * MINUTE - 1), false);
    assert.equal(retries.isDue("nfl", start + minutes * MINUTE), true);
  });
  retries.recordBatch(new Set(["nfl"]), new Set(), NOW + 220 * MINUTE);
  retries.recordBatch(new Set(), fails, NOW + 221 * MINUTE, true);
  assert.equal(retries.isDue("nfl", NOW + 222 * MINUTE), true);
});

test("league moves only replace that sport's order", () => {
  const first = leagueOf("soccer/eng.1");
  const second = leagueOf("soccer/esp.1");
  const settings = { region: "UK", leagueOrder: ["football/nfl", first.id, second.id] };
  const moved = moveLeague(second, -1, [first, second], settings);
  assert.deepEqual(moved.leagueOrder, ["football/nfl", second.id, first.id]);
  assert.deepEqual(
    orderedLeagues(moved)
      .filter((l) => l.sport === "FOOTBALL")
      .slice(0, 2),
    [second, first]
  );
  assert.equal(moveLeague(first, -1, [first, second], settings), settings);
  assert.deepEqual(normalizeFollows({ leagues: [first.id], unpinned: [first.id] }).pins, []);
});

test("BEST only considers the healthiest, eligible tier; replay needs its event's summary", () => {
  const rows = ["4K", "HD", "FHD"].map((tag, i) => ({
    channel: { id: String(i), name: `ESPN ${tag}` }
  }));
  const checks = new Map([
    ["1", { status: ProbeStatus.WORKING }],
    ["2", { failedOver: true }]
  ]);
  assert.equal(bestChannelKey(rows, checks), "1");
  assert.equal(bestChannelKey(rows, checks, false), "0");
  assert.equal(
    replaySummaryMatches({ espnId: "42" }, { header: { id: "99", competitions: [{ id: "42" }] } }),
    false
  );
  assert.equal(
    replaySummaryMatches({ espnId: "42" }, { header: { competitions: [{ id: "42" }] } }),
    true
  );
});

test(
  "repository retains finished matches, skips unchanged work and applies manual picks immediately",
  { timeout: 5000 },
  async (t) => {
    const game = {
      id: "fixture",
      state: "LIVE",
      startMs: NOW,
      hasTime: true,
      leagueId: "football/nfl",
      title: "Fixture",
      broadcasts: ["ESPN"]
    };
    let events = [game];
    const initial = { id: "a", name: "ESPN HD" };
    const manual = { id: "b", name: "Fixture channel", sourceId: "extra" };
    let lineup = { channels: [initial, manual], version: 1 };
    t.mock.method(SportsRepository, "events", () => events);
    t.mock.method(SportsRepository, "sportsChannels", () => lineup);
    t.mock.method(SportsRepository, "source", () => ({ id: "active" }));
    const guide = t.mock.method(LiveTvGuide, "programmesFor", () => null);
    const store = new Map();
    const before = globalThis.localStorage;
    globalThis.localStorage = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (k, v) => store.set(k, v)
    };
    t.after(() => {
      if (before === undefined) delete globalThis.localStorage;
      else globalThis.localStorage = before;
    });
    function complete() {
      return new Promise((resolve) => {
        const unsubscribe = SportsRepository.subscribe(() => {
          if (!SportsRepository.isMatching()) {
            unsubscribe();
            resolve();
          }
        });
      });
    }
    assert.equal(SportsRepository.matches(NOW).size, 0);
    assert.equal(SportsRepository.isMatching(), true);
    await complete();
    const map = SportsRepository.matches(NOW);
    assert.equal(map.get(game.id)[0].channel, initial);
    const calls = guide.mock.callCount();
    const at = performance.now();
    for (let i = 0; i < 10000; i += 1) assert.equal(SportsRepository.matches(NOW), map);
    if (process.env.SPORTS_BENCH)
      console.log(
        `Unchanged repository matches: ${((performance.now() - at) / 10000).toFixed(4)}ms/call`
      );
    events = [{ ...game, status: "2nd", away: undefined }];
    SportsRepository.matches(NOW + 1);
    assert.equal(SportsRepository.isMatching(), false);
    assert.equal(guide.mock.callCount(), calls);
    lineup = { ...lineup, version: 2 };
    assert.equal(SportsRepository.matches(NOW).get(game.id)[0].channel, initial);
    SportsRepository.updateSettings({
      eventChannels: { [game.id]: `${pickKey("active", manual)}|${NOW}` },
      blocked: [`${game.id}|a`]
    });
    assert.deepEqual(
      SportsRepository.matches(NOW)
        .get(game.id)
        .map((m) => m.channel),
      [manual]
    );
    await complete();
    assert.deepEqual(
      SportsRepository.matches(NOW)
        .get(game.id)
        .map((m) => m.channel),
      [manual]
    );
  }
);

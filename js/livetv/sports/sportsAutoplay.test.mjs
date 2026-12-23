import test from "node:test";
import assert from "node:assert/strict";
import { ProbeStatus, probeResult } from "./sportsProbe.js";
import { channelSort } from "./sportsChannelSort.js";
import { autoplayChoice, autoplayWindow } from "./sportsAutoplay.js";

const match = (id, score = 60) => ({ channel: { id, name: `Harbor ${id}` }, score, quality: null });
const matches = [match("a"), match("b"), match("c"), match("d")];
const sort = channelSort({});
const works = (height = 720) => probeResult(ProbeStatus.WORKING, { width: 1280, height });
const broken = () => probeResult(ProbeStatus.UNAVAILABLE);
const answers = (map, asked = []) => {
  const check = async (channels, ms) => {
    asked.push(channels.map((c) => c.id).join(""), ms);
    return new Map(Object.entries(map).filter(([id]) => channels.some((c) => c.id === id)));
  };
  return check;
};

test("play right away takes the first channel, or the one used last time", async () => {
  const base = { matches, mode: "IMMEDIATE", limit: 3, sort };
  assert.equal((await autoplayChoice(base)).channel.id, "a");
  assert.equal((await autoplayChoice({ ...base, previousId: "c" })).channel.id, "c");
  assert.equal((await autoplayChoice({ ...base, mayPlay: (c) => c.id !== "a" })).channel.id, "b");
  assert.equal(await autoplayChoice({ ...base, matches: [] }), null);
});

test("check first only checks as many as asked and plays one that works", async () => {
  const asked = [];
  const base = { matches, mode: "CHECK", limit: 3, sort };
  const check = answers({ a: broken(), b: works(), c: works(1080), d: works(2160) }, asked);
  assert.equal((await autoplayChoice({ ...base, check })).channel.id, "c");
  assert.deepEqual(asked, ["abc", 20000]);
});

test("the channel used last time wins while it still works", async () => {
  const base = { matches, mode: "CHECK", limit: 2, sort, previousId: "d" };
  const good = answers({ a: works(1080), d: works(480) });
  assert.equal((await autoplayChoice({ ...base, check: good })).channel.id, "d");
  const gone = answers({ a: works(), d: { ...works(), failedOver: true } });
  assert.equal((await autoplayChoice({ ...base, check: gone })).channel.id, "a");
});

test("nothing works, or only locked channels: no pick, and locked ones aren't checked", async () => {
  const asked = [];
  const base = { matches, mode: "CHECK", limit: 5, sort };
  assert.equal(await autoplayChoice({ ...base, check: answers({ a: broken() }) }), null);
  const check = answers({ a: works() }, asked);
  assert.equal(await autoplayChoice({ ...base, check, mayPlay: () => false }), null);
  assert.deepEqual(asked, []);
});

test("the whole wait is capped at 20 seconds", () => {
  assert.deepEqual([1, 2, 3, 5].map(autoplayWindow), [8000, 15000, 20000, 20000]);
});

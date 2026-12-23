import test from "node:test";
import assert from "node:assert/strict";
import { buildCatchupUrl, catchupAlternatives, isCatchupAvailable } from "./catchupUrlBuilder.js";

const start = Date.UTC(2026, 6, 7, 10, 15);
const end = start + 1800000;
const now = end + 3600000;
const main = "https://provider.test";

test("archive availability rejects future, expired and synthetic channel-name listings", () => {
  const channel = { catchup: { days: 2 } };
  assert.equal(isCatchupAvailable(channel, { start }, now), true);
  assert.equal(isCatchupAvailable(channel, { start: now }, now), false);
  assert.equal(isCatchupAvailable(channel, { start: now - 3 * 86400000 }, now), false);
  assert.equal(isCatchupAvailable(channel, { start, channelNameSchedule: true }, now), false);
});

test("Xtream uses server time and preserves query; retries compact HLS/TS before PHP", () => {
  const opts = { now, preferHls: true, serverTimezone: "America/New_York" };
  const url = buildCatchupUrl(
    `${main}/live/u/p/17.ts?auth=fixture`,
    { type: "xtream" },
    start,
    end,
    opts
  );
  const replay = `${main}/timeshift/u/p/30/2026-07-07:06-15/17`;
  assert.equal(url, `${replay}.m3u8?auth=fixture`);
  const alternatives = catchupAlternatives(url, { ...opts, airedMinutes: 11 });
  assert.equal(alternatives[0], `${replay}.ts?auth=fixture`);
  assert.equal(alternatives[1], `${replay.replace("/30/", "/11/")}.m3u8?auth=fixture`);
  assert.match(alternatives[3], /timeshift\.php\?username=u&password=p&stream=17/);
});

test("shift, corrected append template and Flussonic keep provider URL rules", () => {
  const seconds = start / 1000;
  assert.equal(
    buildCatchupUrl(`${main}/watch?t=1`, { type: "shift" }, start, end, { now }),
    `${main}/watch?t=1&utc=${seconds}&lutc=${now / 1000}`
  );
  assert.equal(
    buildCatchupUrl(
      `${main}/live`,
      { type: "append", source: "?s=${start:Y-m-d:H-M}&d={duration:60}", correctionHours: 1 },
      start,
      end,
      { now }
    ),
    `${main}/live?s=2026-07-07:11-15&d=30`
  );
  assert.equal(
    buildCatchupUrl(`${main}/stream/index.m3u8?q=test`, { type: "flussonic" }, start, end, { now }),
    `${main}/stream/index-${seconds}-1800.m3u8?q=test`
  );
});

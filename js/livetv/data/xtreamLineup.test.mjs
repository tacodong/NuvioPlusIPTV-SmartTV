import test from "node:test";
import assert from "node:assert/strict";
import { applyXtreamLineup } from "./xtreamLineup.js";
import { xtreamServers } from "./xtreamClient.js";

const source = { server: "https://primary.test", username: "u", password: "p" };
test("curated Xtream lineup supplies metadata, order and duplicate slots, never transport", () => {
  const provider = {
    id: "xt:7",
    streamId: "7",
    name: "Original",
    tvgId: "station",
    catchup: { days: 3 }
  };
  const entries = [
    { url: "https://backup.test/live/u/p/7.ts", name: "First", group: "Local", number: "20" },
    { url: "https://foreign.test/user/pass/7.ts", name: "Untrusted ID" },
    { url: "https://foreign.test/watch", name: "Second", tvgId: "station" },
    { url: "https://primary.test/movie/u/p/7.mp4", name: "Original" }
  ];
  const result = applyXtreamLineup(entries, [provider], source);
  assert.deepEqual(
    result.map(({ id, name, number, streamId, url }) => [id, name, number, streamId, url]),
    [
      ["xt:7", "First", "20", "7", undefined],
      ["xt:7|lineup#2", "Second", "21", "7", undefined]
    ]
  );
  assert.equal(result[0].catchup, provider.catchup);
});

test("Xtream candidates are ordered and deduplicated; the working host leads playback", () => {
  const sourceWithBackups = {
    ...source,
    xtreamBackupHosts: ["https://first.test/", "https://second.test", "https://first.test"]
  };
  assert.deepEqual(xtreamServers(sourceWithBackups), [
    source.server,
    "https://first.test",
    "https://second.test"
  ]);
  assert.deepEqual(xtreamServers(sourceWithBackups, "https://first.test"), [
    "https://first.test",
    source.server,
    "https://second.test"
  ]);
});

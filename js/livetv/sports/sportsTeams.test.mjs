import test from "node:test";
import assert from "node:assert/strict";
import { SportsMyFeed } from "./sportsTeams.js";

test("fight cards load for weeks around today, in one request", async () => {
  const urls = [];
  const card = {
    id: "600",
    date: "2027-01-16T22:00Z",
    name: "UFC Fight Night: Harbor vs. Lane",
    competitions: []
  };
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return new Response(JSON.stringify({ leagues: [{}], events: [card] }));
  };
  await SportsMyFeed.load({ teams: [], pins: ["mma/ufc"] }, { now: Date.UTC(2026, 11, 23, 17) });
  assert.equal(urls.length, 1);
  assert.match(urls[0], /mma\/ufc\/scoreboard\?dates=20261118-20270224&/);
  assert.deepEqual(
    SportsMyFeed.events().map((event) => [event.id, event.leagueId]),
    [["espn:mma/ufc:600", "mma/ufc"]]
  );
});

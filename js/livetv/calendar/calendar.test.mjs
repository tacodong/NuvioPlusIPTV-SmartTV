import assert from "node:assert/strict";
import test from "node:test";
import { calendarGames } from "./calendarGames.js";
import { showArtwork } from "./calendarMarkup.js";
import { cleanShowName, matchCalendarChannels, programmeFit } from "./calendarGuide.js";
import {
  agendaRails,
  cardWindow,
  comingUpAfter,
  mergeCalendarDays,
  monthCells,
  monthsWithGames,
  sizedArtwork,
  weekColumns,
  weekStart
} from "./calendarViews.js";

const HOUR = 3600000;
const now = Date.UTC(2026, 11, 23, 18, 30);
const episode = (over = {}) => ({
  contentId: "tt1",
  videoId: "tt1:2:3",
  name: "The Example Show",
  episodeTitle: "A Long Night",
  season: 2,
  episode: 3,
  released: "2026-12-23T19:00:00.000Z",
  releaseTimestamp: Date.UTC(2026, 11, 23, 19),
  sortTimestamp: Date.UTC(2026, 11, 23, 19),
  date: new Date(2026, 11, 23),
  ...over
});
const programme = (start, title, subtitle) => ({ start, end: start + HOUR, title, subtitle });
const airs = Date.UTC(2026, 11, 23, 19);

test("guide titles are read without what guides add", () => {
  for (const title of [
    "The Example Show",
    "New: Example Show",
    "Example Show S02E03",
    "The Example Show (2024)",
    "The Example Show ᴺᴱᵂ"
  ])
    assert.equal(cleanShowName(title), "exampleshow", title);
  assert.notEqual(cleanShowName("Example Shows"), "exampleshow");
});

test("the first airing fits, reruns and other times don't", () => {
  assert.ok(programmeFit(episode(), programme(airs, "Example Show")) !== null);
  assert.ok(programmeFit(episode(), programme(airs, "Example Show", "A Long Night")) > 100);
  assert.equal(programmeFit(episode(), programme(airs, "Example Show", "Another Story")), null);
  assert.equal(programmeFit(episode(), programme(airs - 3 * HOUR, "Example Show")), null);
  assert.ok(programmeFit(episode(), programme(airs + 3 * HOUR, "Example Show")) < 0);
});

test("an episode with only a date needs the guide to say it's the new one", () => {
  const dated = episode({ released: "2026-12-23", releaseTimestamp: Date.UTC(2026, 11, 23) });
  const evening = new Date(2026, 11, 23, 20).getTime();
  assert.equal(programmeFit(dated, programme(evening, "Example Show")), null);
  assert.ok(programmeFit(dated, programme(evening, "New: Example Show")) > 0);
  assert.equal(programmeFit(dated, programme(evening + 24 * HOUR, "New: Example Show")), null);
});

test("channels: a favourite wins, hidden ones are skipped, nothing big is kept", async () => {
  const channels = ["a", "b", "c"].map((id) => ({
    id,
    name: `Channel ${id}`,
    url: "https://x.example"
  }));
  const run = (options) =>
    matchCalendarChannels({
      items: [episode()],
      channels,
      programmesFor: () => [programme(airs, "Example Show")],
      ...options
    });
  const favourite = await run({ isFavorite: (channel) => channel.id === "b" });
  const hit = favourite.get("tt1|tt1:2:3");
  assert.equal(hit.channelId, "b");
  assert.deepEqual(Object.keys(hit).sort(), ["channelId", "end", "logo", "name", "score", "start"]);
  assert.equal((await run({ isHidden: () => true })).size, 0);
  assert.equal(await run({ isCurrent: () => false }), null);
});

test("games are those of the teams you follow, without scores", () => {
  const side = (id, name) => ({ score: "99", team: { id, name, abbr: name.slice(0, 3) } });
  const event = (id, away, home) => ({
    id,
    leagueId: "football/nfl",
    title: `${away} at ${home}`,
    startMs: airs,
    hasTime: true,
    state: "POST",
    away: side(away, away),
    home: side(home, home)
  });
  const games = calendarGames(
    [event("1", "12", "7"), event("2", "3", "4")],
    { teams: [{ leagueId: "football/nfl", teamId: "12" }], pins: [] },
    now
  );
  assert.deepEqual(
    games.map((game) => game.eventId),
    ["1"]
  );
  assert.equal(JSON.stringify(games).indexOf("99"), -1);
});

test("filters and rails", () => {
  const today = new Date(2026, 11, 23);
  const later = episode({
    videoId: "l",
    date: new Date(2027, 0, 9),
    sortTimestamp: airs + 400 * HOUR
  });
  const past = episode({
    videoId: "p",
    date: new Date(2026, 11, 20),
    sortTimestamp: airs - 72 * HOUR
  });
  const game = {
    kind: "game",
    contentId: "game:1",
    videoId: "",
    name: "A at B",
    date: today,
    sortTimestamp: airs - HOUR
  };
  const days = [past, episode(), later].map((item) => ({ date: item.date, items: [item] }));
  const all = mergeCalendarDays(days, [game], "", new Map());
  assert.deepEqual(
    agendaRails(all, today, now).map((rail) => [rail.key, rail.items.length]),
    [
      ["soon", 2],
      ["later", 1],
      ["past", 1]
    ]
  );
  assert.equal(mergeCalendarDays(days, [game], "games", new Map()).length, 1);
  assert.equal(mergeCalendarDays(days, [game], "tv", new Map([["tt1|tt1:2:3", {}]])).length, 1);
  assert.equal(days[1].items.length, 1, "the original days are left alone");
  assert.deepEqual(comingUpAfter(all, today, 5), [later]);
});

test("weeks start on the right day and months drop an empty last week", () => {
  const start = weekStart(new Date(2026, 11, 23), 1);
  assert.equal(start.getDate(), 21);
  assert.equal(
    weekColumns(start, new Date(2026, 11, 23), new Map()).filter((c) => c.isToday).length,
    1
  );
  assert.equal(monthCells({ monthKey: "2026-12", firstDayOfWeek: 0 }).length, 35);
  assert.equal(monthCells({ monthKey: "2027-05", firstDayOfWeek: 0 }).length, 42);
});

test("cards near you, pictures at the size they're shown", () => {
  assert.deepEqual(cardWindow(0, 40, 2, 6), [0, 6]);
  assert.deepEqual(cardWindow(39, 40, 2, 6), [37, 39]);
  assert.equal(
    sizedArtwork("https://image.tmdb.org/t/p/original/a.jpg", 500),
    "https://image.tmdb.org/t/p/w500/a.jpg"
  );
  assert.equal(
    sizedArtwork("https://x.example/original/a.jpg", 500),
    "https://x.example/original/a.jpg"
  );
  const wide = "https://images.metahub.space/background/medium/tt1/img";
  assert.equal(sizedArtwork(wide, 300), wide.replace("medium", "small"));
  assert.equal(sizedArtwork(wide, 1280), wide);
  assert.equal(sizedArtwork(null, 500), "");
});

test("an episode without a picture falls back to its show's", () => {
  const item = {
    episodeThumbnail: "https://x.example/e.jpg",
    backdrop: "https://x.example/b.jpg",
    poster: "https://x.example/p.jpg"
  };
  const last = (options) => showArtwork(item, options).map((url) => url.slice(-5, -4));
  assert.deepEqual(last(), ["e", "b", "p"]);
  assert.deepEqual(last({ spoiler: true }), ["b", "p"]);
  assert.deepEqual(last({ wide: true }), ["b", "e", "p"]);
  assert.deepEqual(showArtwork({ kind: "game" }), []);
});

test("months with only games can be opened", () => {
  const game = (year, month) => ({ date: new Date(year, month, 9) });
  assert.deepEqual(monthsWithGames(["2026-11", "2027-01"], []), ["2026-11", "2027-01"]);
  assert.deepEqual(
    monthsWithGames(["2026-11", "2027-01"], [game(2026, 9), game(2027, 3), game(2026, 11)]),
    ["2026-10", "2027-04"]
  );
});

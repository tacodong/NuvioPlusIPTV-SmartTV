import assert from "node:assert/strict";
import test from "node:test";
import { leagueOf, setScheduleLeagues } from "./sportsCatalog.js";
import { easternDayKey, parseScoreboard } from "./sportsFeeds.js";
import {
  parseCricketPanel,
  parseCricketSeasons,
  cricketYears,
  parseMilb,
  fetchOtherScoreboard
} from "./sportsOtherFeeds.js";
import {
  parseFootballIndex,
  parseFootballLeague,
  parseFixtures,
  parseWrestling
} from "./sportsSchedules.js";
import { parseRugbyLive, fixRugbyLive } from "./sportsRugbyLive.js";
import { createTeamColors, standIn } from "./sportsTeamColors.js";
import {
  blendListings,
  countriesFor,
  createTvListingOverlay,
  guideEvents,
  parseTvListings,
  listingAt
} from "./sportsListings.js";
import {
  createFeedCache,
  createScoreDelay,
  daysToFetch,
  fixStale,
  stalePre,
  HOUR,
  MINUTE
} from "./sportsFeedPolicy.js";
import { addonTime, addonMatches, sportsCatalogs } from "./sportsAddonSource.js";
import { matchChannels } from "./sportsMatcher.js";

const iso = "2026-07-04T01:30:00Z";
const start = Date.parse(iso);
const cricket = leagueOf("cricket/panel");
function scoreboard(id, format = "Test") {
  const co = (id, homeAway, name, abbr, score) => ({
    homeAway,
    score,
    team: { id, displayName: name, shortDisplayName: abbr, abbreviation: abbr }
  });
  return {
    id,
    date: iso,
    competitions: [
      {
        class: { generalClassCard: format },
        status: { type: { state: "in" }, summary: "India need 45 runs" },
        competitors: [
          co("1", "home", "India", "IND", "225/4"),
          co("2", "away", "England", "ENG", "270")
        ]
      }
    ]
  };
}

test("cricket panel selects international formats, deduplicates and shows full names", async () => {
  const root = {
    scores: [
      { events: [scoreboard("1"), scoreboard("2", "T20"), null] },
      { events: [scoreboard("1", "ODI")] }
    ]
  };
  const out = parseCricketPanel(cricket, root, start);
  assert.equal(out.length, 1);
  assert.equal(out[0].title, "India v England");
  assert.equal(out[0].home.score, "225/4");
  assert.equal(out[0].status, "India need 45 runs");
  const reads = [];
  await fetchOtherScoreboard(
    cricket,
    "20260703",
    async (url, ttl) => {
      reads.push([url, ttl]);
      return root;
    },
    start
  );
  assert.deepEqual(reads, [
    [
      "https://site.web.api.espn.com/apis/site/v2/sports/cricket/scorepanel?dates=20260703",
      3 * MINUTE
    ]
  ]);
});

test("cricket franchise discovers seasons and buckets by Eastern day including DST", () => {
  assert.equal(easternDayKey(Date.parse("2026-07-04T04:01:00Z")), "20260704");
  assert.equal(easternDayKey(Date.parse("2026-12-04T04:01:00Z")), "20261203");
  const root = {
    leagues: [
      {
        season: { year: 2027 },
        links: [{ href: "https://example.test/cricket/season/2025/scoreboard" }]
      }
    ],
    events: [scoreboard("1")]
  };
  assert.deepEqual(cricketYears(root, "20260703"), ["2025", "2026", "2027"]);
  assert.equal(parseCricketSeasons(leagueOf("cricket/8048"), [root], "20260703", start).length, 1);
  assert.equal(parseCricketSeasons(leagueOf("cricket/8048"), [root], "20260704", start).length, 0);
});

test("MiLB normalizes scores, innings, team marks, TV and postponements", () => {
  const team = (id, name) => ({ team: { id, name }, score: 0 });
  const game = {
    gamePk: 99,
    gameDate: iso,
    status: { abstractGameState: "Live", detailedState: "In Progress" },
    teams: { home: team(5, "Gulls"), away: team(6, "Colts") },
    venue: { name: "Park" },
    linescore: {
      inningState: "Top",
      currentInningOrdinal: "4th",
      innings: [{ home: { runs: 0 }, away: { runs: 2 } }]
    },
    broadcasts: [
      { type: "TV", name: "MiLB TV" },
      { type: "Radio", name: "Radio" }
    ]
  };
  const [live, off] = parseMilb(
    leagueOf("milb/11"),
    {
      dates: [{ games: [game, { ...game, gamePk: 100, status: { detailedState: "Postponed" } }] }]
    },
    start
  );
  assert.equal(live.state, "LIVE");
  assert.equal(live.status, "Top 4th");
  assert.equal(live.home.score, "0");
  assert.deepEqual(live.home.linescores, ["0"]);
  assert.deepEqual(live.broadcasts, ["MiLB TV"]);
  assert.equal(live.home.team.logo, "https://www.mlbstatic.com/team-logos/5.svg");
  assert.equal(off.state, "OFF");
  assert.equal(off.home.score, null);
});

test("TSDB team and named schedules, alias, and wrestling show brands", () => {
  const [entry, alias] = parseFootballIndex({
    leagues: [
      {
        id: "71",
        name: "Town League",
        sport: "FOOTBALL",
        regions: ["UK"],
        badge: "https://example.test/logo",
        teams: [{ id: "5", name: "Bristol City", badge: "https://example.test/bristol" }]
      },
      { id: "72", name: "WWE", app: "guide/wwe" }
    ]
  });
  assert.equal(entry.league.id, "tsdb/71");
  assert.equal(alias.league.id, "guide/wwe");
  assert.equal(alias.alias, true);
  const [game] = parseFootballLeague(
    entry,
    {
      events: [
        {
          id: 18,
          start: iso,
          home: "Bristol",
          homeId: "5",
          away: "Rovers",
          hs: 2,
          as: 1,
          state: "post",
          round: 5
        }
      ]
    },
    start
  );
  assert.equal(game.home.team.name, "Bristol City");
  assert.equal(game.home.winner, true);
  assert.equal(game.status, "FT");
  assert.equal(game.subtitle, "Round 5");
  const [show] = parseWrestling(
    {
      leagues: [{ key: "wwe", brands: [{ word: "NXT", badge: "https://example.test/nxt" }] }],
      events: [{ id: "3", league: "wwe", start: iso, name: "NXT - July 3rd 2026" }]
    },
    start
  );
  assert.equal(show.title, "NXT");
  assert.equal(show.eventLogo, "https://example.test/nxt");
  assert.equal(show.state, "LIVE");
  assert.equal(listingAt(show, start + 3 * HOUR).state, "POST");
  const [dateOnly] = parseFootballLeague(
    alias,
    { events: [{ id: 9, start: "2026-07-04", name: "SummerSlam", hasTime: false }] },
    new Date(2026, 6, 4, 13).getTime()
  );
  assert.equal(dateOnly.startMs, new Date(2026, 6, 4).getTime());
  assert.equal(dateOnly.note, "Time to be confirmed");
});

test("guide listings honor replay/title exclusions and keep all matching channels", () => {
  const league = leagueOf("guide/darts");
  const [schedule] = parseFixtures(league, {
    events: [
      {
        date_utc: "2026-07-04",
        time_utc: "01:30:00",
        fixture: "Darts Masters",
        broadcast: "Sky Sports"
      }
    ]
  });
  assert.equal(schedule.startMs, start);
  const channels = [
    { id: "s", name: "Sky Sports 1" },
    { id: "t", name: "TNT Sports 2" }
  ];
  const programme = { title: "Live: Darts Masters", start, end: start + 2 * HOUR };
  const rows = [
    programme,
    { ...programme, title: "Darts Masters Replay", start: start + MINUTE },
    { ...programme, title: "Live Darts Preview Special", start: start + 2 * MINUTE }
  ];
  const settings = { excludedGuideTitles: ["preview special"] };
  const shows = guideEvents(
    channels,
    () => rows,
    [league],
    settings,
    start - HOUR,
    start + 3 * HOUR,
    start
  );
  assert.equal(shows.length, 1);
  assert.equal(shows[0].title, "Darts Masters");
  assert.equal(shows[0].guideHits.length, 2);
  assert.equal(blendListings([], [schedule], shows, settings)[0].source, "GUIDE");
  assert.equal(
    blendListings([], [schedule], shows, { listingSources: { [league.id]: "SCHEDULE" } })[0].source,
    "FIXTURES"
  );
  assert.equal(matchChannels({ events: shows, channels, now: start }).get(shows[0].id).length, 2);
});

test("TV channels match both teams and prefer the configured country", () => {
  const [ev] = parseScoreboard(cricket, { events: [scoreboard("1")] }, start);
  ev.broadcasts = ["ESPN"];
  const hours = parseTvListings({
    events: [
      {
        n: "England vs India",
        t: iso,
        c: { "United Kingdom": ["Sky Sports HD 1 UK"], "United States": ["ESPN", "Willow HD USA"] }
      },
      { n: "England vs Wales", t: iso, c: { "United Kingdom": ["Wrong"] } }
    ]
  });
  const overlay = createTvListingOverlay();
  assert.deepEqual(overlay([ev], hours, countriesFor({ region: "UK" }))[0].broadcasts, [
    "Sky Sports 1",
    "ESPN"
  ]);
  assert.deepEqual(overlay([ev], hours, countriesFor({ region: "US" }))[0].broadcasts, [
    "ESPN",
    "Willow"
  ]);
});

test("rugby clock changes only when the ESPN minute is stuck and a fresh match exists", () => {
  const league = leagueOf("rugby/180659");
  const [raw] = parseScoreboard(league, { events: [scoreboard("1")] }, start);
  const now = start + 65 * MINUTE;
  const ev = { ...raw, status: "1'" };
  const snap = parseRugbyLive({
    at: now / 1000 - 120,
    games: [
      { home: "India Rugby", away: "England RFU", start: iso, status: "2nd Half", progress: "61'" }
    ]
  });
  assert.equal(fixRugbyLive(ev, snap, now).status, "63'");
  assert.equal(fixRugbyLive(ev, { ...snap, atMs: now - 30 * MINUTE }, now).status, "2nd half");
  assert.equal(fixRugbyLive({ ...ev, status: "60'" }, snap, now).status, "60'");
});

test("colors prefer learned feed data, then matching SportsDB colors, then stand-ins", () => {
  const l = { id: "tsdb/901", sport: "FOOTBALL" };
  setScheduleLeagues([l]);
  try {
    const painter = createTeamColors();
    assert.equal(
      painter.load({ leagues: { 901: { teams: [{ id: "5", name: "Rovers", c: "#002244" }] } } }),
      true
    );
    const team = { id: "5", name: "Rovers", fullName: "Rovers", leagueId: l.id };
    const ev = {
      home: { team },
      away: { team: { ...team, id: "9", name: "Town", fullName: "Town" } }
    };
    let [p] = painter.paint([ev]);
    assert.equal(p.home.team.color, "#002244");
    assert.equal(p.away.team.color, standIn("Town"));
    [, p] = painter.paint([
      { home: { team: { ...team, leagueId: "soccer/eng.1", color: "#aabbcc" } } },
      ev
    ]);
    assert.equal(p.home.team.color, "#002244");
    const cross = { ...ev, home: { team: { ...team, id: "11", leagueId: "soccer/eng.2" } } };
    assert.equal(painter.paint([cross])[0].home.team.color, "#aabbcc");
  } finally {
    setScheduleLeagues([]);
  }
});

test("delays subsequent live changes but not new network/color metadata", () => {
  const delay = createScoreDelay();
  const side = { score: "0", team: { color: "#123456" } };
  const ev = { id: "1", startMs: start, state: "LIVE", status: "1st", home: side };
  assert.equal(delay([ev], 30000, start).events[0], ev);
  const change = {
    ...ev,
    state: "POST",
    status: "Final",
    broadcasts: ["New channel"],
    home: { score: "1", team: { color: "#abcdef" } }
  };
  const pending = delay([change], 30000, start + 1000);
  assert.equal(pending.nextChangeAt, start + 31000);
  assert.equal(pending.events[0].state, "LIVE");
  assert.equal(pending.events[0].home.score, "0");
  assert.equal(pending.events[0].home.team.color, "#abcdef");
  assert.deepEqual(pending.events[0].broadcasts, ["New channel"]);
  assert.equal(delay([change], 30000, start + 31000).events[0].state, "POST");
});

test("stale games do not present old scores as final; busy refresh narrows to today", () => {
  const ev = {
    leagueId: "hockey/nhl",
    state: "LIVE",
    startMs: start,
    hasTime: true,
    home: { score: "5" },
    away: { score: "2" }
  };
  const fixed = fixStale(ev, start + 7 * HOUR);
  assert.equal(fixed.status, "Ended");
  assert.equal(fixed.home.score, null);
  assert.equal(stalePre({ ...ev, state: "PRE" }, start + 7 * HOUR), true);
  const days = ["01", "02", "03"];
  assert.deepEqual(daysToFetch(days, true, true, start, start + MINUTE), ["02"]);
  assert.deepEqual(daysToFetch(days, true, true, start, start + 20 * MINUTE), days);
});

test("response cache shares in-flight reads and ages live and non-live callers independently", async () => {
  let calls = 0,
    clock = start;
  const get = createFeedCache(
    async () => ++calls,
    () => clock
  );
  const first = get("same", MINUTE, 30 * MINUTE);
  assert.equal(first, get("same", MINUTE, 30 * MINUTE));
  assert.equal(await first, 1);
  clock += 2 * MINUTE;
  assert.equal(await get("same", 30 * MINUTE), 1);
  assert.equal(await get("same", MINUTE, 30 * MINUTE), 2);
});

test("add-on games require compatible event types, teams and dates", () => {
  assert.deepEqual(addonTime(["03 Jul 2026 · 21:30 EDT"]), { startMs: start, hasTime: true });
  assert.equal(addonTime(["Replay (Jul 3, 2026)"]).hasTime, false);
  const [ev] = parseScoreboard(cricket, { events: [scoreboard("1")] }, start);
  assert.equal(
    addonMatches(ev, { name: "England vs India", startMs: start, hasTime: true }, false, start),
    true
  );
  assert.equal(
    addonMatches(ev, { name: "England vs Australia", startMs: start, hasTime: true }, false, start),
    false
  );
  assert.equal(
    addonMatches(
      ev,
      { name: "England vs India", startMs: start + 6 * HOUR, hasTime: true },
      false,
      start
    ),
    false
  );
  const cats = {
    catalogs: [
      { id: "live-games", apiType: "sport" },
      { id: "radio", apiType: "sport" },
      { id: "replays", apiType: "sport" },
      { id: "live-movies", apiType: "movie" }
    ]
  };
  assert.deepEqual(
    sportsCatalogs(cats).map((c) => c.id),
    ["live-games"]
  );
  assert.deepEqual(
    sportsCatalogs(cats, true).map((c) => c.id),
    ["replays"]
  );
});

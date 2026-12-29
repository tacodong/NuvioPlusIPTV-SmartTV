import test from "node:test";
import assert from "node:assert/strict";
import { leagueOf, norm, hasWord, deviceRegion, shownLeagues, homeFirst } from "./sportsCatalog.js";
import { parseEvent, parseScoreboard, easternDayKey, scoreboardUrl } from "./sportsFeeds.js";
import {
  isBanner,
  channelQuality,
  networkKey,
  groupCopies,
  fillerOrLoop,
  candidateChannels,
  matchChannels,
  inMatchWindow
} from "./sportsMatcher.js";
import { buildSportsPage } from "./sportsPage.js";

const HOUR = 3600000;
const NOW = Date.UTC(2026, 11, 21, 22, 0, 0); // Mon 21 Dec 2026, 5 pm Eastern

function espnGame({ id = "401", start = NOW + HOUR, state = "pre", away, home, broadcasts = [] }) {
  const team = (t, side) => ({
    homeAway: side,
    score: "0",
    team: {
      id: t.id,
      name: t.name,
      shortDisplayName: t.name,
      displayName: t.full,
      abbreviation: t.abbr,
      location: t.loc
    }
  });
  return {
    id,
    date: new Date(start).toISOString().replace(":00.000Z", "Z"),
    competitions: [
      {
        status: {
          type: {
            state,
            name: state === "pre" ? "STATUS_SCHEDULED" : "STATUS_IN_PROGRESS",
            shortDetail: "8:15 PM"
          }
        },
        competitors: [team(home, "home"), team(away, "away")],
        broadcasts
      }
    ]
  };
}

const PATRIOTS = {
  id: "17",
  name: "Patriots",
  full: "New England Patriots",
  abbr: "NE",
  loc: "New England"
};
const CHIEFS = {
  id: "12",
  name: "Chiefs",
  full: "Kansas City Chiefs",
  abbr: "KC",
  loc: "Kansas City"
};
const LAKERS = {
  id: "13",
  name: "Lakers",
  full: "Los Angeles Lakers",
  abbr: "LAL",
  loc: "Los Angeles"
};
const CELTICS = { id: "2", name: "Celtics", full: "Boston Celtics", abbr: "BOS", loc: "Boston" };

function nflGame(extra = {}) {
  return parseEvent(
    leagueOf("football/nfl"),
    espnGame({
      away: PATRIOTS,
      home: CHIEFS,
      broadcasts: [
        { market: "national", names: ["ESPN", "ABC"] },
        { market: "national", names: ["ESPN+"] }
      ],
      ...extra
    }),
    NOW
  );
}

function nbaGame(extra = {}) {
  return parseEvent(
    leagueOf("basketball/nba"),
    espnGame({
      id: "402",
      away: LAKERS,
      home: CELTICS,
      broadcasts: [{ market: "national", names: ["TNT"] }],
      ...extra
    }),
    NOW
  );
}

const CHANNELS = [
  { id: "xt:1", name: "US: ESPN FHD", group: "USA Sports" },
  { id: "xt:2", name: "US: ESPN 2 HD", group: "USA Sports" },
  { id: "xt:3", name: "US: FOX News", group: "USA News" },
  { id: "xt:4", name: "US: TNT HD", group: "USA Sports" },
  { id: "xt:5", name: "NBA 03: Lakers vs Celtics", group: "USA NBA Events" },
  { id: "xt:6", name: "##### USA SPORTS #####", group: "USA Sports" },
  { id: "xt:7", name: "US: ABC", group: "USA" },
  { id: "xt:8", name: "UK: Sky Sports Main Event", group: "UK Sports" },
  { id: "xt:9", name: "US: ESPN HD", group: "USA Sports" }
];

test("ESPN's scoreboard is read one Eastern day at a time, with no key", () => {
  const url = scoreboardUrl(leagueOf("football/nfl"), "20261221", "20261221");
  assert.match(
    url,
    /^https:\/\/site\.api\.espn\.com\/apis\/site\/v2\/sports\/football\/nfl\/scoreboard\?/
  );
  assert.match(url, /dates=20261221(&|$)/);
  assert.doesNotMatch(url, /key|token/i);
  // 11 pm Eastern on the 21st is already the 22nd in UTC.
  assert.equal(easternDayKey(Date.UTC(2026, 11, 22, 4, 0, 0)), "20261221");
});

test("a team game comes out of ESPN as Away at Home, networks national first and apps last", () => {
  const game = nflGame();
  assert.equal(game.id, "espn:football/nfl:401");
  assert.equal(game.title, "Patriots at Chiefs");
  assert.equal(game.state, "PRE");
  assert.equal(game.home.team.name, "Chiefs");
  assert.deepEqual(game.broadcasts, ["ESPN", "ABC", "ESPN+"]);
  assert.equal(homeFirst("FOOTBALL"), true);
  assert.equal(homeFirst("AMERICAN_FOOTBALL"), false);
  assert.deepEqual(
    parseScoreboard(
      leagueOf("football/nfl"),
      { events: [{ id: "x" }, espnGame({ away: PATRIOTS, home: CHIEFS })] },
      NOW
    ).length,
    1
  );
});

test("words are matched whole and accents don't matter", () => {
  assert.equal(hasWord(norm("Atlético Madrid v Sevilla"), "atletico"), true);
  assert.equal(hasWord(norm("ESPNews"), "espn"), false);
});

test("banner rows and the picture quality in a channel's name", () => {
  assert.equal(isBanner("##### USA SPORTS #####"), true);
  assert.equal(isBanner("━━━ UK ━━━"), true);
  assert.equal(isBanner("US: ESPN FHD"), false);
  assert.equal(isBanner("CCTV 5 体育"), false);
  assert.equal(channelQuality("US: ESPN FHD").height, 1080);
  assert.equal(channelQuality("UK: Sky Sports 4K").height, 2160);
  assert.equal(channelQuality("US: ESPN SD").height, 480);
  assert.equal(networkKey("ESPN+"), "espn plus");
});

test("copies of one channel group under one row", () => {
  const groups = groupCopies([
    { channel: CHANNELS[0], score: 45 },
    { channel: CHANNELS[8], score: 45 },
    { channel: CHANNELS[3], score: 40 }
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].length, 2);
});

test("a listing that just repeats the channel's name, or runs 6 hours, is filler", () => {
  const channel = { name: "US: ESPN FHD" };
  assert.equal(fillerOrLoop(channel, { title: "ESPN", start: NOW, end: NOW + HOUR }), true);
  assert.equal(
    fillerOrLoop(channel, { title: "NFL Football", start: NOW, end: NOW + 6 * HOUR }),
    true
  );
  assert.equal(
    fillerOrLoop(channel, { title: "NFL Football", start: NOW, end: NOW + 3 * HOUR }),
    false
  );
  assert.equal(
    fillerOrLoop({ name: "US: NFL 24/7" }, { title: "NFL Football", start: NOW, end: NOW + HOUR }),
    true
  );
});

test("the channels worth fetching a guide for: named for the game or one of its networks", () => {
  const ids = candidateChannels(nbaGame(), CHANNELS).map((c) => c.id);
  assert.ok(ids.indexOf("xt:5") !== -1, "the event channel named for the game");
  assert.ok(ids.indexOf("xt:4") !== -1, "TNT, the network ESPN lists");
  assert.ok(ids.indexOf("xt:3") === -1, "not FOX News");
  assert.ok(ids.indexOf("xt:6") === -1, "never a banner row");
});

test("a channel named for the game is matched without a guide, ahead of the network", () => {
  const game = nbaGame();
  const m = matchChannels({
    events: [game],
    channels: CHANNELS,
    now: NOW,
    settings: { region: "US" },
    language: "en-US"
  });
  const list = m.get(game.id) || [];
  assert.equal(list[0].channel.id, "xt:5");
  assert.ok(list[0].score >= 90);
});

test("ESPN's cable networks are matched with no guide, but below a guide match", () => {
  const game = nflGame();
  const noGuide = matchChannels({
    events: [game],
    channels: CHANNELS,
    now: NOW,
    settings: { region: "US" },
    language: "en-US"
  });
  const names = (noGuide.get(game.id) || []).map((x) => x.channel.id);
  assert.ok(names.indexOf("xt:1") !== -1, "ESPN");
  // ABC is a local station: like Android, only its guide can say it has the game.
  assert.ok(names.indexOf("xt:7") === -1, "not ABC without its guide");
  assert.ok(names.indexOf("xt:2") === -1, "not ESPN 2");
  assert.ok(names.indexOf("xt:3") === -1, "not FOX News");
  assert.ok((noGuide.get(game.id) || []).every((x) => x.score < 60));

  // ABC's guide shows the game at kick-off: it now comes first, as a sure match.
  const guide = {
    "xt:7": [
      {
        title: "NFL Football",
        subtitle: "New England Patriots at Kansas City Chiefs",
        start: game.startMs - 5 * 60000,
        end: game.startMs + 3 * HOUR
      }
    ]
  };
  const withGuide = matchChannels({
    events: [game],
    channels: CHANNELS,
    programmesFor: (channel) => guide[channel.id] || [],
    now: NOW,
    settings: { region: "US" },
    language: "en-US"
  });
  const top = (withGuide.get(game.id) || [])[0];
  assert.equal(top.channel.id, "xt:7");
  assert.ok(top.score >= 90);
  assert.ok(top.program);
});

test("a different game in the guide doesn't count", () => {
  const game = nflGame();
  const guide = {
    "xt:7": [
      {
        title: "NFL Football",
        subtitle: "Buffalo Bills at Miami Dolphins",
        start: game.startMs,
        end: game.startMs + 3 * HOUR
      }
    ]
  };
  const m = matchChannels({
    events: [game],
    channels: CHANNELS,
    programmesFor: (channel) => guide[channel.id] || [],
    now: NOW,
    settings: { region: "US" },
    language: "en-US"
  });
  assert.ok((m.get(game.id) || []).every((x) => x.channel.id !== "xt:7" || x.score < 90));
});

test("finished and far-off games aren't matched", () => {
  assert.equal(inMatchWindow(nflGame({ start: NOW - 12 * HOUR }), NOW), false);
  assert.equal(inMatchWindow(nflGame({ start: NOW + 80 * HOUR }), NOW), false);
  assert.equal(inMatchWindow(nflGame(), NOW), true);
});

test("the region comes from the device language", () => {
  assert.equal(deviceRegion("en-GB"), "UK");
  assert.equal(deviceRegion("en-US"), "US");
  assert.ok(shownLeagues({ region: "US" }).some((l) => l.id === "football/nfl"));
});

test("the page puts live games first, then coming up, then results", () => {
  const live = nbaGame({ id: "1", state: "in", start: NOW - HOUR });
  const later = nflGame({ id: "2", start: NOW + 2 * HOUR });
  const done = { ...nflGame({ id: "3", start: NOW - 5 * HOUR }), state: "POST", status: "Final" };
  const dayStart = Date.UTC(2026, 11, 21, 5, 0, 0);
  const page = buildSportsPage({
    query: { day: 0, dayStart, dayEnd: dayStart + 24 * HOUR, sport: null, league: null },
    events: [done, later, live],
    settings: { region: "US" },
    now: NOW,
    dayStartOf: (offset) => dayStart + offset * 24 * HOUR
  });
  assert.deepEqual(
    page.sections.live.map((e) => e.id),
    [live.id]
  );
  assert.deepEqual(
    page.sections.upcoming.map((e) => e.id),
    [later.id]
  );
  assert.deepEqual(
    page.sections.finished.map((e) => e.id),
    [done.id]
  );
  assert.equal(page.liveCount, 1);
});

test("Only Games on My Channels leaves out games no channel shows, but not yours or results", () => {
  const onChannel = nbaGame({ id: "1", state: "in", start: NOW - HOUR });
  const nowhere = nflGame({ id: "2", start: NOW + 2 * HOUR });
  const mine = nflGame({ id: "3", start: NOW + 3 * HOUR });
  const done = { ...nflGame({ id: "4", start: NOW - 5 * HOUR }), state: "POST", status: "Final" };
  const dayStart = Date.UTC(2026, 11, 21, 5, 0, 0);
  const ids = (onlyOnMyChannels, matches) =>
    buildSportsPage({
      query: { day: 0, dayStart, dayEnd: dayStart + 24 * HOUR, sport: null, league: null },
      events: [onChannel, nowhere, mine, done],
      matches,
      settings: { region: "US", onlyOnMyChannels },
      follows: { teams: [], pins: [], leagues: [], reminders: [{ eventId: mine.id }] },
      now: NOW
    })
      .dayEvents.map((ev) => ev.id)
      .sort();
  const found = new Map([
    [onChannel.id, [{ channel: { id: "c" }, score: 90 }]],
    [nowhere.id, []]
  ]);
  const all = [onChannel.id, nowhere.id, mine.id, done.id].sort();
  assert.deepEqual(ids(false, found), all);
  assert.deepEqual(ids(true, found), [onChannel.id, mine.id, done.id].sort());
  // Nothing looked for yet: nothing is left out.
  assert.deepEqual(ids(true, new Map()), all);
});

// SportsMatcherPlaybackTest.kt / Android 1.2.0 parity.
test("regional NBC aliases stay in their market even with identical generic sports listings", () => {
  const game = nflGame();
  const channels = [
    "NBC Sports California",
    "NBC Sports CA HD",
    "NBC Sports Bay Area",
    "CA | NBC Sports Boston",
    "NBC Sports Philadelphia",
    "NBC WWLP"
  ].map((name, i) => ({ id: String(i), name }));
  function matched(network) {
    return (
      matchChannels({
        events: [{ ...game, broadcasts: [network] }],
        channels,
        now: NOW,
        programmesFor: () => [
          { title: "Live NFL Football", start: game.startMs, end: game.startMs + HOUR }
        ]
      }).get(game.id) || []
    )
      .map((m) => m.channel.id)
      .sort();
  }
  assert.deepEqual(matched("NBC Sports California"), ["0", "1"]);
  assert.deepEqual(matched("NBC Sports CA"), ["0", "1"]);
  assert.deepEqual(matched("NBC Sports BA"), ["2"]);
  assert.deepEqual(matched("NBC Sports"), ["0", "1", "2", "3", "4"]);
});

test("an earlier game on another network cannot hide a later kickoff", () => {
  const early = { ...nflGame({ id: "early" }), broadcasts: ["FOX"] };
  const late = {
    ...nflGame({ id: "late", start: early.startMs + 25 * 60000 }),
    broadcasts: ["ESPN"]
  };
  const espn = { id: "espn", name: "ESPN HD" };
  const programmesFor = () => [
    { title: "Saturday Night Live", start: early.startMs, end: late.startMs },
    { title: "Live NFL Football", start: late.startMs, end: late.startMs + HOUR }
  ];
  const withBoth = matchChannels({
    events: [early, late],
    channels: [espn],
    programmesFor,
    now: NOW
  });
  assert.equal(withBoth.get(late.id)[0].channel, espn);
  assert.equal(withBoth.has(early.id), false);
});

test("dotted club initials match compact names; unscheduled guide slots are not games", () => {
  assert.equal(norm("N.E.C. vs A.C. Milan"), norm("NEC vs AC Milan"));
  assert.equal(norm("St. Louis and A. Smith"), " st louis and a smith ");
  const game = nflGame();
  const espn = { id: "espn", name: "ESPN HD" };
  const programmesFor = () => [
    { title: "Event 6 Not Scheduled", start: game.startMs, end: game.startMs + HOUR }
  ];
  assert.equal(
    matchChannels({ events: [game], channels: [espn], programmesFor, now: NOW }).has(game.id),
    false
  );
});

test("sliced scan finds late guide/name candidates and supports invalidation", async () => {
  const { matchChannelsSliced } = await import("./sportsMatcher.js");
  const game = nflGame();
  const channels = Array.from({ length: 16683 }, (_, i) => ({
    id: String(i),
    name: `Fixture Station ${i}`
  }));
  channels[16682].name = game.title;
  const programmesFor = (channel) => [
    {
      title: channel.id === "16000" ? game.title : `Local News ${channel.id}`,
      start: game.startMs,
      end: game.startMs + HOUR
    }
  ];
  let ticks = 0;
  const elapsedAt = performance.now();
  let sliceStart = elapsedAt;
  const slices = [];
  const input = { events: [game], channels, programmesFor, now: NOW };
  const found = await matchChannelsSliced(input, {
    yieldTask: () => {
      slices.push(performance.now() - sliceStart);
      ticks += 1;
      return new Promise((resolve) =>
        setTimeout(() => {
          sliceStart = performance.now();
          resolve();
        }, 0)
      );
    }
  });
  slices.push(performance.now() - sliceStart);
  assert.deepEqual(
    found
      .get(game.id)
      .map((m) => m.channel.id)
      .sort(),
    ["16000", "16682"]
  );
  assert.ok(ticks > 0);
  if (process.env.SPORTS_BENCH)
    console.log(
      `16683 channels: elapsed=${(performance.now() - elapsedAt).toFixed(1)}ms; slices=${slices.length}; longest=${Math.max(...slices).toFixed(1)}ms`
    );
  let current = true;
  assert.equal(
    await matchChannelsSliced(input, {
      budgetMs: 0,
      isCurrent: () => current,
      yieldTask: async () => {
        current = false;
      }
    }),
    null
  );
});

test("overlapping game windows reuse guide data only within the same revision", () => {
  const event = { ...nflGame(), broadcasts: [] };
  const channels = [{ id: "a", name: "Station A" }];
  let reads = 0;
  const programmesFor = () => {
    reads += 1;
    return [{ title: event.title, start: event.startMs, end: event.startMs + HOUR }];
  };
  const results = (events, guideRevision) =>
    matchChannels({ events, now: NOW, channels, programmesFor, guideRevision });
  const later = { ...event, id: "later", startMs: event.startMs + 10 * 60000 };
  assert.ok(results([event, later], 1).has(event.id));
  assert.equal(reads, 1);
  const changed = { ...event, startMs: event.startMs + 60000 };
  assert.ok(results([changed], 1).has(event.id));
  assert.equal(reads, 1);
  assert.ok(results([changed], 2).has(event.id));
  assert.equal(reads, 2);
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  competitionStandings,
  hasStandingsFeed,
  liveTable,
  parseMilbStandings,
  parseStandings,
  playoffLines,
  standingsUrl,
  standingsView,
  tableWindows
} from "./sportsStandings.js";

const nfl = { id: "football/nfl", sport: "AMERICAN_FOOTBALL", name: "NFL" };
const premier = { id: "soccer/eng.1", sport: "FOOTBALL", name: "Premier League" };
const stat = (name, value) => ({ name, value, displayValue: String(value) });
const team = (id, stats = [], extras = {}) => ({
  team: { id, displayName: id, logos: [{ href: "https://example.com/logo.png" }] },
  stats,
  ...extras
});
const group = (name, entries, extra = {}) => ({
  name,
  standings: { season: "2026", entries },
  ...extra
});
const record = (id, seed, wins, pct) =>
  team(id, [
    stat("playoffSeed", seed),
    stat("wins", wins),
    stat("losses", 10 - wins),
    stat("winPercent", pct),
    stat("ties", 0)
  ]);

test("ESPN URL and seed-sorted divisions, conference, league, and cutoff", () => {
  assert.match(standingsUrl(nfl), /football\/nfl\/standings\?level=3$/);
  assert.match(standingsUrl(premier), /soccer\/eng\.1\/standings$/);
  assert.equal(standingsUrl({ id: "tennis/atp", sport: "TENNIS" }), null);
  const table = parseStandings(
    nfl,
    {
      children: [
        {
          name: "American Football Conference",
          children: [
            group("AFC East", [record("B", 3, 5, 0.5), record("A", 1, 9, 0.9)]),
            group("AFC North", [record("C", 2, 8, 0.8)])
          ]
        },
        {
          name: "National Football Conference",
          children: [group("NFC North", [record("D", 1, 10, 1)])]
        }
      ]
    },
    10
  );
  const ids = (groups) => groups.map((g) => g.rows.map((r) => r.id));
  assert.equal(table.fetchedAt, 10);
  assert.equal(table.season, "2026");
  assert.deepEqual(
    table.columns.map((c) => c[1]),
    ["W", "L", "PCT"]
  );
  assert.deepEqual(ids(standingsView(table, "division")), [["A", "B"], ["C"]]);
  assert.deepEqual(ids(standingsView(table, "conference")), [["A", "C", "B"]]);
  assert.deepEqual(ids(standingsView(table, "league")), [["D", "A", "C", "B"]]);
  assert.deepEqual(playoffLines(table, "conference"), [[7, "Playoff line"]]);
});

test("college comes in conference tabs and derives missing W-L-PCT from totals", () => {
  const college = { id: "football/college-football", name: "College Football" };
  const total = { name: "overall", type: "total", summary: "8-2-1" };
  const conf = { name: "conferences", type: "vsConf", summary: "5-1" };
  const data = {
    children: [
      group("Atlantic Coast Conference", [team("A", [total, conf])], { shortName: "ACC" }),
      {
        name: "Sun Belt",
        shortName: "Sun Belt",
        children: [
          group("Sun Belt East", [team("B", [total])]),
          group("Sun Belt West", [team("C", [total])])
        ]
      }
    ]
  };
  const table = parseStandings(college, data);
  assert.ok(table.groupTabs);
  assert.equal(table.groups[0].short, "ACC");
  assert.equal(table.groups[0].rows[0].values.winPercent, ".773");
  assert.equal(table.groups[0].rows[0].values.conf, "5-1");
  assert.deepEqual(
    standingsView(table, "division", "Sun Belt").map((g) => g.name),
    ["Sun Belt East", "Sun Belt West"]
  );
});

test("football live projection counts each in-progress match once and moves place zones", () => {
  const row = (id, rank, pts, description) =>
    team(
      id,
      [
        stat("rank", rank),
        stat("gamesPlayed", 8),
        stat("wins", 2),
        stat("ties", 3),
        stat("losses", 3),
        stat("points", pts),
        stat("pointDifferential", 1)
      ],
      description ? { note: { description } } : {}
    );
  const table = parseStandings(
    premier,
    group("Premier League", [row("A", 1, 12, "Champions League"), row("B", 2, 10)])
  );
  assert.deepEqual(
    table.columns.map((c) => c[1]),
    ["P", "W", "D", "L", "GD", "PTS"]
  );
  const event = {
    id: "game",
    state: "LIVE",
    status: "67'",
    home: { team: { id: "B" }, score: "2" },
    away: { team: { id: "A" }, score: "0" }
  };
  const live = liveTable(table.groups[0], [
    event,
    event,
    { ...event, id: "final", state: "POST" },
    { ...event, id: "invalid", home: { ...event.home, score: null } }
  ]);
  assert.equal(live.liveGames, 1);
  const [b, a] = live.rows;
  assert.deepEqual(
    [b.id, b.values.points, b.change, b.zone.label, b.liveScore],
    ["B", "13", 1, "Champions League", "2–0"]
  );
  assert.deepEqual([a.values.points, a.values.losses, a.liveScore], ["12", "4", "0–2"]);
  assert.equal(table.groups[0].rows[0].id, "A");
});

test("hockey and driver tables use the provider's appropriate columns", () => {
  const hockey = parseStandings(
    { id: "hockey/nhl" },
    group("NHL", [team("A", [stat("gamesPlayed", 8), stat("otLosses", 2), stat("points", 10)])])
  );
  assert.deepEqual(
    hockey.columns.map((c) => c[1]),
    ["GP", "OTL", "PTS"]
  );
  const driver = (id, points) => ({
    athlete: { id, displayName: id },
    stats: [stat("championshipPts", points)]
  });
  const racing = parseStandings(
    { id: "racing/f1" },
    {
      children: [
        group("Drivers", [driver("A", 50), driver("B", 32)]),
        group("Constructors", [team("T")])
      ]
    }
  );
  assert.equal(racing.groups.length, 1);
  assert.deepEqual(
    racing.groups[0].rows.map((r) => r.values.behind),
    ["–", "-18"]
  );
  assert.equal(parseStandings(premier, { children: [] }), null);
});

test("mini-table windows retain marked teams across distant rows or divisions", () => {
  const rows = (prefix) => Array.from({ length: 15 }, (_, i) => ({ id: `${prefix}${i}` }));
  const groups = [
    { name: "North", rows: rows("N") },
    { name: "South", rows: rows("S") }
  ];
  const allIds = (windows) => [].concat(...windows.map((w) => w.rows.map((r) => r.id)));
  for (const ids of [
    ["N0", "N14"],
    ["N5", "S12"],
    ["N2", "N7"]
  ]) {
    const windows = tableWindows({ groups }, new Set(ids), 6);
    const shown = allIds(windows);
    assert.ok(shown.length <= 6);
    ids.forEach((id) => assert.ok(shown.includes(id), `Missing ${id}`));
  }
});

test("keyless MiLB standings preserve division, rank and winning percentage", () => {
  const league = { id: "milb/11", name: "Triple-A", feed: "milb" };
  assert.equal(standingsUrl(league), null);
  assert.ok(hasStandingsFeed(league));
  const raw = {
    records: [
      {
        division: { id: 1 },
        teamRecords: [
          {
            team: { id: 81, name: "Buffalo Bisons", teamName: "Bisons" },
            divisionRank: "1",
            winningPercentage: ".600",
            wins: 6,
            losses: 4
          }
        ]
      }
    ]
  };
  const table = parseMilbStandings(league, raw, {}, { divisions: [{ id: 1, name: "East" }] }, 2026);
  assert.equal(table.source, "MiLB");
  assert.equal(table.groups[0].name, "East");
  assert.equal(table.groups[0].rows[0].values.winPercent, ".600");
});

test("multi-competitor standings prefer the started race and suppress placeholder scores", () => {
  const competitors = [
    { athlete: { displayName: "Third" }, order: 3, score: "0" },
    { athlete: { displayName: "First" }, order: 1, score: { displayValue: "1:25" } },
    { team: { displayName: "Second" }, order: 2 }
  ];
  const competition = (state, type, rows) => ({
    status: { type: { state } },
    type: { name: type },
    competitors: rows
  });
  const rows = competitionStandings({
    competitions: [
      competition("post", "Qualifying", competitors.concat(competitors)),
      competition("in", "Race", competitors),
      competition("pre", "Race", competitors)
    ]
  });
  assert.deepEqual(rows, [
    { pos: 1, name: "First", score: "1:25" },
    { pos: 2, name: "Second", score: "" },
    { pos: 3, name: "Third", score: "" }
  ]);
});

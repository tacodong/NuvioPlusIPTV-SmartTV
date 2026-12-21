import test from "node:test";
import assert from "node:assert/strict";
import { leagueOf } from "./sportsCatalog.js";
import {
  eventStandings,
  hasGameData,
  matchesOf,
  num,
  parseExtras,
  parseIncidents,
  parseMoments,
  parsePeriods,
  parseScoringPlays,
  periodsAddUp,
  preGameTeams,
  standingsOf,
  summaryUrl,
  withExtraMoments
} from "./sportsGameData.js";

const NOW = Date.UTC(2026, 11, 21, 22, 0, 0);

function team(id, name, abbr) {
  return { id, name, fullName: name, abbr, color: null, altColor: null, logo: null };
}

const SOCCER_EV = {
  id: "espn:soccer/eng.1:401879204",
  leagueId: "soccer/eng.1",
  espnId: "401879204",
  state: "POST",
  home: { team: team("359", "Arsenal", "ARS"), score: "3", home: true },
  away: { team: team("360", "Man United", "MAN"), score: "2", home: false }
};

const SOCCER = {
  header: {
    competitions: [
      {
        competitors: [
          {
            homeAway: "home",
            team: { id: "359", abbreviation: "ARS" },
            linescores: [{ displayValue: "2" }, { displayValue: "1" }]
          },
          {
            homeAway: "away",
            team: { id: "360", abbreviation: "MAN" },
            linescores: [{ displayValue: "1" }, { value: 1 }]
          }
        ]
      }
    ]
  },
  keyEvents: [
    { type: { text: "Kickoff", type: "kickoff" }, clock: { displayValue: "" } },
    {
      id: "1",
      type: { text: "Goal", type: "goal" },
      text: "Goal! Arsenal 1, Manchester United 0. Christos Tzolis…",
      clock: { value: 397, displayValue: "7'" },
      period: { number: 1 },
      scoringPlay: true,
      team: { id: "359", displayName: "Arsenal" },
      participants: [
        { athlete: { displayName: "Christos Tzolis" } },
        { athlete: { displayName: "Gabriel Magalhães" } }
      ]
    },
    {
      id: "2",
      type: { text: "Start Delay", type: "start-delay" },
      text: "Delay in match because of an injury Ezri Konsa (Arsenal).",
      clock: { displayValue: "14'" }
    },
    {
      id: "3",
      type: { text: "Yellow Card", type: "yellow-card" },
      clock: { value: 1500, displayValue: "25'" },
      period: { number: 1 },
      team: { id: "360" },
      participants: [{ athlete: { displayName: "Bruno Fernandes" } }]
    },
    {
      id: "4",
      type: { text: "Halftime", type: "halftime" },
      clock: { displayValue: "45'+2'" }
    },
    {
      id: "5",
      type: { text: "Substitution", type: "substitution" },
      text: "Substitution, Arsenal. Kai Havertz replaces Christos Tzolis.",
      clock: { value: 3700, displayValue: "62'" },
      period: { number: 2 },
      team: { id: "359" }
    }
  ],
  commentary: [
    {
      text: "Delay in match because of an injury Ezri Konsa (Arsenal).",
      time: { displayValue: "14'" }
    }
  ],
  lastFiveGames: [
    {
      team: { id: "359", displayName: "Arsenal" },
      events: [{ gameResult: "W" }, { gameResult: "D" }, { gameResult: "L" }]
    },
    { team: { id: "360", displayName: "Manchester United" }, events: [] }
  ],
  rosters: [
    {
      team: { id: "359", displayName: "Arsenal" },
      formation: "4-2-3-1",
      roster: [1, 2, 3, 4, 5, 6].map((n) => ({
        starter: n !== 6,
        jersey: String(n),
        athlete: { shortName: `P. Player${n}` }
      }))
    }
  ],
  standings: {
    header: "Premier League",
    groups: [
      {
        header: "English Premier League Standings",
        standings: {
          entries: [
            ["359", "Arsenal", 1, 37],
            ["1", "Chelsea", 2, 33],
            ["2", "Liverpool", 3, 31],
            ["3", "Spurs", 4, 30],
            ["4", "Villa", 5, 29],
            ["5", "Newcastle", 6, 27],
            ["360", "Man United", 7, 26],
            ["6", "Fulham", 8, 25],
            ["7", "Brentford", 9, 24],
            ["8", "Everton", 10, 20]
          ].map(([id, name, rank, pts]) => ({
            id,
            team: name,
            stats: [
              { name: "gamesPlayed", displayValue: "16" },
              { name: "pointDifferential", displayValue: "+3" },
              { name: "points", displayValue: String(pts) },
              { name: "rank", displayValue: String(rank) }
            ]
          }))
        }
      }
    ]
  },
  gameInfo: {
    venue: { fullName: "Emirates Stadium", address: { city: "London", country: "England" } },
    attendance: 60259,
    officials: [
      { displayName: "Linesman A", position: { name: "Assistant" }, order: 2 },
      { displayName: "Michael Oliver", position: { name: "Referee" }, order: 1 }
    ]
  },
  boxscore: {
    teams: [
      {
        homeAway: "away",
        team: { id: "360" },
        statistics: [
          { name: "possessionPct", displayValue: "45.2", label: "Possession" },
          { name: "totalShots", displayValue: "9", label: "SHOTS" },
          { name: "shotsOnTarget", displayValue: "3", label: "ON GOAL" },
          { name: "wonCorners", displayValue: "4", label: "Corner Kicks" }
        ]
      },
      {
        homeAway: "home",
        team: { id: "359" },
        statistics: [
          { name: "possessionPct", displayValue: "54.8", label: "Possession" },
          { name: "totalShots", displayValue: "15", label: "SHOTS" },
          { name: "shotsOnTarget", displayValue: "7", label: "ON GOAL" },
          { name: "wonCorners", displayValue: "6", label: "Corner Kicks" }
        ]
      }
    ]
  }
};

test("summary address", () => {
  assert.equal(
    summaryUrl(leagueOf("soccer/eng.1"), "401879204"),
    "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1/summary?event=401879204"
  );
  assert.equal(hasGameData(SOCCER_EV), true);
  assert.equal(hasGameData({ ...SOCCER_EV, id: "guide:1", espnId: null }), false);
});

test("numbers for the bars", () => {
  assert.equal(num("54.2%"), 54.2);
  assert.equal(num("24:12"), 1452);
  assert.equal(num("4-11"), 4);
  assert.equal(num("--"), null);
});

test("scoring plays: ESPN's list, else scoring plays, else goals", () => {
  const nfl = parseScoringPlays({
    scoringPlays: [
      {
        type: { abbreviation: "TD" },
        scoringType: { abbreviation: "TD" },
        text: "Jordan Love 12 Yd Rush (Trey Smack Kick)",
        awayScore: 0,
        homeScore: 7,
        period: { number: 2 },
        clock: { displayValue: "11:27" },
        team: { abbreviation: "GB" }
      }
    ]
  });
  assert.deepEqual(nfl, [
    {
      clock: "2nd 11:27",
      teamAbbr: "GB",
      text: "TD · Jordan Love 12 Yd Rush (Trey Smack Kick)",
      awayScore: "0",
      homeScore: "7"
    }
  ]);
  const nba = parseScoringPlays({
    header: { competitions: [{ competitors: [{ team: { id: "27", abbreviation: "WSH" } }] }] },
    plays: [
      { scoringPlay: false, text: "Jumpball" },
      {
        scoringPlay: true,
        text: "Anthony Davis makes alley oop dunk",
        period: { number: 1, displayValue: "1st Quarter" },
        clock: { displayValue: "11:42" },
        team: { id: "27" },
        awayScore: 2,
        homeScore: 0
      }
    ]
  });
  assert.equal(nba.length, 1);
  assert.equal(nba[0].clock, "1st 11:42");
  assert.equal(nba[0].teamAbbr, "WSH");
  const goals = parseScoringPlays(SOCCER);
  assert.equal(goals.length, 1);
  assert.equal(goals[0].clock, "7'");
  assert.equal(goals[0].teamAbbr, "Arsenal");
});

test("score by period", () => {
  const periods = parsePeriods(SOCCER);
  assert.deepEqual(periods["359"], ["2", "1"]);
  assert.deepEqual(periods["360"], ["1", "1"]);
  assert.equal(periodsAddUp([{ score: "3", periods: ["2", "1"] }]), true);
  assert.equal(periodsAddUp([{ score: "32", periods: ["0", "0"] }]), false);
});

test("key events become the Events list", () => {
  const moments = parseMoments(SOCCER, "359");
  assert.deepEqual(
    moments.map((m) => [m.clock, m.kind, m.home, m.title]),
    [
      ["7'", "GOAL", true, "Christos Tzolis"],
      ["25'", "YELLOW", false, "Bruno Fernandes"],
      ["45'+2'", "BREAK", null, "Half time"],
      ["62'", "SUB", true, "Kai Havertz"]
    ]
  );
  assert.equal(moments[0].detail, "Assist: Gabriel Magalhães");
  assert.equal(moments[3].detail, "Off: Christos Tzolis");
});

test("incidents: injuries from the commentary, merged with key events", () => {
  const incidents = parseIncidents(SOCCER, SOCCER_EV, "FOOTBALL");
  const kinds = incidents.map((i) => i.kind);
  assert.deepEqual(kinds, ["SCORE", "INJURY", "YELLOW_CARD", "SUBSTITUTION"]);
  assert.equal(incidents[0].teamAbbr, "ARS");
  const merged = withExtraMoments(parseMoments(SOCCER, "359"), incidents, "359");
  assert.deepEqual(
    merged.map((m) => m.kind),
    ["GOAL", "INJURY", "YELLOW", "BREAK", "SUB"]
  );
});

test("extras: stats, form, line-ups, table, match info", () => {
  const x = parseExtras(SOCCER, SOCCER_EV, "FOOTBALL");
  assert.deepEqual(
    x.stats.map((st) => [st.label, st.away, st.home]),
    [
      ["POSSESSION", "45.2", "54.8"],
      ["SHOTS", "9", "15"],
      ["ON GOAL", "3", "7"],
      ["CORNER KICKS", "4", "6"]
    ]
  );
  assert.deepEqual(x.form, [{ teamId: "359", team: "Arsenal", results: ["L", "D", "W"] }]);
  assert.equal(x.lineups.length, 1);
  assert.equal(x.lineups[0].formation, "4-2-3-1");
  assert.equal(x.lineups[0].players[0], "1 P. Player1");
  // Top three, then one either side of each team, within eight rows.
  assert.deepEqual(
    x.table.map((r) => [r.pos, r.team, r.mine]),
    [
      ["1", "Arsenal", true],
      ["2", "Chelsea", false],
      ["3", "Liverpool", false],
      ["6", "Newcastle", false],
      ["7", "Man United", true],
      ["8", "Fulham", false]
    ]
  );
  assert.deepEqual(x.tableHead, ["P", "GD", "Pts"]);
  assert.equal(x.tableTitle, "English Premier League Standings");
  assert.equal(x.venue, "Emirates Stadium");
  assert.equal(x.city, "London, England");
  assert.equal(x.referee, "Michael Oliver");
  assert.equal(x.attendance, 60259);
  assert.equal(x.homeWin, null);
});

test("chances: the prediction, then the latest win probability", () => {
  const ev = {
    ...SOCCER_EV,
    home: { team: team("12", "Chiefs", "KC"), home: true },
    away: { team: team("17", "Patriots", "NE"), home: false }
  };
  const before = parseExtras(
    { predictor: { homeTeam: { gameProjection: "85.5" }, awayTeam: { gameProjection: "14.4" } } },
    ev,
    "AMERICAN_FOOTBALL"
  );
  assert.equal(before.homeWin, 85.5);
  assert.equal(before.awayWin, 14.4);
  assert.equal(before.draw, null);
  const during = parseExtras(
    {
      predictor: { homeTeam: { gameProjection: "85.5" }, awayTeam: { gameProjection: "14.4" } },
      winprobability: [
        { homeWinPercentage: 0.5, tiePercentage: 0 },
        { homeWinPercentage: 0.25, tiePercentage: 0.1 }
      ]
    },
    ev,
    "AMERICAN_FOOTBALL"
  );
  assert.equal(during.homeWin, 25);
  assert.equal(Math.round(during.awayWin), 65);
  assert.equal(Math.round(during.draw), 10);
  assert.deepEqual(during.winHistory, [0.5, 0.25]);
  const teams = preGameTeams(ev, before);
  assert.equal(teams["12"].win, 85.5);
});

test("leaders: each team's in turn, and box-score standouts", () => {
  const x = parseExtras(
    {
      leaders: [
        {
          team: { id: "17" },
          leaders: [
            {
              displayName: "Points",
              leaders: [
                {
                  displayValue: "22",
                  value: 22,
                  athlete: {
                    displayName: "Trey Murphy III",
                    jersey: "7",
                    position: { abbreviation: "F" }
                  }
                }
              ]
            },
            {
              displayName: "Passing Yards",
              shortDisplayName: "Passing Yards",
              leaders: [{ displayValue: "22/31, 236 YDS", athlete: { displayName: "Q B" } }]
            }
          ]
        },
        {
          team: { id: "27" },
          leaders: [
            {
              displayName: "Points",
              leaders: [
                { displayValue: "18", value: 18, athlete: { displayName: "Anthony Davis" } }
              ]
            }
          ]
        }
      ],
      boxscore: {
        players: [
          {
            team: { id: "27" },
            statistics: [
              {
                labels: ["MIN", "PTS", "REB", "AST"],
                athletes: [
                  { athlete: { displayName: "Bench Guy" }, stats: ["20", "15", "4", "--"] },
                  { athlete: { displayName: "DNP" }, didNotPlay: true, stats: [] }
                ]
              }
            ]
          }
        ]
      }
    },
    SOCCER_EV,
    "BASKETBALL"
  );
  assert.deepEqual(
    x.performers.map((p) => [p.category, p.name, p.value]),
    [
      ["POINTS", "Trey Murphy III", 22],
      ["POINTS", "Anthony Davis", 18],
      ["PASSING", "Q B", 22]
    ]
  );
  assert.deepEqual(x.standouts, [
    {
      name: "Bench Guy",
      line: "15 PTS · 4 REB",
      teamId: "27",
      athleteId: null,
      photo: null,
      jersey: null,
      position: null
    }
  ]);
});

test("a race's order and a fight card", () => {
  const race = {
    competitions: [
      {
        type: { abbreviation: "Qual" },
        status: { type: { state: "post" } },
        competitors: [1, 2, 3].map((n) => ({ order: n, athlete: { displayName: `Q${n}` } }))
      },
      {
        type: { abbreviation: "Race" },
        status: { type: { state: "in" } },
        competitors: [
          { order: 2, athlete: { displayName: "Norris" } },
          { order: 1, athlete: { displayName: "Verstappen" }, score: "0" },
          { order: 3, athlete: { displayName: "Leclerc" }, score: { displayValue: "+4.2" } }
        ]
      }
    ]
  };
  assert.deepEqual(standingsOf(race), [
    { pos: "1", name: "Verstappen", detail: null },
    { pos: "2", name: "Norris", detail: null },
    { pos: "3", name: "Leclerc", detail: "+4.2" }
  ]);
  assert.deepEqual(eventStandings(leagueOf("racing/f1"), race, "LIVE", NOW).length, 3);
  const card = {
    competitions: [
      {
        type: { abbreviation: "Lightweight" },
        status: { type: { state: "post", shortDetail: "KO R1" } },
        date: "2026-12-20T02:00Z",
        competitors: [
          { athlete: { shortName: "A. One" }, winner: false },
          { athlete: { shortName: "B. Two" }, winner: true }
        ]
      },
      {
        type: { abbreviation: "Women's Flyweight" },
        status: { type: { state: "post", shortDetail: "Dec" } },
        date: "2026-12-20T03:00Z",
        competitors: [
          { athlete: { shortName: "C. Main" }, winner: true },
          { athlete: { shortName: "D. Event" }, winner: false }
        ]
      }
    ]
  };
  assert.deepEqual(matchesOf(card, true, NOW), [
    { pos: "W Flyweight", name: "C. Main def. D. Event", detail: "Dec" },
    { pos: "Lightweight", name: "B. Two def. A. One", detail: "KO R1" }
  ]);
  assert.deepEqual(eventStandings(leagueOf("golf/pga"), race, "PRE", NOW), []);
});

// Brian's SportsStandings.kt / SportsLiveTable.kt: public ESPN tables and
// provisional football standings built from the scores already on the hub.
import { fetchText } from "../data/xtreamClient.js";
import { norm } from "./sportsCatalog.js";

const HOUR = 3600000;
const DIVISIONS = ["football/nfl", "basketball/nba", "hockey/nhl", "baseball/mlb"];
const DRIVER_TABLES = [
  "racing/f1",
  "racing/nascar-premier",
  "racing/nascar-secondary",
  "racing/nascar-truck",
  "racing/irl"
];
const EXCLUDED = ["GOLF", "TENNIS", "FIGHTING", "WRESTLING", "DARTS", "SNOOKER"];
const TEXT = {
  table: [
    ["gamesPlayed", "P"],
    ["wins", "W"],
    ["ties", "D"],
    ["losses", "L"],
    ["pointDifferential", "GD"],
    ["points", "PTS"]
  ],
  hockey: [
    ["gamesPlayed", "GP"],
    ["wins", "W"],
    ["losses", "L"],
    ["otLosses", "OTL"],
    ["points", "PTS"],
    ["streak", "STRK"]
  ],
  racing: [
    ["points", "PTS"],
    ["behind", "BEHIND"]
  ],
  record: [
    ["conf", "CONF"],
    ["wins", "W"],
    ["losses", "L"],
    ["ties", "T"],
    ["winPercent", "PCT"],
    ["gamesBehind", "GB"],
    ["streak", "STRK"]
  ]
};
const pending = new Map();
const cache = new Map();
const list = (value) => (Array.isArray(value) ? value.filter(Boolean) : []);
const text = (value) => (value == null || value === "null" ? "" : String(value).trim());
const number = (value) => (text(value) !== "" && isFinite(Number(value)) ? Number(value) : null);
const college = (id) => /college|\.ncaa\./.test(id);

const MLB = "https://statsapi.mlb.com/api/v1/";

export function hasStandingsFeed(league) {
  return Boolean(
    standingsUrl(league) || (league?.feed === "milb" && /^milb\/1[1-4]$/.test(league.id))
  );
}

export function standingsUrl(league) {
  const path = league?.espnPath || league?.id;
  if (
    !path ||
    !/^[\w.-]+\/[\w.-]+$/.test(path) ||
    /^(tsdb|milb|hockeytech)\//.test(path) ||
    path === "cricket/panel" ||
    league.guideOnly ||
    EXCLUDED.indexOf(league.sport) >= 0
  )
    return null;
  if (league.kind === "EVENT" && DRIVER_TABLES.indexOf(path) < 0) return null;
  return `https://site.api.espn.com/apis/v2/sports/${path}/standings${DIVISIONS.indexOf(path) >= 0 ? "?level=3" : ""}`;
}

export function tableSnapshot(league, now = Date.now()) {
  const entry = cache.get(league.id);
  if (!entry) return {};
  if (now >= entry.until) return { table: entry.table };
  return entry;
}

// Deduplicate requests across the page and game tab. A transient failure can
// be retried on re-entry; known non-tables stay out of the picker for 12h.
export function loadStandings(league, { retry = false } = {}) {
  const url = standingsUrl(league);
  if (!hasStandingsFeed(league)) return Promise.resolve({ empty: true });
  const previous = tableSnapshot(league);
  if (pending.has(league.id)) return pending.get(league.id);
  if (previous.until && !(retry && previous.failed)) return Promise.resolve(previous);
  const get = (path) =>
    fetchText(path, { headers: { Accept: "application/json" }, timeoutMs: 20000 }).then(JSON.parse);
  const request = (
    url ? get(url).then((raw) => parseStandings(league, raw)) : fetchMilbStandings(league, get)
  )
    .then((table) => {
      return { table, empty: !table, until: Date.now() + (table ? HOUR : 12 * HOUR) };
    })
    .catch((error) =>
      error.status === 404
        ? { empty: true, until: Date.now() + 12 * HOUR }
        : { table: previous.table, failed: true, until: Date.now() + 60000 }
    )
    .then((entry) => {
      cache.set(league.id, entry);
      pending.delete(league.id);
      return entry;
    });
  pending.set(league.id, request);
  return request;
}

function zoneColor(label) {
  if (/relegat/i.test(label)) return "#e53935";
  if (/champions/i.test(label)) return "#2b7de9";
  if (/conference/i.test(label)) return "#27ae60";
  if (/europa/i.test(label)) return "#f39c12";
  if (/play/i.test(label)) return "#8e6cef";
  if (/promot/i.test(label)) return "#2e9e5b";
  return "#5fa8e6";
}

function parseEntry(entry, kind) {
  const who = entry.team || entry.athlete;
  const id = text(who?.id);
  const name = text(who?.displayName) || text(who?.name);
  if (!id || !name) return null;
  const values = Object.create(null);
  const stats = Object.create(null);
  const records = Object.create(null);
  list(entry.stats).forEach((stat) => {
    const type = text(stat.type).toLowerCase();
    if (type) records[type] = text(stat.summary) || text(stat.displayValue);
    const key = text(stat.name);
    if (!key || stats[key]) return;
    stats[key] = stat;
    const value = text(stat.displayValue);
    if (value) values[key] = value;
  });
  const n = (key) => number(stats[key]?.value);
  const record = records.total;
  let pct = n("winPercent");
  if (kind === "record" && /^\d+\s*-\s*\d+(?:\s*-\s*\d+)?$/.test(record || "")) {
    const [w, l, t = 0] = record.split("-").map(Number);
    if (!values.wins) values.wins = String(w);
    if (!values.losses) values.losses = String(l);
    if (!values.ties && record.split("-").length === 3) values.ties = String(t);
    if (pct == null && w + l + t) {
      pct = (w + t / 2) / (w + l + t);
      if (!values.winPercent) values.winPercent = pct.toFixed(3).replace(/^0/, "");
    }
  }
  if (records.vsconf) values.conf = records.vsconf;
  if (values.gamesBehind === "-") values.gamesBehind = "–";
  if (kind === "racing" && values.championshipPts) values.points = values.championshipPts;
  const note = text(entry.note?.description);
  const color = text(entry.note?.color);
  const clincher = values.clincher;
  return {
    id,
    name,
    shortName: text(who.shortDisplayName) || text(who.shortName) || name,
    abbr: text(who.abbreviation) || name.slice(0, 3).toUpperCase(),
    logo: text(list(who.logos)[0]?.href) || text(who.flag?.href),
    color: who.color,
    altColor: who.alternateColor,
    pos: Math.floor(n("rank") || 0),
    seed: Math.floor(n("playoffSeed") || 0),
    values,
    record,
    home: records.home || records.homerecord,
    road: records.road || records.away || records.awayrecord,
    change: n("rankChange"),
    clincher: clincher && clincher !== "*" && clincher.length <= 2 ? clincher : null,
    clincherText: text(stats.clincher?.description),
    zone: note
      ? {
          label: note,
          color: /^#?[0-9a-f]{6}$/i.test(color) ? `#${color.replace(/^#/, "")}` : zoneColor(note)
        }
      : null,
    sortValue:
      kind === "record"
        ? (pct || 0) * 1000 + (number(values.wins) || 0)
        : (n("points") || n("championshipPts") || 0) * 1000 + (n("pointDifferential") || 0)
  };
}

export function parseStandings(league, root, fetchedAt = Date.now()) {
  const leaves = [];
  const shortNames = new Map();
  function walk(node, parent) {
    const entries = list(node.standings?.entries);
    const name = text(node.name) || text(node.abbreviation) || league.name;
    if (node.shortName) shortNames.set(name, node.shortName);
    if (entries.length) leaves.push({ node, name, parent, entries });
    list(node.children).forEach((child) => walk(child, node === root ? null : name));
  }
  if (root) walk(root, null);
  if (!leaves.length) return null;
  const statNames = new Set();
  const drivers = Boolean(leaves[0].entries[0].athlete);
  const used = drivers ? leaves.slice(0, 1) : leaves;
  used.forEach((leaf) => list(leaf.entries[0].stats).forEach((s) => statNames.add(s.name)));
  const kind = drivers
    ? "racing"
    : statNames.has("otLosses")
      ? "hockey"
      : league.sport === "FOOTBALL" ||
          (statNames.has("points") && statNames.has("ties") && !statNames.has("winPercent"))
        ? "table"
        : "record";
  const isCollege = college(league.id);
  const groups = used
    .map(({ name, parent, entries }) => {
      const rows = entries.map((entry) => parseEntry(entry, kind)).filter(Boolean);
      if (rows.every((row) => row.pos > 0)) rows.sort((a, b) => a.pos - b.pos);
      else if (rows.every((row) => row.seed > 0)) rows.sort((a, b) => a.seed - b.seed);
      rows.forEach((row, i) => {
        if (row.pos <= 0) row.pos = i + 1;
        const lead = number(rows[0].values.points);
        const points = number(row.values.points);
        if (drivers && lead != null)
          row.values.behind =
            points == null || i === 0 ? "–" : `-${Math.round((lead - points) * 100) / 100}`;
      });
      return { name, parent, short: isCollege ? shortNames.get(parent || name) : null, rows };
    })
    .filter((g) => g.rows.length);
  if (!groups.length) return null;
  const contains = (predicate) => groups.some((g) => g.rows.some(predicate));
  let columns = TEXT[kind].filter(([key]) => {
    if (key === "conf" && !isCollege) return false;
    if (key === "ties" && kind === "record")
      return contains((r) => r.values.ties && r.values.ties !== "0");
    return key === "behind" || contains((r) => r.values[key]);
  });
  if (columns.length < 2 && !drivers) {
    const keys = new Set();
    const own = list(used[0].entries[0].stats)
      .filter((s) => {
        if (
          !s.name ||
          keys.has(s.name) ||
          /^(rank|rankChange|clincher|playoffSeed)$/.test(s.name) ||
          !text(s.displayValue)
        )
          return false;
        keys.add(s.name);
        return true;
      })
      .slice(0, 7)
      .map((s) => [
        s.name,
        (text(s.abbreviation) || text(s.shortDisplayName) || text(s.displayName) || s.name)
          .toUpperCase()
          .slice(0, 5)
      ]);
    if (own.length >= 2) columns = own;
  }
  if (league.id === "soccer/caf.nations_qual" && kind === "table")
    groups.forEach((g) => qualifyingZones(g.rows));
  const conferences = Array.from(new Set(groups.map((g) => g.parent).filter(Boolean)));
  const tabs = Array.from(new Set(groups.map((g) => g.parent || g.name)));
  const season = used[0].node.standings;
  return {
    leagueId: league.id,
    name: league.name,
    kind,
    groups,
    columns,
    season: season.seasonDisplayName || season.season,
    source: "ESPN",
    fetchedAt,
    conferences,
    tabs,
    hasDivisions: !isCollege && conferences.length > 0,
    groupTabs: isCollege && tabs.length > 1
  };
}

function qualifyingZones(rows) {
  if (rows.length < 2) return;
  const host = (r) => [r.name, r.shortName].some((s) => /^(kenya|tanzania|uganda)$/i.test(s));
  const contenders = rows.filter((r) => !host(r));
  const places = contenders.length === rows.length ? 2 : 1;
  const pts = (r) => Number(r.values.points) || 0;
  const left = (r) => Math.max(0, 2 * (rows.length - 1) - (Number(r.values.gamesPlayed) || 0));
  const most = (r) => pts(r) + left(r) * 3;
  const finished = contenders.every((r) => !left(r));
  rows.forEach((r) => {
    const others = contenders.filter((o) => o !== r);
    const inPlace = contenders.indexOf(r) < places;
    const made = finished ? inPlace : others.filter((o) => most(o) >= pts(r)).length < places;
    const out = finished ? !inPlace : others.filter((o) => pts(o) > most(r)).length >= places;
    const zone = host(r)
      ? ["Qualified as hosts", "#d4a017"]
      : made
        ? ["Qualified for the finals", "#2e9e5b"]
        : out
          ? ["Can't qualify", "#6b7280"]
          : inPlace
            ? ["In a qualifying place", "#5fa8e6"]
            : null;
    r.zone = zone ? { label: zone[0], color: zone[1] } : null;
    r.clincher = null;
  });
}

async function fetchMilbStandings(league, get, now = new Date()) {
  const season = now.getFullYear() - (now.getMonth() < 2 ? 1 : 0);
  const params = `sportId=${league.id.split("/")[1]}&season=${season}`;
  const [leagues, divisions] = await Promise.all([
    get(`${MLB}leagues?${params}`),
    get(`${MLB}divisions?${params}`).catch(() => null)
  ]);
  const ids = list(leagues?.leagues)
    .map((l) => l.id)
    .filter((id) => /^\d+$/.test(String(id)));
  if (!ids.length) return null;
  const raw = await get(
    `${MLB}standings?leagueId=${ids.join(",")}&season=${season}&standingsTypes=regularSeason&hydrate=team`
  );
  return parseMilbStandings(league, raw, leagues, divisions, season);
}

export function parseMilbStandings(league, raw, leagues, divisions, season) {
  const names = (items) => new Map(list(items).map((item) => [String(item.id), item.name]));
  const byDivision = names(divisions?.divisions);
  const byLeague = names(leagues?.leagues);
  const stat = (name, value) => ({ name, displayValue: value, value });
  const children = list(raw?.records).map((rec) => ({
    name:
      byDivision.get(String(rec.division?.id)) ||
      rec.division?.name ||
      byLeague.get(String(rec.league?.id)) ||
      rec.league?.name ||
      "Standings",
    standings: {
      season,
      entries: list(rec.teamRecords).map((r) => ({
        team: r.team
          ? {
              ...r.team,
              displayName: r.team.name,
              shortDisplayName: r.team.teamName,
              logos: [
                {
                  href: `https://www.mlbstatic.com/team-logos/${encodeURIComponent(r.team.id)}.svg`
                }
              ]
            }
          : null,
        stats: [
          stat("wins", r.wins),
          stat("losses", r.losses),
          stat("winPercent", r.winningPercentage),
          stat("gamesBehind", r.gamesBack),
          stat("streak", r.streak?.streakCode),
          stat("rank", r.divisionRank || r.leagueRank)
        ]
      }))
    }
  }));
  const table = parseStandings(league, { children });
  return table ? { ...table, source: "MiLB" } : null;
}

export function shortGroup(name) {
  return (
    {
      "American Football Conference": "AFC",
      "National Football Conference": "NFC",
      "American League": "AL",
      "National League": "NL"
    }[name] || name
  );
}

export function standingsView(table, view, conference) {
  if (table.groupTabs) {
    const tab = table.tabs.indexOf(conference) >= 0 ? conference : table.tabs[0];
    return table.groups.filter((g) => (g.parent || g.name) === tab);
  }
  if (!table.hasDivisions) return table.groups;
  const conf = table.conferences.indexOf(conference) >= 0 ? conference : table.conferences[0];
  const scoped = table.groups.filter((g) => g.parent === conf);
  if (view === "division") return scoped;
  const rows = [].concat(...(view === "league" ? table.groups : scoped).map((g) => g.rows));
  const seeded = view === "conference" && rows.every((r) => r.seed > 0);
  rows.sort((a, b) => (seeded ? a.seed - b.seed : b.sortValue - a.sortValue));
  return [
    {
      name: view === "league" ? table.name : conf,
      rows: rows.map((row, i) => ({ ...row, pos: i + 1 }))
    }
  ];
}

export function playoffLines(table, view) {
  const conference =
    (table.hasDivisions && view === "conference") ||
    (!table.hasDivisions && table.groups.length > 1);
  if (
    table.leagueId === "basketball/wnba" &&
    ((!table.hasDivisions && table.groups.length === 1) || view === "league")
  )
    return [[8, "Playoff line"]];
  if (!conference) return [];
  if (table.leagueId === "basketball/nba")
    return [
      [6, "Playoffs"],
      [10, "Play-In"]
    ];
  const pos = { "football/nfl": 7, "hockey/nhl": 8, "baseball/mlb": 6, "soccer/usa.1": 9 }[
    table.leagueId
  ];
  return pos ? [[pos, "Playoff line"]] : [];
}

export function rowForTeam(rows, team) {
  if (!team) return null;
  const normalize = (s) => norm(s || "").replace(/[^a-z0-9]/g, "");
  const short = normalize(team.name);
  const full = normalize(team.fullName);
  return (
    rows.find((r) => r.id === String(team.id)) ||
    rows.find((r) => {
      const name = normalize(r.name);
      return (
        name && (name === short || name === full || (short && normalize(r.shortName) === short))
      );
    }) ||
    null
  );
}

export function liveTable(group, events) {
  const lines = group.rows.map((row) => ({
    row,
    played: Number(row.values.gamesPlayed) || 0,
    wins: Number(row.values.wins) || 0,
    draws: Number(row.values.ties) || 0,
    losses: Number(row.values.losses) || 0,
    gd: Number(row.values.pointDifferential || row.values.differential) || 0,
    gf: Number(row.values.pointsFor || row.values.goalsFor) || 0,
    pts: Number(row.values.points) || 0
  }));
  const byId = new Map(lines.map((line) => [line.row.id, line]));
  const seen = new Set();
  let liveGames = 0;
  events.forEach((ev) => {
    if (ev.state !== "LIVE" || !ev.home || !ev.away || seen.has(ev.id)) return;
    const hs = number(ev.home.score);
    const as = number(ev.away.score);
    if (hs == null || as == null || hs < 0 || as < 0) return;
    const home = byId.get(rowForTeam(group.rows, ev.home.team)?.id);
    const away = byId.get(rowForTeam(group.rows, ev.away.team)?.id);
    if (!home && !away) return;
    seen.add(ev.id);
    liveGames += 1;
    function apply(line, us, them) {
      if (!line) return;
      line.played += 1;
      line.gd += us - them;
      line.gf += us;
      if (us > them) {
        line.wins += 1;
        line.pts += 3;
      } else if (us < them) line.losses += 1;
      else {
        line.draws += 1;
        line.pts += 1;
      }
      line.liveScore = `${us}–${them}`;
      line.liveClock = ev.status;
    }
    apply(home, hs, as);
    apply(away, as, hs);
  });
  if (!liveGames) return { ...group, liveGames };
  lines.sort(
    (a, b) =>
      b.pts - a.pts || b.gd - a.gd || b.gf - a.gf || b.wins - a.wins || a.row.pos - b.row.pos
  );
  return {
    ...group,
    liveGames,
    rows: lines.map((line, i) => ({
      ...line.row,
      pos: i + 1,
      change: line.row.pos - (i + 1),
      zone: group.rows.find((r) => r.pos === i + 1)?.zone,
      liveScore: line.liveScore,
      liveClock: line.liveClock,
      values: {
        ...line.row.values,
        gamesPlayed: String(line.played),
        wins: String(line.wins),
        ties: String(line.draws),
        losses: String(line.losses),
        pointDifferential: `${line.gd > 0 ? "+" : ""}${line.gd}`,
        points: String(line.pts)
      }
    }))
  };
}

// Brian's mini-table windows: show both marked teams even when they are in
// different divisions or are too far apart for one window.
export function tableWindows(table, marked, fit) {
  const groups = table.groups.filter((g) => g.rows.length);
  if (!groups.length) return [];
  const title = (group) => (groups.length > 1 ? group.short || shortGroup(group.name) : null);
  const around = (rows, at, count) => {
    const n = Math.min(count, rows.length);
    const middle = Math.floor((at[0] + at[at.length - 1]) / 2);
    const start = Math.max(
      0,
      Math.min(
        rows.length - n,
        at[0],
        Math.max(at[at.length - 1] - n + 1, middle - Math.floor(n / 2))
      )
    );
    return rows.slice(start, start + n);
  };
  const hits = groups
    .map((g) => ({
      g,
      at: g.rows.reduce((out, r, i) => (marked.has(r.id) ? out.concat(i) : out), [])
    }))
    .filter((hit) => hit.at.length);
  if (!hits.length) return [{ title: title(groups[0]), rows: groups[0].rows.slice(0, fit) }];
  const { g, at } = hits[0];
  if (hits.length === 1) {
    if (at[at.length - 1] - at[0] < fit)
      return [{ title: title(g), rows: around(g.rows, at, fit) }];
    const half = Math.max(1, Math.floor((fit - 2) / 2));
    return [
      { title: title(g), rows: around(g.rows, [at[0]], half) },
      { title: null, rows: around(g.rows, [at[at.length - 1]], half) }
    ];
  }
  const two = hits.slice(0, 2);
  const room = Math.max(2, fit - 1);
  const whole = two[0].g.rows.length + two[1].g.rows.length <= room;
  return two.map((hit) => ({
    title: title(hit.g),
    rows: whole ? hit.g.rows : around(hit.g.rows, hit.at, Math.floor(room / 2))
  }));
}

// Results for a multi-competitor event, separate from season standings.
export function competitionStandings(ev) {
  const started = list(ev?.competitions).filter(
    (co) => list(co.competitors).length >= 3 && /^(in|post)$/.test(co.status?.type?.state)
  );
  const races = started.filter((co) =>
    /\brace\b|^r$/i.test(
      [co.type?.abbreviation, co.type?.text, co.type?.name].filter(Boolean).join(" ")
    )
  );
  const chosen =
    races[races.length - 1] ||
    started.reduce(
      (best, co) => (!best || co.competitors.length > best.competitors.length ? co : best),
      null
    );
  return list(chosen?.competitors)
    .map((co, i) => {
      const who = co.athlete || co.team;
      const name = text(who?.displayName || who?.shortName || who?.fullName || who?.name);
      const score = text(typeof co.score === "string" ? co.score : co.score?.displayValue);
      return {
        pos: Number(co.order) > 0 ? Number(co.order) : i + 1,
        name,
        score: score === "0" || score === "-" ? "" : score
      };
    })
    .filter((row) => row.name)
    .sort((a, b) => a.pos - b.pos)
    .slice(0, 20);
}

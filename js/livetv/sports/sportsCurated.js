// Curated Sports pages, ported from MuiFootballMenu, MuiLeagueList, MuiFollowPage and MuiUfc.
import {
  allLeagues,
  leagueOf,
  orderedLeagues,
  shownLeagues,
  sportsOrder
} from "./sportsCatalog.js";
const TOP = [
  "soccer/eng.1",
  "soccer/esp.1",
  "soccer/ita.1",
  "soccer/ger.1",
  "soccer/fra.1",
  "soccer/uefa.champions",
  "soccer/uefa.europa",
  "soccer/uefa.europa.conf",
  "soccer/alg.1",
  "soccer/caf.nations",
  "soccer/ksa.1",
  "soccer/usa.1"
];
const CLUB_CUPS = [
  "soccer/uefa.champions",
  "soccer/uefa.europa",
  "soccer/uefa.europa.conf",
  "soccer/uefa.super_cup",
  "soccer/fifa.cwc",
  "soccer/caf.champions",
  "soccer/caf.confed",
  "soccer/conmebol.libertadores"
];
const NATIONAL_TOURNAMENTS = [
  "soccer/fifa.world",
  "soccer/uefa.euro",
  "soccer/uefa.nations",
  "soccer/caf.nations",
  "soccer/conmebol.america"
];
const WOMEN = [
  "soccer/fifa.wwc",
  "soccer/uefa.wchampions",
  "soccer/eng.w.1",
  "soccer/usa.nwsl",
  "soccer/esp.w.1"
];
const DOMESTIC = [
  ["eng", ["soccer/eng.1", "soccer/eng.2", "soccer/eng.fa", "soccer/eng.league_cup"]],
  ["esp", ["soccer/esp.1", "soccer/esp.2", "soccer/esp.copa_del_rey", "soccer/esp.super_cup"]],
  ["ita", ["soccer/ita.1", "soccer/ita.2", "soccer/ita.coppa_italia", "soccer/ita.super_cup"]],
  ["ger", ["soccer/ger.1", "soccer/ger.2", "soccer/ger.dfb_pokal", "soccer/ger.super_cup"]],
  ["fra", ["soccer/fra.1", "soccer/fra.2", "soccer/fra.coupe_de_france"]],
  ["por", ["soccer/por.1", "soccer/por.taca.portugal"]],
  ["ned", ["soccer/ned.1", "soccer/ned.cup"]],
  ["sco", ["soccer/sco.1", "soccer/sco.2", "soccer/sco.tennents", "soccer/sco.cis"]],
  ["alg", ["soccer/alg.1"]],
  ["ksa", ["soccer/ksa.1", "soccer/ksa.kings.cup"]],
  ["bra", ["soccer/bra.1", "soccer/bra.2", "soccer/bra.copa_do_brazil"]],
  ["arg", ["soccer/arg.1", "soccer/arg.copa"]]
];
const COUNTRIES = {
  eng: ["England", "gb-eng"],
  sco: ["Scotland", "gb-sct"],
  esp: ["Spain", "es"],
  ita: ["Italy", "it"],
  ger: ["Germany", "de"],
  fra: ["France", "fr"],
  ned: ["Netherlands", "nl"],
  por: ["Portugal", "pt"],
  bel: ["Belgium", "be"],
  tur: ["Türkiye", "tr"],
  gre: ["Greece", "gr"],
  aut: ["Austria", "at"],
  den: ["Denmark", "dk"],
  swe: ["Sweden", "se"],
  nor: ["Norway", "no"],
  rus: ["Russia", "ru"],
  ksa: ["Saudi Arabia", "sa"],
  bra: ["Brazil", "br"],
  arg: ["Argentina", "ar"],
  col: ["Colombia", "co"],
  chi: ["Chile", "cl"],
  per: ["Peru", "pe"],
  par: ["Paraguay", "py"],
  uru: ["Uruguay", "uy"],
  ecu: ["Ecuador", "ec"],
  bol: ["Bolivia", "bo"],
  ven: ["Venezuela", "ve"],
  mex: ["Mexico", "mx"],
  gua: ["Guatemala", "gt"],
  hon: ["Honduras", "hn"],
  crc: ["Costa Rica", "cr"],
  slv: ["El Salvador", "sv"],
  usa: ["United States", "us"],
  jpn: ["Japan", "jp"],
  chn: ["China", "cn"],
  ind: ["India", "in"],
  aus: ["Australia", "au"],
  can: ["Canada", "ca"],
  rsa: ["South Africa", "za"],
  alg: ["Algeria", "dz"],
  mar: ["Morocco", "ma"]
};
const COUNTRY_PRIORITY = [
  "eng",
  "esp",
  "ita",
  "ger",
  "fra",
  "por",
  "ned",
  "usa",
  "alg",
  "bra",
  "arg",
  "sco",
  "tur",
  "bel",
  "mex",
  "ksa"
];
const TOP_FOOTBALL = [
  "soccer/eng.1",
  "soccer/esp.1",
  "soccer/ita.1",
  "soccer/ger.1",
  "soccer/fra.1",
  "soccer/uefa.champions",
  "soccer/uefa.europa",
  "soccer/uefa.europa.conf",
  "soccer/alg.1",
  "soccer/caf.nations",
  "soccer/usa.1"
];
const INTERNATIONAL = {
  uefa: ["Europe", "eu"],
  conmebol: ["South America", null],
  concacaf: ["North and Central America", null],
  caf: ["Africa", null],
  afc: ["Asia", null],
  world: ["International", null]
};
const CUP =
  /\b(cup|copa|coupe|pokal|coppa|taca|taça|trophy|shield|supercopa|super cup|supercup|reina|charity)\b/i;
export const UFC_LEAGUE_ID = "mma/ufc";
export function leagueOrigin(league) {
  const id = league?.id || "";
  let key = "other";
  if (id.indexOf("soccer/") === 0) {
    const code = id.slice(7).split(".")[0];
    key = COUNTRIES[code] || INTERNATIONAL[code] ? code : "world";
  } else if (
    /(^|\/)(nfl|nba|wnba|mlb|nhl|mls|college|womens-college|mens-college|ncaa|xfl|usfl)/i.test(id)
  )
    key = "usa";
  const [label, flag] = COUNTRIES[key] || INTERNATIONAL[key] || ["", null];
  return { key, label, flag };
}

export function countryRank(key) {
  const i = COUNTRY_PRIORITY.indexOf(key);
  return i >= 0 ? i : INTERNATIONAL[key] ? 900 : 100;
}

export function countryBlocks(leagues) {
  const blocks = new Map();
  leagues.forEach((league) => {
    const origin = leagueOrigin(league);
    if (!blocks.has(origin.key)) blocks.set(origin.key, { origin, leagues: [], cups: [] });
    blocks.get(origin.key)[CUP.test(league.name) ? "cups" : "leagues"].push(league);
  });
  return Array.from(blocks.values()).sort(
    (a, b) =>
      countryRank(a.origin.key) - countryRank(b.origin.key) ||
      a.origin.label.localeCompare(b.origin.label)
  );
}

export function footballMenu(leagues = allLeagues()) {
  const byId = new Map(leagues.map((l) => [l.id, l]));
  const resolve = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);
  return {
    top: resolve(TOP),
    clubCups: resolve(CLUB_CUPS),
    nationalTournaments: resolve(NATIONAL_TOURNAMENTS).concat(
      leagues.filter((l) => l.id.indexOf("soccer/fifa.worldq") === 0)
    ),
    domestic: DOMESTIC.map(([key, ids]) => [key, resolve(ids)]).filter(([, list]) => list.length),
    women: resolve(WOMEN),
    all: countryBlocks(leagues.filter((l) => l.id.indexOf("soccer/") === 0))
  };
}

export function teamLeaguesBySport(settings = {}, follows = {}) {
  const active = new Set(
    shownLeagues(settings)
      .map((l) => l.id)
      .concat(
        follows.pins || [],
        (follows.teams || []).map((t) => t.leagueId)
      )
  );
  const custom = new Set(settings.leagueOrder || []);
  const ordered = orderedLeagues(settings);
  const rank = new Map(ordered.map((l, i) => [l.id, i]));
  const footballRank = (l) => {
    if (l.sport !== "FOOTBALL" || custom.has(l.id)) return 0;
    const i = TOP_FOOTBALL.indexOf(l.id);
    return i === -1 ? 99 : i;
  };
  return sportsOrder(settings)
    .map((sport) => [
      sport,
      ordered
        .filter((l) => l.sport === sport && !l.guideOnly && l.kind !== "EVENT" && l.feed !== "tsdb")
        .sort(
          (a, b) =>
            Number(Boolean(a.women || a.womens)) - Number(Boolean(b.women || b.womens)) ||
            Number(active.has(b.id) || custom.has(b.id)) -
              Number(active.has(a.id) || custom.has(a.id)) ||
            footballRank(a) - footballRank(b) ||
            rank.get(a.id) - rank.get(b.id)
        )
    ])
    .filter(([, leagues]) => leagues.length);
}

export function ufcPageData(events) {
  const cards = new Map();
  events.forEach((event) => {
    if (event.leagueId === UFC_LEAGUE_ID && !cards.has(event.id)) cards.set(event.id, event);
  });
  const list = Array.from(cards.values());
  const upcoming = list
    .filter((event) => event.state !== "POST")
    .sort((a, b) => a.startMs - b.startMs);
  const past = list.filter((event) => event.state === "POST").sort((a, b) => b.startMs - a.startMs);
  const shown = upcoming.concat(past).slice(0, 14);
  return {
    league: leagueOf(UFC_LEAGUE_ID),
    next: upcoming[0] || null,
    upcoming,
    past,
    shown,
    trailers: shown.slice(0, 8)
  };
}

export function ufcCardTitle(title) {
  return (
    String(title || "")
      .split(":")[0]
      .trim() || title
  );
}

export function ufcHasRealTime(ev) {
  if (!ev.hasTime) return false;
  const start = new Date(ev.startMs);
  return start.getHours() !== 0 || start.getMinutes() !== 0;
}

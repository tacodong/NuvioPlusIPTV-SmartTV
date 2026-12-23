// Sports (Nuvio + IPTV): the sports and leagues the Sports page sorts
// everything into, and how guides name teams. Ported from the Android app
// (SportsModels.kt and SportsCatalog.kt); names and rules are kept as they are
// there so both apps find the same channels.

import { LEAGUES } from "./sportsLeagues.js";

export const ALL_REGIONS = ["US", "UK", "IE", "CA", "AU", "OTHER"];

// The sports, in the Android enum's order (its chips and icons).
export const SPORTS = {
  AMERICAN_FOOTBALL: { label: "American Football", icon: "🏈" },
  BASKETBALL: { label: "Basketball", icon: "🏀" },
  HOCKEY: { label: "Hockey", icon: "🏒" },
  BASEBALL: { label: "Baseball", icon: "⚾" },
  FOOTBALL: { label: "Football", icon: "⚽" },
  RUGBY: { label: "Rugby", icon: "🏉" },
  FIGHTING: { label: "Fighting", icon: "🥊" },
  RACING: { label: "Racing", icon: "🏁" },
  GOLF: { label: "Golf", icon: "⛳" },
  TENNIS: { label: "Tennis", icon: "🎾" },
  CRICKET: { label: "Cricket", icon: "🏏" },
  DARTS: { label: "Darts", icon: "🎯" },
  SNOOKER: { label: "Snooker", icon: "🎱" },
  WRESTLING: { label: "Wrestling", icon: "💪" },
  AUSSIE_RULES: { label: "Aussie Rules", icon: "🏉" },
  VOLLEYBALL: { label: "Volleyball", icon: "🏐" },
  LACROSSE: { label: "Lacrosse", icon: "🥍" },
  GAELIC: { label: "Gaelic Games", icon: "☘️" },
  NETBALL: { label: "Netball", icon: "🤾" },
  HANDBALL: { label: "Handball", icon: "🤾" },
  OTHER: { label: "More Sports", icon: "🏅" }
};
const SPORT_ORDER = Object.keys(SPORTS);

// Home team first with "v" (UK style) instead of away team first with "at".
export function homeFirst(sport) {
  return (
    sport === "FOOTBALL" ||
    sport === "RUGBY" ||
    sport === "CRICKET" ||
    sport === "AUSSIE_RULES" ||
    sport === "HANDBALL"
  );
}

const byId = new Map(LEAGUES.map((league) => [league.id, league]));

let dynamic = [];
let dynamicById = new Map();

export function setScheduleLeagues(leagues) {
  dynamic = leagues.filter((league) => !byId.has(league.id));
  dynamicById = new Map(dynamic.map((league) => [league.id, league]));
}

export function allLeagues() {
  return LEAGUES.concat(dynamic);
}

export function leagueOf(id) {
  return byId.get(id) || dynamicById.get(id) || null;
}

export function sportOf(leagueId) {
  return leagueOf(leagueId)?.sport || "OTHER";
}

// ---- regions ---------------------------------------------------------------

export const REGIONS = [
  ["US", "United States"],
  ["UK", "United Kingdom"],
  ["IE", "Ireland"],
  ["CA", "Canada"],
  ["AU", "Australia & New Zealand"],
  ["OTHER", "Somewhere else"]
];

// The TV's country, as a Sports region (Android reads the locale's country).
export function deviceRegion(language) {
  let tag = language;
  if (tag == null) {
    try {
      tag = (typeof navigator !== "undefined" && navigator.language) || "";
    } catch (_) {
      tag = "";
    }
  }
  const country = String(tag || "")
    .split(/[-_]/)
    .slice(1)
    .find((part) => /^[a-z]{2}$/i.test(part));
  switch (String(country || "").toUpperCase()) {
    case "US":
    case "PR":
      return "US";
    case "GB":
    case "UK":
      return "UK";
    case "IE":
      return "IE";
    case "CA":
      return "CA";
    case "AU":
    case "NZ":
      return "AU";
    default:
      return country ? "OTHER" : "US";
  }
}

export function regionOf(settings = {}) {
  return settings.region || deviceRegion();
}

// In All Events: the region's leagues, with the Leagues choices on top
// ("id" hides one shown in the region, "+id" adds one from elsewhere).
export function isShown(league, settings = {}) {
  const hidden = settings.hiddenLeagues || [];
  const inRegion = league.regions.indexOf(regionOf(settings)) !== -1;
  if (inRegion && hidden.indexOf(league.id) !== -1) return false;
  if (!inRegion && hidden.indexOf(`+${league.id}`) !== -1) return true;
  return inRegion;
}

export function shownLeagues(settings = {}) {
  return allLeagues().filter((league) => isShown(league, settings));
}

// Leagues in the order the region cares about them.
export function orderedLeagues(settings = {}) {
  const region = regionOf(settings);
  let first;
  if (region === "UK" || region === "IE") {
    first = [
      "FOOTBALL",
      "RUGBY",
      "CRICKET",
      "DARTS",
      "SNOOKER",
      "RACING",
      "FIGHTING",
      "WRESTLING",
      "GOLF",
      "TENNIS"
    ];
  } else if (region === "AU") {
    first = ["AUSSIE_RULES", "RUGBY", "CRICKET", "FOOTBALL", "BASKETBALL"];
  } else if (region === "CA") {
    first = ["HOCKEY", "AMERICAN_FOOTBALL", "BASKETBALL", "BASEBALL"];
  } else {
    first = ["AMERICAN_FOOTBALL", "BASKETBALL", "BASEBALL", "HOCKEY", "FOOTBALL"];
  }
  const rank = (league) => {
    const index = first.indexOf(league.sport);
    return index < 0 ? 100 + SPORT_ORDER.indexOf(league.sport) : index;
  };
  const own = new Map((settings.leagueOrder || []).map((id, i) => [id, i]));
  const ownRank = (league) => (own.has(league.id) ? own.get(league.id) : Infinity);
  return allLeagues()
    .map((league, index) => ({ league, index }))
    .sort(
      (a, b) =>
        rank(a.league) - rank(b.league) ||
        ownRank(a.league) - ownRank(b.league) ||
        a.index - b.index
    )
    .map((entry) => entry.league);
}

export function moveLeague(league, by, list, settings) {
  const ids = list.map((l) => l.id);
  const i = ids.indexOf(league.id);
  const to = i + by;
  if (i < 0 || to < 0 || to >= ids.length || !Number.isInteger(to)) return settings;
  ids.splice(to, 0, ids.splice(i, 1)[0]);
  return {
    ...settings,
    leagueOrder: (settings.leagueOrder || []).filter((id) => ids.indexOf(id) === -1).concat(ids)
  };
}

export function sportsOrder(settings = {}) {
  const out = [];
  orderedLeagues(settings).forEach((league) => {
    if (out.indexOf(league.sport) === -1) out.push(league.sport);
  });
  return out;
}

// ---- names, for the guide ---------------------------------------------------

// Small raised letters some guides put in titles ("ᴸᴵⱽᴱ", "ʟɪᴠᴇ"), and the
// ordinary letter each one stands for.
const SMALL = "ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᶦᶫᶰᶸᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ⁰¹²³⁴⁵⁶⁷⁸⁹⁺";
const PLAIN = "abdeghijklmnoprtuvwabcdefghijklmnoprstuvwxyzilnuabcdefghijklmnoprstuvwyz0123456789+";
const SMALL_MARKS = ["live", "new", "hd", "fhd", "uhd", "4k"];

function isSmall(ch) {
  return SMALL.indexOf(ch) !== -1;
}

// Runs of small raised letters, each with the word it spells.
function smallRuns(text) {
  const runs = [];
  let i = 0;
  while (i < text.length) {
    if (!isSmall(text[i])) {
      i += 1;
      continue;
    }
    let end = i;
    let j = i;
    while (j < text.length && (isSmall(text[j]) || text[j] === " ")) {
      if (isSmall(text[j])) end = j + 1;
      j += 1;
    }
    let plain = "";
    for (let k = i; k < end; k += 1) {
      const at = SMALL.indexOf(text[k]);
      plain += at >= 0 ? PLAIN[at] : " ";
    }
    runs.push({ start: i, end, plain });
    i = end;
  }
  return runs;
}

// Small raised letters as ordinary ones ("Collision ᴸᴵⱽᴱ" -> "Collision live").
export function plainSmall(text) {
  const runs = smallRuns(text);
  if (!runs.length) return text;
  let out = "";
  let at = 0;
  runs.forEach((run) => {
    out += `${text.slice(at, run.start)} ${run.plain} `;
    at = run.end;
  });
  return out + text.slice(at);
}

// Without small raised "ᴸᴵⱽᴱ", "ᴺᴱᵂ" and "ᴴᴰ" (marks, not part of the name).
export function withoutSmallMarks(text) {
  const runs = smallRuns(text);
  if (!runs.length) return text;
  let out = "";
  let at = 0;
  runs.forEach((run) => {
    const words = run.plain.split(" ").filter(Boolean);
    const mark = words.length && words.every((word) => SMALL_MARKS.indexOf(word) !== -1);
    out += text.slice(at, run.start) + (mark ? " " : text.slice(run.start, run.end));
    at = run.end;
  });
  return (out + text.slice(at)).replace(/\s+/g, " ").trim();
}

const MARKS = /[\u0300-\u036f]/g;

// Lowercase with accents, punctuation and "&" sorted out, padded with spaces
// so whole words can be looked for with hasWord.
export function norm(text) {
  let s = String(text == null ? "" : text);
  // eslint-disable-next-line no-control-regex
  if (/[^\x00-\x7f]/.test(s)) {
    s = plainSmall(s);
    if (typeof s.normalize === "function") s = s.normalize("NFD").replace(MARKS, "");
  }
  // N.E.C. and A.C. are initials, not separate words. Preserve St. and A. Smith.
  if (s.indexOf(".") !== -1)
    s = s.replace(
      /(^|[^a-z0-9])([a-z](?:\.[a-z])+)\.?(?![a-z0-9])/gi,
      (_, prefix, initials) => prefix + initials.replace(/\./g, "")
    );
  const body = s
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/ +/g, " ");
  return ` ${body} `;
}

// term (normalized, no padding) as whole words in normText (from norm).
export function hasWord(normText, term) {
  if (!term) return false;
  return normText.indexOf(` ${term} `) !== -1;
}

const FIGHT_NOISE = [
  "boxing",
  "fight",
  "fights",
  "night",
  "card",
  "main",
  "event",
  "live",
  "title",
  "world",
  "championship",
  "undercard",
  "prelims",
  "preliminary",
  "presents",
  "from",
  "replay",
  "full",
  "saturday",
  "friday",
  "sunday",
  "season",
  "riyadh",
  "zuffa",
  "showdown",
  "heavyweight",
  "middleweight",
  "welterweight",
  "lightweight",
  "featherweight",
  "bantamweight",
  "flyweight",
  "cruiserweight",
  "rematch",
  "undisputed",
  "unified",
  "bout"
];

// A fight's two sides from "Canelo Álvarez vs Christian Mbilli": each side's
// name words (4 letters or more), or null when it isn't "someone vs someone".
export function fightSides(title) {
  const parts = norm(title)
    .trim()
    .split(/ vs | v | versus /);
  if (parts.length !== 2) return null;
  const words = (part) => {
    const out = [];
    part
      .trim()
      .split(" ")
      .forEach((word) => {
        if (
          word.length >= 4 &&
          /[a-z]/.test(word) &&
          FIGHT_NOISE.indexOf(word) === -1 &&
          out.indexOf(word) === -1
        ) {
          out.push(word);
        }
      });
    return out;
  };
  const a = words(parts[0]);
  const b = words(parts[1]);
  return a.length && b.length ? [a, b] : null;
}

// Words that make a show a replay or a highlights show rather than the game.
export const NOT_LIVE_WORDS = [
  "highlights",
  "replay",
  "classic",
  "classics",
  "rewind",
  "recap",
  "review",
  "reaction",
  "condensed",
  "mini match",
  "extended",
  "best of",
  "in 60",
  "in 90",
  "encore",
  "re air",
  "reair",
  "magazine",
  "preview show",
  "goals",
  "match of the day",
  "motd",
  "uncut",
  "repeat",
  "this week in",
  "bottom line",
  "untold",
  "vault",
  "biography",
  "hlts",
  "highlight",
  "rerun",
  "re run",
  "as live"
];

// Other names guides use for teams.
const ALIASES = {
  "manchester united": ["man utd", "man united", "man u"],
  "manchester city": ["man city"],
  "tottenham hotspur": ["tottenham", "spurs"],
  "wolverhampton wanderers": ["wolves", "wolverhampton"],
  "brighton and hove albion": ["brighton"],
  "west ham united": ["west ham"],
  "newcastle united": ["newcastle"],
  "nottingham forest": ["nottm forest", "nottingham f"],
  "leicester city": ["leicester"],
  "leeds united": ["leeds"],
  "sheffield united": ["sheff utd", "sheffield utd"],
  "sheffield wednesday": ["sheff wed", "sheffield wed"],
  "queens park rangers": ["qpr"],
  "west bromwich albion": ["west brom", "wba"],
  "afc bournemouth": ["bournemouth"],
  "ipswich town": ["ipswich"],
  "luton town": ["luton"],
  "aston villa": ["villa"],
  "crystal palace": ["palace"],
  "paris saint germain": ["psg", "paris sg", "paris st germain"],
  internazionale: ["inter milan", "internazionale milano"],
  "bayern munich": ["bayern", "fc bayern", "bayern munchen"],
  "borussia dortmund": ["dortmund", "bvb"],
  "bayer leverkusen": ["leverkusen"],
  "atletico madrid": ["atletico", "atleti"],
  barcelona: ["barca", "fc barcelona"],
  celtic: ["celtic fc"],
  rangers: ["rangers fc"],
  "inter miami cf": ["inter miami"],
  "la galaxy": ["galaxy"],
  "los angeles fc": ["lafc"],
  "new york red bulls": ["red bulls", "ny red bulls"],
  "new york city fc": ["nycfc", "nyc fc"]
};

// "FC", "AFC" and similar at the start or end of names: guides often leave them off.
const CLUB_BITS = /^(fc|afc|cf|sc|ac|ss|ssc|as|rc|cd|ca|sv|vfb|vfl|tsg|1 fc) | (fc|afc|cf|sc)$/;
const HANDBALL_BITS =
  /^(thw|sg|hsg|tbv|tvb|tsv|mt|sc|hc|hb|hbc|rk|ks|kc|vfl|fc|tus|sv|bsv|gwd|ehv|usam|pauc) |\b(handball club|handball|hbc|hb|hc)\b/g;

function pushUnique(list, value) {
  if (value && list.indexOf(value) === -1) list.push(value);
}

// How a guide might name a team: strong names (enough with the other team) and
// weak ones (a city: Detroit plays four sports). College teams go by school.
export function teamNames(team, league) {
  const strong = [];
  const weak = [];
  const n = (value) => {
    if (value == null) return null;
    const out = norm(value).trim();
    return out.length >= 3 ? out : null;
  };
  const full = n(team.fullName);
  if (full) {
    pushUnique(strong, full);
    pushUnique(strong, full.replace(CLUB_BITS, "").trim());
  }
  const nick = n(team.name);
  const loc = n(team.location);
  if (league.schoolNames) {
    if (loc) pushUnique(strong, loc);
    if (nick && (loc == null || nick !== loc)) pushUnique(weak, nick);
  } else if (league.sport === "FOOTBALL") {
    if (nick) {
      pushUnique(strong, nick);
      pushUnique(strong, nick.replace(CLUB_BITS, "").trim());
    }
    if (loc && loc !== nick) pushUnique(weak, loc);
  } else if (league.sport === "HANDBALL") {
    if (nick) {
      pushUnique(strong, nick);
      const core = nick.replace(HANDBALL_BITS, " ").trim().replace(/ +/g, " ");
      if (core.length >= 4) pushUnique(strong, core);
      core.split(" ").forEach((word) => {
        if (word.length >= 4 && word !== core) pushUnique(weak, word);
      });
    }
    if (loc && loc !== nick) pushUnique(weak, loc);
  } else {
    if (nick && nick !== loc) pushUnique(strong, nick);
    if (loc) pushUnique(weak, loc);
  }
  [full, nick].forEach((key) => {
    if (key && ALIASES[key]) ALIASES[key].forEach((alias) => pushUnique(strong, alias));
  });
  const strongOut = strong.filter((name) => name.length >= 3);
  return [strongOut, weak.filter((name) => strongOut.indexOf(name) === -1)];
}

// The two sides in the order people say them: "Bears at Lions", "Liverpool v Man City".
export function orderedSides(event) {
  const sides = [event.away, event.home].filter(Boolean);
  return homeFirst(sportOf(event.leagueId)) ? sides.reverse() : sides;
}

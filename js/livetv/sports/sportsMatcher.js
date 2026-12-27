// Sports (Nuvio + IPTV): finds which of your channels show each game, ported
// from the Android app (SportsMatcher.kt). Three ways, best first:
//  1. your TV guide: a show around kick-off naming both teams (or the event),
//  2. the channel's own name ("NFL 03: Bears @ Lions", common for event channels),
//  3. the network ESPN lists (FOX, ESPN, TNT…), with a sports show on at the time.
// The scores, words and limits are Android's, so both apps agree. What the
// TV app doesn't have yet: Fix Match picks, saved half-hour results and the
// guide-only sports (darts, snooker…), which need a whole-guide search.

import {
  NOT_LIVE_WORDS,
  fightSides,
  hasWord,
  leagueOf,
  norm,
  regionOf,
  teamNames,
  withoutSmallMarks
} from "./sportsCatalog.js";

const MINUTE = 60000;
const HOUR = 60 * MINUTE;
// How far ahead games are looked for in your channels (most guides cover 2–3 days).
export const AHEAD_MS = 56 * HOUR;
export const NATIONAL_GUIDE_SCORE = 62;
export const REGIONAL_GUIDE_SCORE = 52;
const MAX_MATCHES = 40;
let guideIndexCache = null;

// "x at y", "x vs y", "x v y" in a show title (text already through norm).
const MATCHUP = /\s(?:at|vs|v|versus)\s/;
const UFC_NUMBER = /\bufc\s+(\d{1,4})\b/;
const FIGHT_STUDIO_WORDS = ["weigh in", "weigh ins", "weighin", "countdown", "press conference"];

const GENERIC_TOURNAMENT_WORDS = [
  "atp",
  "wta",
  "tour",
  "tennis",
  "golf",
  "open",
  "cup",
  "championship",
  "championships",
  "masters",
  "classic",
  "international",
  "invitational",
  "presented",
  "the",
  "for",
  "and",
  "ladies",
  "mens",
  "womens",
  "grand",
  "prix",
  "race",
  "series",
  "world",
  "trophy",
  "tournament",
  "challenger",
  "final",
  "finals",
  "round",
  "qualifying",
  "practice",
  "sprint",
  "week",
  "weekend",
  "live",
  "season",
  "formula",
  "edition"
];
const RARE_TOURNAMENT_WORDS = [
  "final",
  "finals",
  "masters",
  "championship",
  "championships",
  "classic",
  "invitational",
  "cup",
  "trophy",
  "challenger",
  "international",
  "open"
];
const GENERIC_EVENT_WORDS = [
  "grand prix",
  "grand",
  "prix",
  "championship",
  "championships",
  "open",
  "classic",
  "tour",
  "the",
  "final",
  "finals",
  "race",
  "series",
  "invitational",
  "masters",
  "trophy",
  "fight night",
  "night",
  "main card",
  "prelims"
];
// Words that make a show on a sports network look like a game (not news or a talk show).
const SPORT_WORDS = [
  "football",
  "basketball",
  "hockey",
  "baseball",
  "soccer",
  "game",
  "live",
  "ncaa",
  "college",
  "sports",
  "nfl",
  "nba",
  "nhl",
  "mlb",
  "mls",
  "playoff",
  "playoffs",
  "bowl",
  "series"
];

// Networks that show the same thing everywhere (no local stations).
const NATIONAL = new Set([
  "espn",
  "espn2",
  "espnu",
  "espnews",
  "espn plus",
  "espn deportes",
  "fs1",
  "fs2",
  "nfl net",
  "nfl network",
  "nfln",
  "nba tv",
  "nhl net",
  "nhl network",
  "mlb net",
  "mlb network",
  "tnt",
  "tbs",
  "trutv",
  "usa net",
  "usa network",
  "cbssn",
  "cbs sports network",
  "btn",
  "big ten network",
  "secn",
  "sec network",
  "accn",
  "acc network",
  "golf",
  "golf channel",
  "tennis channel",
  "fox deportes",
  "tudn",
  "univision",
  "telemundo",
  "universo",
  "peacock",
  "prime video",
  "paramount plus",
  "apple tv",
  "netflix",
  "bein sports",
  "nbcsn",
  "mlb tv",
  "max",
  "truetv",
  "sky sports",
  "sky sports main event",
  "sky sports football",
  "sky sports premier league",
  "sky sports arena",
  "tnt sports",
  "dazn",
  "itv",
  "itv1",
  "itv4",
  "bbc",
  "bbc one",
  "bbc two",
  "bbc iplayer",
  "tsn",
  "sportsnet",
  "sportsnet one",
  "ctv",
  "cbc",
  "fox sports australia",
  "kayo",
  "stan sport",
  "seven",
  "nine",
  "optus sport"
]);

// Words a network's own name is never worth searching on.
const GENERIC_NETWORK_WORDS = [
  "sports",
  "network",
  "tv",
  "channel",
  "the",
  "regional",
  "home",
  "plus"
];

// How each network appears in channel names.
const BROADCAST_BRANDS = ["nbc", "abc", "cbs", "fox", "cw", "pbs"];
const NBC_CA = ["nbc sports ca", "nbc sports california", "nbcs ca", "nbcsca"];
const NBC_BA = ["nbc sports ba", "nbc sports bay area", "nbcs ba", "nbcsba"];
const NETWORKS = {
  "nbc sports ca": NBC_CA,
  "nbc sports california": NBC_CA,
  "nbc sports ba": NBC_BA,
  "nbc sports bay area": NBC_BA,
  fox: ["fox"],
  cbs: ["cbs"],
  nbc: ["nbc"],
  abc: ["abc"],
  espn: ["espn"],
  espn2: ["espn2", "espn 2"],
  espnu: ["espnu", "espn u"],
  espnews: ["espnews", "espn news"],
  "espn plus": ["espn plus"],
  "espn deportes": ["espn deportes"],
  fs1: ["fs1", "fox sports 1"],
  fs2: ["fs2", "fox sports 2"],
  "nfl net": ["nfl network", "nfl net", "nfln"],
  "nfl network": ["nfl network", "nfl net", "nfln"],
  nfln: ["nfl network", "nfl net", "nfln"],
  "nba tv": ["nba tv", "nbatv"],
  "nhl net": ["nhl network", "nhl net"],
  "nhl network": ["nhl network", "nhl net"],
  "mlb net": ["mlb network", "mlb net"],
  "mlb network": ["mlb network", "mlb net"],
  tnt: ["tnt"],
  tbs: ["tbs"],
  trutv: ["trutv", "tru tv"],
  "usa net": ["usa network", "usa net"],
  "usa network": ["usa network", "usa net"],
  cbssn: ["cbs sports network", "cbssn", "cbs sports net"],
  "cbs sports network": ["cbs sports network", "cbssn", "cbs sports net"],
  btn: ["big ten network", "btn", "big ten"],
  "big ten network": ["big ten network", "btn", "big ten"],
  secn: ["sec network", "secn"],
  "sec network": ["sec network", "secn"],
  accn: ["acc network", "accn"],
  "acc network": ["acc network", "accn"],
  golf: ["golf channel", "golf"],
  "golf channel": ["golf channel", "golf"],
  "tennis channel": ["tennis channel"],
  "fox deportes": ["fox deportes"],
  tudn: ["tudn"],
  univision: ["univision"],
  telemundo: ["telemundo"],
  universo: ["universo"],
  peacock: ["peacock"],
  "prime video": ["prime video", "amazon prime"],
  "paramount plus": ["paramount plus", "paramount"],
  "apple tv": ["apple tv", "mls season pass"],
  netflix: ["netflix"],
  "bein sports": ["bein sports", "bein"],
  max: ["max", "hbo max"],
  "sky sports": ["sky sports"],
  "sky sports main event": ["sky sports main event", "sky sports 1"],
  "sky sports football": ["sky sports football"],
  "sky sports premier league": ["sky sports premier league", "sky sports prem"],
  "sky sports arena": ["sky sports arena"],
  "sky sports racing": ["sky sports racing"],
  "sky sports f1": ["sky sports f1", "sky sports formula 1"],
  "sky sports cricket": ["sky sports cricket"],
  "sky sports golf": ["sky sports golf"],
  "sky sports tennis": ["sky sports tennis"],
  "tnt sports": ["tnt sports"],
  "tnt sports 1": ["tnt sports 1"],
  "tnt sports 2": ["tnt sports 2"],
  dazn: ["dazn"],
  itv: ["itv1", "itv"],
  itv4: ["itv4"],
  bbc: ["bbc one", "bbc two", "bbc"],
  "bbc iplayer": ["bbc iplayer", "bbc one", "bbc two"],
  tsn: ["tsn"],
  sportsnet: ["sportsnet"],
  "sportsnet one": ["sportsnet one"],
  ctv: ["ctv"],
  cbc: ["cbc"],
  "fox sports australia": ["fox sports", "foxsports"],
  kayo: ["kayo"],
  "stan sport": ["stan sport"],
  seven: ["channel 7", "seven network", "7mate"],
  nine: ["channel 9", "nine network", "9gem"],
  "optus sport": ["optus sport"],
  "bein sports 1": ["bein sports 1", "bein 1"],
  "bein sports 2": ["bein sports 2", "bein 2"],
  "bein sports 3": ["bein sports 3", "bein 3"]
};

// Channel-name words that rule a channel out for that network (FOX News isn't FOX).
const NETWORK_NOT = {
  fox: [
    "news",
    "business",
    "deportes",
    "sports 1",
    "sports 2",
    "fs1",
    "fs2",
    "soccer",
    "weather",
    "life",
    "kids",
    "movies",
    "classics",
    "comedy",
    "nation",
    "family",
    "crime",
    "reality"
  ],
  cbs: ["news", "sports", "cbssn", "golazo", "reality", "drama", "action"],
  nbc: ["news", "nbcsn", "sports", "universo", "golf"],
  abc: ["news", "family", "kids", "me", "australia"],
  espn: ["2", "u", "news", "deportes", "classic", "plus", "espn2", "espnu", "espnews"],
  tnt: [
    "sports 1",
    "sports 2",
    "sports 3",
    "sports 4",
    "sports 5",
    "drama",
    "series",
    "film",
    "comedy"
  ],
  tbs: ["news"],
  max: ["cinemax", "maximum", "maxx", "movies"],
  golf: ["tv"],
  "paramount plus": ["network", "comedy"],
  itv: ["itv2", "itv3", "itv4", "itvbe"],
  bbc: ["news", "parliament", "alba", "four"],
  seven: ["news", "mate extra"],
  nine: ["news", "gem extra"]
};

// Your own region's words, as channel names and groups use them.
const REGION_WORDS = {
  UK: ["uk", "gb", "united kingdom", "britain", "england", "scotland"],
  IE: ["ie", "ireland", "irish", "irl", "eir"],
  US: ["us", "usa", "united states"],
  CA: ["ca", "canada", "can"],
  AU: ["au", "aus", "australia", "nz", "new zealand"]
};

// Words that mark a channel's language, at the start of its name or in its group.
const LANGUAGE_WORDS = {
  es: [
    "es",
    "esp",
    "spain",
    "spanish",
    "espanol",
    "latino",
    "latin",
    "latam",
    "mx",
    "mexico",
    "argentina",
    "deportes"
  ],
  fr: ["fr", "fra", "france", "french", "francais"],
  de: ["de", "ger", "germany", "german", "deutsch", "deutschland"],
  it: ["it", "ita", "italy", "italia", "italian", "italiano"],
  pt: ["pt", "por", "portugal", "portuguese", "br", "brasil", "brazil"],
  nl: ["nl", "netherlands", "dutch", "nederland"],
  pl: ["pl", "poland", "polish", "polska"],
  tr: ["tr", "turkey", "turkish", "turkiye"],
  ar: ["arabic", "arab", "mena"],
  ru: ["ru", "russia", "russian"]
};
const LANGUAGE_TAG = /[[(]([A-Za-z]{2,3})[\])]/g;

const BANNER_RUN = /([#=*~_▬━─•■◆★|-])\1{2,}/;

// A separator in the channel list ("##### USA SPORTS #####"), not a channel.
export function isBanner(name) {
  const text = String(name || "");
  if (BANNER_RUN.test(text)) return true;
  let letters = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    // Letters and digits in any script; box drawing, stars and the like aren't.
    if (/[a-z0-9]/i.test(ch) || ch.charCodeAt(0) > 0x2fff || ch.toLowerCase() !== ch.toUpperCase())
      letters += 1;
  }
  return text.length >= 6 && letters * 10 < text.length * 4;
}

const LIVE_PREFIX = /^\s*(?:live\s*[:\-–|]?\s*)/i;
const NEW_PREFIX = /^\s*\(?new\)?\s*[:\-–|]\s*/i;
const NEW_SUFFIX = /\s*(?:\(new\)|\[new]|[-–|]\s*new)\s*$/i;

export function cleanTitle(title) {
  let s = withoutSmallMarks(String(title || ""));
  for (let i = 0; i < 2; i += 1) {
    s = s.replace(LIVE_PREFIX, "").replace(NEW_PREFIX, "").replace(NEW_SUFFIX, "").trim();
  }
  return s || String(title || "");
}

// A network as it is keyed ("ESPN+" -> "espn plus").
export function networkKey(name) {
  return norm(String(name || "").replace(/\+/g, " plus ")).trim();
}

// ---- picture quality, from the channel's name -------------------------------

const HEIGHT_TAG =
  /(?:^|[^a-z0-9])(?:\d{3,4}[x×])?(4320|2160|1440|1080|720|576|575|540|480|360|240)([pi])?(?:\s*([1-9]\d{0,2}(?:\.\d{1,3})?)(\s*fps)?)?(?![a-z0-9])/i;
const RATE_TAG = /(?:^|[^a-z0-9])([1-9]\d{0,2}(?:\.\d{1,3})?)\s*fps(?![a-z0-9])/i;
const CLASS_TAG = /(?:^|[^a-z0-9])(8k|4k|uhd|ultra\s+hd|qhd|fhd|full\s+hd|hd|sd)(?![a-z0-9])/gi;

function broadQuality(token) {
  switch (token.split(/\s/)[0].toLowerCase()) {
    case "8k":
      return { height: 4320, frameRate: 0, label: "8K" };
    case "4k":
    case "uhd":
    case "ultra":
      return { height: 2160, frameRate: 0, label: "4K" };
    case "qhd":
      return { height: 1440, frameRate: 0, label: "QHD" };
    case "fhd":
    case "full":
      return { height: 1080, frameRate: 0, label: "FHD" };
    case "hd":
      return { height: 720, frameRate: 0, label: "HD" };
    default:
      return { height: 480, frameRate: 0, label: "SD" };
  }
}

const NO_QUALITY = { height: 0, frameRate: 0, label: "" };

// The picture quality a channel's name advertises ("ESPN FHD", "TSN 1080p60").
export function channelQuality(name) {
  const text = String(name || "");
  const resolution = HEIGHT_TAG.exec(text);
  if (resolution) {
    const height = Number(resolution[1]);
    const scan = String(resolution[2] || "").toLowerCase();
    const attached = Number(resolution[3]) || 0;
    const rateMatch = RATE_TAG.exec(text);
    const rate = attached > 0 && attached <= 240 ? attached : rateMatch ? Number(rateMatch[1]) : 0;
    const fieldRate = scan === "i" && attached > 0 && !resolution[4];
    let label = `${height}${scan}`;
    if (rate > 0)
      label =
        !scan || (scan === "i" && !fieldRate)
          ? `${height}${scan} ${rate}fps`
          : `${height}${scan}${rate}`;
    return { height, frameRate: fieldRate ? rate / 2 : rate, label };
  }
  let best = null;
  CLASS_TAG.lastIndex = 0;
  let m = CLASS_TAG.exec(text);
  while (m) {
    const q = broadQuality(m[1]);
    if (!best || q.height > best.height) best = q;
    m = CLASS_TAG.exec(text);
  }
  if (!best) return null;
  const rateMatch = RATE_TAG.exec(text);
  const rate = rateMatch ? Number(rateMatch[1]) : 0;
  return rate > 0 ? { ...best, frameRate: rate, label: `${best.label} ${rate}fps` } : best;
}

// ---- channel preference -----------------------------------------------------

function prefixOf(name) {
  const text = String(name || "");
  if (text.indexOf(":") === -1 && text.indexOf("|") === -1) return " ";
  return norm(text.split(":")[0].split("|")[0].slice(0, 16));
}

function tagsOf(name) {
  const tags = [];
  const text = String(name || "");
  LANGUAGE_TAG.lastIndex = 0;
  let m = LANGUAGE_TAG.exec(text);
  while (m) {
    tags.push(m[1]);
    m = LANGUAGE_TAG.exec(text);
  }
  return norm(tags.join(" "));
}

// The language a channel's name or group says it's in, if any.
function channelLanguage(channel) {
  const prefix = prefixOf(channel.name);
  const tags = tagsOf(channel.name);
  const group = norm(
    String(channel.group || "")
      .split("|")[0]
      .split(":")[0]
  );
  const keys = Object.keys(LANGUAGE_WORDS);
  for (const key of keys) {
    if (
      LANGUAGE_WORDS[key].some(
        (w) => hasWord(prefix, w) || hasWord(tags, w) || (w.length > 3 && hasWord(group, w))
      )
    ) {
      return key;
    }
  }
  return null;
}

// What a channel is ordered by in the playlist / add-on order: the playlist's
// id, or "addon|Name" (Android BackupOrder.sourceKey).
export const SPORTS_ADDON_SOURCE = "addon:sports";

export function addonKey(name) {
  return `addon|${name}`;
}

export function sourceKey(channel) {
  return channel?.sourceId === SPORTS_ADDON_SOURCE
    ? addonKey(channel.sourceName || channel.group || "")
    : String(channel?.sourceId || "");
}

// The playlists and add-ons you've put in order, first = most wanted.
export function savedSourceOrder(settings = {}) {
  return String(settings.backupSourceOrder || "")
    .split("\n")
    .filter((k, i, all) => k.trim() && all.indexOf(k) === i);
}

// How much a channel is preferred for any game: 2 in a group you chose, 1 from
// your own region, -1 in another language than the TV's, else 0. Once you've
// put playlists in order, a higher one beats all of that, so a game with too
// many channels keeps the ones from the playlist you prefer.
export function preferenceRank(settings = {}, language) {
  const groups = new Set(
    (settings.preferredGroups || []).map((g) => String(g).toLowerCase().trim())
  );
  const words = REGION_WORDS[regionOf(settings)] || [];
  let myLanguage = language;
  if (myLanguage == null) {
    try {
      myLanguage = (typeof navigator !== "undefined" && navigator.language) || "en";
    } catch (_) {
      myLanguage = "en";
    }
  }
  myLanguage = String(myLanguage).split(/[-_]/)[0].toLowerCase();
  const cache = new Map();
  const sources = savedSourceOrder(settings);
  return (channel) => {
    if (cache.has(channel.id)) return cache.get(channel.id);
    const place = sources.length ? sources.indexOf(sourceKey(channel)) : -1;
    const sourceRank = place === -1 ? 0 : (sources.length - place) * 10;
    let rank = 0;
    const lang = channelLanguage(channel);
    if (
      groups.size &&
      groups.has(
        String(channel.group || "")
          .toLowerCase()
          .trim()
      )
    )
      rank = 2;
    else if (lang && lang !== myLanguage) rank = -1;
    else if (words.length) {
      const group = norm(channel.group || "");
      const prefix = prefixOf(channel.name);
      if (words.some((w) => hasWord(group, w)) || words.some((w) => hasWord(prefix, w))) rank = 1;
    }
    rank += sourceRank;
    cache.set(channel.id, rank);
    return rank;
  };
}

function band(score) {
  if (score >= 150) return 3;
  if (score >= 80) return 2;
  if (score >= 55) return 1;
  return 0;
}

// Your own picks first; then your groups and region; then how sure and how good.
export function orderMatches(list, rank, bestFirst = true) {
  return list.slice().sort((a, b) => {
    const pick = (band(b.score) === 3 ? 1 : 0) - (band(a.score) === 3 ? 1 : 0);
    if (pick) return pick;
    const r = rank(b.channel) - rank(a.channel);
    if (r) return r;
    if (!bestFirst) {
      return b.score - a.score || Number(a.channel.number || 0) - Number(b.channel.number || 0);
    }
    return (
      band(b.score) - band(a.score) ||
      (b.quality?.height || 0) - (a.quality?.height || 0) ||
      (b.quality?.frameRate || 0) - (a.quality?.frameRate || 0) ||
      b.score - a.score ||
      String(a.channel.name).length - String(b.channel.name).length
    );
  });
}

// The same channel's copies (ESPN FHD, ESPN HD, ESPN SD) share this key.
export function copyKey(channel) {
  const text = String(channel?.name || "")
    .replace(
      /(?:^|[^a-z0-9])(?:\d{3,4}[x×])?(?:4320|2160|1440|1080|720|576|575|540|480|360|240)[pi]?(?:\s*\d+(?:\.\d+)?(?:\s*fps)?)?(?![a-z0-9])/gi,
      " "
    )
    .replace(/(?:^|[^a-z0-9])\d+(?:\.\d+)?\s*fps(?![a-z0-9])/gi, " ")
    .replace(/(?:^|[^a-z0-9])(?:8k|4k|uhd|ultra\s+hd|qhd|fhd|full\s+hd|hd|sd)(?![a-z0-9])/gi, " ")
    .replace(/\+/g, " plus ");
  return norm(text)
    .split(" ")
    .filter((w) => w && ["hevc", "h265", "h264", "fps", "backup", "alt"].indexOf(w) === -1)
    .join(" ");
}

// One entry per channel, its copies folded under the first one.
export function groupCopies(list) {
  const groups = new Map();
  list.forEach((m) => {
    const key = copyKey(m.channel) || m.channel.id;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(m);
  });
  return Array.from(groups.values());
}

// ---- how a game is named -------------------------------------------------------

function anyWord(text, list) {
  for (let i = 0; i < list.length; i += 1) if (hasWord(text, list[i])) return true;
  return false;
}

export class Terms {
  constructor({
    a = [],
    aWeak = [],
    b = [],
    bWeak = [],
    abbrA = null,
    abbrB = null,
    leagueWords = [],
    eventWords = [],
    fightA = [],
    fightB = []
  }) {
    this.a = a;
    this.aWeak = aWeak;
    this.b = b;
    this.bWeak = bWeak;
    this.abbrA = abbrA;
    this.abbrB = abbrB;
    this.leagueWords = leagueWords;
    this.eventWords = eventWords;
    this.fightA = fightA;
    this.fightB = fightB;
  }

  scoreText(nt, nd) {
    const base = this.baseScore(nt, nd);
    if (!this.fightA.length || !this.fightB.length) return base;
    const aT = anyWord(nt, this.fightA);
    const bT = anyWord(nt, this.fightB);
    let fight = 0;
    if (aT && bT) fight = 100;
    else if ((aT || anyWord(nd, this.fightA)) && (bT || anyWord(nd, this.fightB))) fight = 85;
    return Math.max(base, fight);
  }

  baseScore(nt, nd) {
    if (this.a.length && this.b.length) {
      const aT = anyWord(nt, this.a);
      const bT = anyWord(nt, this.b);
      const aW = anyWord(nt, this.aWeak);
      const bW = anyWord(nt, this.bWeak);
      const aD = anyWord(nd, this.a);
      const bD = anyWord(nd, this.b);
      if (aT && bT) return 100;
      if ((aT && bW) || (bT && aW)) return 90;
      if ((aT || aD) && (bT || bD)) return 82;
      if ((aT || bT) && anyWord(nt, this.leagueWords)) return 58;
      return 0;
    }
    const ew = this.eventWords.filter((w) => hasWord(nt, w) || hasWord(nd, w)).length;
    const lw = anyWord(nt, this.leagueWords);
    if (lw && ew > 0) return 92;
    if (ew >= 2) return 75;
    if (ew > 0 && anyWord(nd, this.leagueWords)) return 70;
    return 0;
  }

  // The show names a game that isn't this one ("Bills at Raiders").
  otherGame(text) {
    if (!this.a.length || !this.b.length) return false;
    const us =
      anyWord(text, this.a) ||
      anyWord(text, this.aWeak) ||
      anyWord(text, this.b) ||
      anyWord(text, this.bWeak) ||
      [this.abbrA, this.abbrB].some((x) => x && x.length >= 2 && hasWord(text, x));
    return us ? false : MATCHUP.test(text);
  }

  namesLeague(nt, nd) {
    return this.leagueWords.some((w) => hasWord(nt, w) || hasWord(nd, w));
  }

  // The first word of every name looked for (to find candidate channels quickly).
  anchorTokens() {
    const out = new Set();
    [this.a, this.b, this.leagueWords, this.eventWords].forEach((list) =>
      list.forEach((term) => {
        const first = term.trim().split(" ")[0];
        if (first) out.add(first);
      })
    );
    if (this.abbrA) out.add(this.abbrA);
    if (this.abbrB) out.add(this.abbrB);
    this.fightA.forEach((w) => out.add(w));
    this.fightB.forEach((w) => out.add(w));
    return out;
  }

  leagueInName(nn) {
    return this.leagueWords.some((w) => w.length >= 2 && w !== "grand prix" && hasWord(nn, w));
  }

  inName(nn) {
    if (
      this.fightA.length &&
      this.fightB.length &&
      anyWord(nn, this.fightA) &&
      anyWord(nn, this.fightB)
    )
      return true;
    if (this.a.length && this.b.length) {
      if (anyWord(nn, this.a) && anyWord(nn, this.b)) return true;
      const x = this.abbrA;
      const y = this.abbrB;
      if (!x || !y) return false;
      return [
        `${x} ${y}`,
        `${x} at ${y}`,
        `${x} vs ${y}`,
        `${x} v ${y}`,
        `${y} ${x}`,
        `${y} vs ${x}`,
        `${y} v ${x}`,
        `${y} at ${x}`
      ].some((pair) => hasWord(nn, pair));
    }
    return (
      Boolean(this.eventWords.length) &&
      anyWord(nn, this.leagueWords) &&
      this.eventWords.some((w) => hasWord(nn, w))
    );
  }
}

export function termsFor(event) {
  const league = leagueOf(event.leagueId);
  const leagueWords = (league?.guideWords || [])
    .map((w) => norm(w).trim())
    .filter((w) => w.length >= 2);
  if (league && event.away && event.home) {
    const [a, aWeak] = teamNames(event.away.team, league);
    const [b, bWeak] = teamNames(event.home.team, league);
    const abbr = (team) => {
      const x = norm(team.abbr || "").trim();
      return x.length >= 2 && x.length <= 4 ? x : null;
    };
    return new Terms({
      a,
      aWeak,
      b,
      bWeak,
      abbrA: abbr(event.away.team),
      abbrB: abbr(event.home.team),
      leagueWords
    });
  }
  // One event (a race, a fight card, a tournament): its own words.
  const core = [];
  norm(event.title)
    .trim()
    .split(/ vs | v | at /)
    .forEach((part) => {
      const p = part.trim();
      [p].concat(p.split(" ").filter((w) => w.length >= 5)).forEach((w) => {
        const word = w.trim();
        if (
          word.length >= 4 &&
          GENERIC_EVENT_WORDS.indexOf(word) === -1 &&
          leagueWords.indexOf(word) === -1 &&
          core.indexOf(word) === -1
        ) {
          core.push(word);
        }
      });
    });
  const fight = league?.sport === "FIGHTING" ? fightSides(event.title) : null;
  return new Terms({
    leagueWords,
    eventWords: core.slice(0, 8),
    fightA: fight ? fight[0] : [],
    fightB: fight ? fight[1] : []
  });
}

// ---- the search -----------------------------------------------------------------

// Date-only tournaments run through their end date; while underway, they start now.
export function matchStart(event, now) {
  if (event.hasTime) return event.startMs;
  if (event.endMs == null || event.endMs + 24 * HOUR < now) return null;
  return Math.max(event.startMs, now);
}

export function inMatchWindow(event, now) {
  const start = matchStart(event, now);
  return (
    start != null && event.state !== "OFF" && start >= now - 8 * HOUR && start <= now + AHEAD_MS
  );
}

function is247(channel) {
  return /24\s*\/\s*7/.test(String(channel?.name || ""));
}

const NAME_PREFIX = /^\s*[A-Za-z]{2,3}\s*[:|-]\s*/;
const NAME_NOISE = / (fhd|uhd|hd|sd|4k|hevc|raw|backup|vip) /g;

function nameNorm(name) {
  return norm(String(name || "").replace(NAME_PREFIX, ""))
    .replace(NAME_NOISE, " ")
    .replace(/ +/g, " ");
}

// Not a real broadcast: a 24/7 channel, a block of 6 hours or more, or a
// listing that's just the channel's own name.
export function isSportsPlaceholder(title) {
  return /^(?:(?:live )?(?:event|game)(?: \d+)? (?:unscheduled|not scheduled|coming soon|tba|tbd)|programming|program|programme|no information|no info|no program information|no programme information|to be announced|tba|tbd|n\/?a|off air|no data|no epg|not available|information not available|regular programming|scheduled programming|paid programming|coming soon|no program guide available)\.?$/i.test(
    String(title || "").trim()
  );
}

export function fillerOrLoop(channel, programme) {
  if (isSportsPlaceholder(programme.title)) return true;
  if (is247(channel)) return true;
  if (programme.end - programme.start >= 6 * HOUR) return true;
  const t = nameNorm(cleanTitle(programme.title)).trim();
  const c = nameNorm(channel.name).trim();
  if (!t || !c) return !t;
  if (t === c) return true;
  if (MATCHUP.test(` ${norm(String(programme.title || "").replace(/@/g, " at ")).trim()} `))
    return false;
  return c.indexOf(" ") !== -1 && c.length >= 8 && ` ${t} `.indexOf(` ${c} `) !== -1;
}

// A show's cleaned-up text (null: studio shows and replays, which never count).
function showText(programme) {
  const category = norm(programme.category || "");
  if (hasWord(category, "sports non event") || hasWord(category, "classic sport event"))
    return null;
  const desc = String(programme.description || "");
  // Many guides put the match-up in the episode title or first line.
  const firstLine = desc.indexOf("\n") !== -1 ? desc.split("\n")[0] : "";
  const sub = programme.subtitle || (firstLine.length <= 90 ? firstLine : "");
  const nt = norm(`${programme.title}${sub ? ` ${sub}` : ""}`);
  if (NOT_LIVE_WORDS.some((w) => hasWord(nt, w))) return null;
  const nd = norm(desc);
  return { nt, nd, disc: hasWord(nt, "disc golf") || hasWord(nd, "disc golf") };
}

const nameCache = { channels: null, names: null, index: null };

// Channel names worked out once per channel list, with an index by word.
function* buildChannelNames(channels) {
  if (nameCache.channels === channels) return nameCache;
  const names = [];
  const index = new Map();
  for (let i = 0; i < channels.length; i += 1) {
    if (i % 16 === 0) yield;
    const channel = channels[i];
    if (isBanner(channel.name)) continue;
    const nn = norm(
      String(channel.name || "")
        .replace(/\+/g, " plus ")
        .replace(/@/g, " at ")
    );
    const at = names.length;
    names.push({ channel, nn });
    const seen = new Set();
    nn.split(" ").forEach((tok) => {
      if (!tok || seen.has(tok)) return;
      seen.add(tok);
      if (!index.has(tok)) index.set(tok, []);
      index.get(tok).push(at);
    });
  }
  nameCache.channels = channels;
  nameCache.names = names;
  nameCache.index = index;
  return nameCache;
}

function finish(work) {
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

// Merge ordered token postings; an all-stations token stays cooperative too.
function* namedMatches(cache, tokens) {
  const hits = new Set();
  let visited = 0;
  for (const token of tokens) {
    for (const i of cache.index.get(token) || []) {
      if (++visited % 16 === 0) yield null;
      hits.add(i);
    }
  }
  for (const i of Array.from(hits).sort((a, b) => a - b)) yield cache.names[i];
}

// The channels named like a network ESPN lists. A network not on the list is
// usually a regional sports network ("FanDuel Sports Network Detroit"): every
// distinctive word of its name has to be in the channel's.
function* networkChannels(n, names) {
  const mapped = NETWORKS[n];
  const words = mapped
    ? []
    : n.split(" ").filter((w) => w.length >= 3 && GENERIC_NETWORK_WORDS.indexOf(w) === -1);
  const brandOnly = words.length && words.every((w) => BROADCAST_BRANDS.indexOf(w) !== -1);
  const pats =
    mapped ||
    (words.length && !(brandOnly && hasWord(` ${n} `, "sports"))
      ? words
      : [n].filter((w) => w.length >= 3));
  if (!pats.length) return [];
  const not = NETWORK_NOT[n] || [];
  const anchors = new Set(pats.map((p) => p.trim().split(" ")[0]).filter(Boolean));
  const list = [];
  let checked = 0;
  for (const entry of namedMatches(names, anchors)) {
    if (!entry || ++checked % 16 === 0) yield;
    if (!entry) continue;
    const { channel, nn } = entry;
    const isMatch = mapped ? pats.some((p) => hasWord(nn, p)) : pats.every((p) => hasWord(nn, p));
    if (isMatch && !not.some((w) => hasWord(nn, w))) list.push(channel);
  }
  return list;
}

// Channels that might show a game: named for it, or for one of its networks.
// (Their guide is what tells; Xtream guides are fetched a channel at a time.)
export function candidateChannels(event, channels) {
  return finish(candidateWork(event, channels));
}

export function candidateChannelsSliced(event, channels, options) {
  return runSportsSlices(candidateWork(event, channels), options);
}

function* candidateWork(event, channels) {
  if (!event || !Array.isArray(channels) || !channels.length) return [];
  const names = yield* buildChannelNames(channels);
  const t = termsFor(event);
  const out = [];
  const seen = new Set();
  const push = (channel) => {
    if (!seen.has(channel.id)) {
      seen.add(channel.id);
      out.push(channel);
    }
  };
  let checked = 0;
  for (const entry of namedMatches(names, t.anchorTokens())) {
    if (!entry || ++checked % 16 === 0) yield;
    if (entry && t.inName(entry.nn)) push(entry.channel);
  }
  const rank = preferenceRank({});
  for (const b of event.broadcasts || []) {
    (yield* networkChannels(networkKey(b), names))
      .slice()
      .sort((x, y) => rank(y) - rank(x))
      .slice(0, 6)
      .forEach(push);
  }
  return out;
}

function programmeAt(list, at) {
  if (!Array.isArray(list)) return null;
  for (let i = 0; i < list.length; i += 1) {
    if (list[i].start <= at && list[i].end > at) return list[i];
  }
  return null;
}

/**
 * Finds the channels for each game.
 *  events:        games and events (from the feeds).
 *  channels:      the playlist's channels.
 *  programmesFor: (channel) => its guide listings, or null when there are none yet.
 *  settings:      Sports settings (region, preferred groups, blocked channels).
 * Returns a Map of event id -> matches, best first ({ channel, score, how, program, quality }).
 */
export function matchChannels(input) {
  return finish(matchWork(input));
}

export function matchChannelsSliced(input, options) {
  return runSportsSlices(matchWork(input), options);
}

// Yield to the remote and renderer between small batches, not between microtasks.
export async function runSportsSlices(
  work,
  {
    isCurrent = () => true,
    budgetMs = 0.18,
    clock = () => (typeof performance === "undefined" ? Date.now() : performance.now()),
    yieldTask = defaultSportsYield
  } = {}
) {
  // A timer has a 4 ms nesting clamp. Message tasks yield to input/paint
  // without adding that delay to every sub-millisecond scan slice.
  let nextTask = yieldTask;
  let port = null;
  if (
    yieldTask === defaultSportsYield &&
    typeof MessageChannel !== "undefined" &&
    typeof window !== "undefined"
  ) {
    port = new MessageChannel();
    nextTask = () =>
      new Promise((resolve) => {
        port.port1.onmessage = resolve;
        port.port2.postMessage(0);
      });
  }
  try {
    let start = clock();
    while (isCurrent()) {
      const step = work.next();
      if (step.done) return step.value;
      if (clock() - start >= budgetMs) {
        await nextTask();
        start = clock();
      }
    }
    return null;
  } finally {
    if (port) {
      port.port1.close();
      port.port2.close();
    }
  }
}

function defaultSportsYield() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function* matchWork({
  events,
  channels,
  programmesFor = () => null,
  isGuideTitleExcluded = () => false,
  guideRevision,
  settings = {},
  now = Date.now(),
  language
} = {}) {
  const out = new Map();
  if (!Array.isArray(events) || !Array.isArray(channels) || !channels.length) return out;
  const rank = preferenceRank(settings, language);
  const byId = new Map();
  for (let i = 0; i < channels.length; i += 1) {
    if (i % 32 === 0) yield;
    byId.set(channels[i].id, channels[i]);
  }
  const blocked = new Set(settings.blocked || []);
  const found = new Map();
  const add = (eventId, channel, score, how, program) => {
    if (!channel || score <= 0) return;
    let m = found.get(eventId);
    if (!m) {
      m = new Map();
      found.set(eventId, m);
    }
    const cur = m.get(channel.id);
    if (!cur || score > cur.score)
      m.set(channel.id, { channel, score, how, program: program || cur?.program || null });
    else if (!cur.program && program) cur.program = program;
  };

  const raceWeekend = (ev) =>
    leagueOf(ev.leagueId)?.kind === "EVENT" && leagueOf(ev.leagueId)?.sport === "RACING";
  const noStart = new Set();
  const wanted = [];
  events.forEach((ev) => {
    if (!inMatchWindow(ev, now)) return;
    const start = matchStart(ev, now);
    const e = start === ev.startMs ? ev : { ...ev, startMs: start };
    if (!ev.hasTime || raceWeekend(ev)) noStart.add(ev.id);
    wanted.push(e);
  });
  if (!wanted.length) return out;
  wanted.forEach((ev) =>
    (ev.guideHits || []).forEach(({ channelId, programme }) => {
      if (!blocked.has(channelId) && !isGuideTitleExcluded(programme.title))
        add(ev.id, byId.get(channelId), 110, `Guide: ${programme.title}`, programme);
    })
  );
  const terms = new Map(wanted.map((ev) => [ev.id, termsFor(ev)]));
  const multi = wanted.filter((ev) => noStart.has(ev.id));

  // Tournaments running at the same time: each one's own words pick it out;
  // the competition's words only count when no other event running uses them.
  const specific = new Map();
  const leagueWordUse = new Map();
  const titleWordUse = new Map();
  multi.forEach((ev) => {
    const leagueTokens = new Set();
    terms.get(ev.id).leagueWords.forEach((w) => w.split(" ").forEach((x) => leagueTokens.add(x)));
    specific.set(
      ev.id,
      new Set(
        norm(ev.title)
          .trim()
          .split(" ")
          .filter(
            (w) =>
              w.length >= 4 &&
              /[a-z]/.test(w) &&
              GENERIC_TOURNAMENT_WORDS.indexOf(w) === -1 &&
              !leagueTokens.has(w)
          )
      )
    );
    new Set(terms.get(ev.id).leagueWords).forEach((w) =>
      leagueWordUse.set(w, (leagueWordUse.get(w) || 0) + 1)
    );
    new Set(norm(ev.title).trim().split(" ")).forEach((w) =>
      titleWordUse.set(w, (titleWordUse.get(w) || 0) + 1)
    );
  });
  const specificHits = (id, text) => {
    let n = 0;
    (specific.get(id) || new Set()).forEach((w) => {
      if (hasWord(text, w)) n += 1;
    });
    return n;
  };
  const ownLeague = new Map(
    multi.map((ev) => [
      ev.id,
      terms
        .get(ev.id)
        .leagueWords.filter(
          (w) =>
            !multi.some(
              (o) => o.leagueId !== ev.leagueId && terms.get(o.id).leagueWords.indexOf(w) !== -1
            )
        )
    ])
  );
  const rare = new Map(
    multi.map((ev) => [
      ev.id,
      norm(ev.title)
        .trim()
        .split(" ")
        .filter((w) => RARE_TOURNAMENT_WORDS.indexOf(w) !== -1 && titleWordUse.get(w) === 1)
    ])
  );
  const rareHit = (id, text) =>
    (rare.get(id) || []).some((w) => hasWord(text, w)) &&
    (ownLeague.get(id) || []).some((w) => hasWord(text, w));
  const distinctLeague = (id, text) =>
    terms
      .get(id)
      .leagueWords.some(
        (w) => w !== "grand prix" && (leagueWordUse.get(w) || 0) <= 1 && hasWord(text, w)
      );
  const namesOther = (id, text) => {
    const mine = new Set(terms.get(id).leagueWords);
    return multi.some(
      (o) =>
        o.id !== id &&
        terms.get(o.id).leagueWords.some((w) => mine.has(w)) &&
        specificHits(o.id, text) > 0
    );
  };

  // ---- 1. The guide: shows around each game's start that name it.
  const fromMs = Math.min(...wanted.map((ev) => ev.startMs)) - 100 * MINUTE;
  const toMs = Math.max(...wanted.map((ev) => ev.startMs)) + 70 * MINUTE;
  const reusableGuide =
    guideRevision != null &&
    guideIndexCache?.channels === channels &&
    guideIndexCache.revision === guideRevision &&
    guideIndexCache.fromMs <= fromMs &&
    guideIndexCache.toMs >= toMs;
  let shows, showIndex;
  if (reusableGuide) {
    ({ shows, showIndex } = guideIndexCache);
  } else {
    if (guideRevision != null) guideIndexCache = null;
    shows = [];
    // Providers repeat identical listings across copies and regions. Reuse their
    // normalized text, but bound the cache so huge guides don't hold extra strings.
    const showTexts = new Map();
    showIndex = new Map();
    let scanned = 0;
    for (let i = 0; i < channels.length; i += 1) {
      if (i % 16 === 0) yield;
      const channel = channels[i];
      const list = programmesFor(channel);
      if (!Array.isArray(list) || !list.length || isBanner(channel.name)) continue;
      for (let j = 0; j < list.length; j += 1) {
        if (++scanned % 16 === 0) yield;
        const p = list[j];
        if (!p || p.end <= fromMs || p.start >= toMs) continue;
        if (fillerOrLoop(channel, p) || isGuideTitleExcluded(p.title)) continue;
        const textKey = [p.title, p.subtitle, p.description, p.category].join("\u0000");
        const text = showTexts.has(textKey) ? showTexts.get(textKey) : showText(p);
        if (showTexts.size < 4096 && textKey.length < 1024) showTexts.set(textKey, text);
        if (!text) continue;
        const at = shows.length;
        shows.push({ channel, p, text });
        const seen = new Set();
        `${text.nt}${text.nd}`.split(" ").forEach((tok) => {
          if (!tok || seen.has(tok)) return;
          seen.add(tok);
          if (!showIndex.has(tok)) showIndex.set(tok, []);
          showIndex.get(tok).push(at);
        });
      }
    }
    if (guideRevision != null && shows.length <= 40000)
      guideIndexCache = { channels, revision: guideRevision, fromMs, toMs, shows, showIndex };
  }
  if (shows.length) {
    for (const ev of wanted) {
      yield;
      if (ev.state === "OFF") continue;
      const t = terms.get(ev.id);
      const candidates = new Set();
      let visited = 0;
      for (const tok of t.anchorTokens()) {
        for (const i of showIndex.get(tok) || []) {
          if (++visited % 16 === 0) yield;
          candidates.add(i);
        }
      }
      const usualFrom = ev.startMs - 100 * MINUTE;
      let checked = 0;
      for (const i of candidates) {
        if (++checked % 16 === 0) yield;
        const { channel, p, text } = shows[i];
        if (text.disc) continue;
        const usualTime =
          p.start >= usualFrom &&
          p.start <= ev.startMs + 60 * MINUTE &&
          p.end >= ev.startMs + 15 * MINUTE;
        if (!usualTime) continue;
        let score = t.scoreText(text.nt, text.nd);
        if (noStart.has(ev.id)) {
          const hits = specificHits(ev.id, text.nt) + specificHits(ev.id, text.nd);
          if (!t.namesLeague(text.nt, text.nd) && hits < 2) continue;
          if (score <= 0) {
            if (hits >= 1) score = 88;
            else if (namesOther(ev.id, text.nt) || namesOther(ev.id, text.nd)) continue;
            else if (rareHit(ev.id, text.nt)) score = 75;
            else if (distinctLeague(ev.id, text.nt) || distinctLeague(ev.id, text.nd)) score = 70;
            else continue;
          }
        }
        if (score <= 0) continue;
        // Pre-game shows often start an hour early on the same channel.
        if (p.start < ev.startMs - 80 * MINUTE || p.start > ev.startMs + 25 * MINUTE) score -= 10;
        add(ev.id, channel, score, `Guide: ${p.title}`, p);
      }
    }
  }

  // ---- 2. The channel's own name.
  const names = yield* buildChannelNames(channels);
  for (const ev of wanted) {
    yield;
    if (ev.state === "OFF") continue;
    if (ev.state === "POST" && ev.startMs < now - 5 * HOUR) continue;
    const t = terms.get(ev.id);
    const fightCard = leagueOf(ev.leagueId)?.sport === "FIGHTING";
    let checked = 0;
    for (const entry of namedMatches(names, t.anchorTokens())) {
      if (!entry || ++checked % 16 === 0) yield;
      if (!entry) continue;
      const { channel, nn } = entry;
      if (hasWord(nn, "disc golf")) continue;
      if (
        fightCard &&
        (FIGHT_STUDIO_WORDS.some((w) => hasWord(nn, w)) ||
          NOT_LIVE_WORDS.some((w) => hasWord(nn, w)))
      )
        continue;
      const card = fightCard ? UFC_NUMBER.exec(norm(ev.title)) : null;
      const named = card ? UFC_NUMBER.exec(nn) : null;
      if (card && named && card[1] !== named[1]) continue;
      if ((card && named) || t.inName(nn)) {
        add(ev.id, channel, 95, "Channel name", null);
      } else if (noStart.has(ev.id)) {
        const hits = specificHits(ev.id, nn);
        if ((hits >= 1 && t.leagueInName(nn)) || hits >= 2)
          add(ev.id, channel, 90, "Channel name", null);
        else if (!namesOther(ev.id, nn) && rareHit(ev.id, nn))
          add(ev.id, channel, 85, "Channel name", null);
        else if (!namesOther(ev.id, nn) && distinctLeague(ev.id, nn))
          add(ev.id, channel, 78, "Channel name", null);
      }
    }
  }

  // ---- 3. The network ESPN lists, with a sports show on at the time.
  const networkEvents = wanted.filter(
    (ev) => ev.state !== "OFF" && ev.broadcasts?.length && ev.startMs > now - 5 * HOUR
  );
  const candidates = new Map();
  for (const ev of networkEvents) {
    for (const b of ev.broadcasts) {
      const n = networkKey(b);
      if (n && !candidates.has(n)) candidates.set(n, yield* networkChannels(n, names));
    }
  }
  const slots = new Map();
  networkEvents.forEach((ev) => {
    const slot = ev.startMs;
    if (!slots.has(slot)) slots.set(slot, []);
    slots.get(slot).push(ev);
  });
  for (const [kickoff, slot] of slots) {
    yield;
    const at = kickoff + 20 * MINUTE;
    const keys = new Set();
    slot.forEach((ev) =>
      ev.broadcasts.forEach((b) =>
        (candidates.get(networkKey(b)) || []).forEach((ch) => keys.add(ch.id))
      )
    );
    if (!keys.size) continue;
    for (const ev of slot) {
      yield;
      if (noStart.has(ev.id)) continue;
      const league = leagueOf(ev.leagueId);
      if (!league) continue;
      const sporty = league.guideWords.concat(SPORT_WORDS).map((w) => norm(w).trim());
      const t = terms.get(ev.id);
      for (const b of ev.broadcasts) {
        const n = networkKey(b);
        const national = NATIONAL.has(n);
        const reason = `${b} listed by ESPN`;
        const scored = [];
        const compare = (x, y) =>
          rank(y.channel) - rank(x.channel) ||
          y.quality.height - x.quality.height ||
          y.quality.frameRate - x.quality.frameRate;
        const limit = national ? 8 : 12;
        let checked = 0;
        for (const channel of candidates.get(n) || []) {
          if (++checked % 8 === 0) yield;
          const p = programmeAt(programmesFor(channel), at);
          let score = 0;
          if (!p) score = keys.size < 400 && national ? 45 : 0;
          else if (!isGuideTitleExcluded(p.title) && !fillerOrLoop(channel, p) && showText(p)) {
            const show = norm(`${p.title} ${p.subtitle || ""}`);
            const title = show;
            if (hasWord(show, "disc golf")) score = 0;
            else if (t.otherGame(show)) score = 0;
            else if (
              sporty.some((w) => hasWord(title, w)) &&
              !NOT_LIVE_WORDS.some((w) => hasWord(title, w))
            ) {
              score = national ? NATIONAL_GUIDE_SCORE : REGIONAL_GUIDE_SCORE;
            }
          }
          if (score <= 0) continue;
          const match = {
            channel,
            score,
            how: reason,
            program: p,
            quality: channelQuality(channel.name) || NO_QUALITY
          };
          if (scored.length === limit && compare(match, scored[limit - 1]) >= 0) continue;
          scored.push(match);
          scored.sort(compare);
          if (scored.length > limit) scored.pop();
        }
        // Copies and alternate providers stay as backups if one freezes.
        scored.forEach((m) => add(ev.id, m.channel, m.score, m.how, m.program));
      }
    }
  }

  for (const [eventId, m] of found) {
    yield;
    let list = [];
    let checked = 0;
    for (const f of m.values()) {
      if (++checked % 8 === 0) yield;
      if (blocked.has(`${eventId}|${f.channel.id}`) || !byId.has(f.channel.id)) continue;
      list.push({ ...f, quality: channelQuality(f.channel.name) || NO_QUALITY });
      if (list.length === MAX_MATCHES * 2) {
        list = orderMatches(list, rank, settings.bestChannelFirst !== false).slice(0, MAX_MATCHES);
      }
    }
    if (list.length)
      out.set(
        eventId,
        orderMatches(list, rank, settings.bestChannelFirst !== false).slice(0, MAX_MATCHES)
      );
  }
  return out;
}

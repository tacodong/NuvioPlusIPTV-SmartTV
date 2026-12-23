// SportsTvListings.kt, SportsGuideText/Words/TitleExclusions.kt and
// SportsEventListings.kt. Keep channel discovery independent of card choice.
import { fightSides, hasWord, leagueOf, norm, NOT_LIVE_WORDS, regionOf } from "./sportsCatalog.js";
import { cleanTitle, fillerOrLoop, isBanner, runSportsSlices } from "./sportsMatcher.js";
import { GameState, parseIso } from "./sportsFeeds.js";
import { rows, text } from "./sportsOtherFeeds.js";
import { namedState, withoutAirDate } from "./sportsSchedules.js";
import { javaHash } from "./sportsTeamColors.js";
import { HOUR, MINUTE } from "./sportsFeedPolicy.js";

const countryKey = (name) => name.trim().toLowerCase().replace(/^the /, "");
const COUNTRY_NAMES = {
  US: "United States",
  GB: "United Kingdom",
  IE: "Ireland",
  CA: "Canada",
  AU: "Australia",
  NZ: "New Zealand",
  ES: "Spain",
  FR: "France",
  DE: "Germany",
  IT: "Italy",
  PT: "Portugal",
  NL: "Netherlands",
  BE: "Belgium",
  AT: "Austria",
  CH: "Switzerland",
  SE: "Sweden",
  NO: "Norway",
  DK: "Denmark",
  FI: "Finland",
  IS: "Iceland",
  PL: "Poland",
  CZ: "Czechia",
  SK: "Slovakia",
  HU: "Hungary",
  RO: "Romania",
  BG: "Bulgaria",
  GR: "Greece",
  TR: "Turkey",
  HR: "Croatia",
  RS: "Serbia",
  SI: "Slovenia",
  UA: "Ukraine",
  RU: "Russia",
  IN: "India",
  QA: "Qatar",
  SA: "Saudi Arabia",
  AE: "United Arab Emirates",
  EG: "Egypt",
  ZA: "South Africa",
  BR: "Brazil",
  MX: "Mexico",
  AR: "Argentina",
  CO: "Colombia",
  CL: "Chile",
  JP: "Japan",
  KR: "South Korea",
  CN: "China",
  SG: "Singapore",
  IL: "Israel"
};
const LANGS = {
  es: ["ES", "MX", "AR", "CO", "CL"],
  fr: ["FR", "BE"],
  de: ["DE", "AT", "CH"],
  it: ["IT"],
  pt: ["PT", "BR"],
  nl: ["NL", "BE"],
  pl: ["PL"],
  tr: ["TR"],
  ar: ["QA", "SA", "AE", "EG"],
  ru: ["RU"]
};
const ALIASES = { US: ["usa"], GB: ["uk"], NL: ["the netherlands"], SA: ["ksa"], AE: ["uae"] };
export function countriesFor(
  settings,
  language = typeof navigator !== "undefined" ? navigator.language : ""
) {
  const choice = settings.channelRegion || regionOf(settings);
  const locale = String(language)
    .split(/[-_]/)
    .slice(1)
    .find((p) => /^[a-z]{2}$/i.test(p))
    ?.toUpperCase();
  const regions = /^(ENGLISH|EN)$/i.test(choice)
    ? ["GB", "US", "IE", "CA", "AU", "NZ"]
    : choice === "UK"
      ? ["GB"]
      : choice === "AU"
        ? ["AU", "NZ"]
        : choice === "OTHER"
          ? [locale === "UK" ? "GB" : locale]
          : choice.indexOf("lang:") === 0
            ? LANGS[choice.slice(5)] || []
            : [choice];
  const names = new Set();
  regions.forEach((r) => {
    if (COUNTRY_NAMES[r]) {
      names.add(countryKey(COUNTRY_NAMES[r]));
      if (r === "US") names.add("usa");
    }
  });
  return names;
}
const GENERIC =
  /^(fc|cf|afc|sc|ac|cd|fk|sk|club|the|and|of|de|la|le|el|real|city|united|town|county|st|vs|at)$/;
const EVENT_NOISE =
  /^(grand|prix|race|qualifying|practice|sprint|round|championship|series|cup|open|final|finals|formula|live|match|game|league|season|week|day)$/;
const words = (s) =>
  norm(s)
    .trim()
    .split(" ")
    .filter((w) => w.length >= 3 && /[a-z]/.test(w) && !GENERIC.test(w));
const SIDES = /\s+(?:vs\.?|v|@|at)\s+/i;
export function parseTvListings(root) {
  const hours = new Map();
  rows(root?.events).forEach((o) => {
    const name = text(o.n),
      startMs = parseIso(o.t);
    if (!name || startMs == null || !o.c || typeof o.c !== "object") return;
    const sides = name.split(SIDES).map(words),
      hour = Math.floor(startMs / HOUR);
    const channels = new Map(
      Object.keys(o.c).map((k) => [countryKey(k), rows(o.c[k]).map(text).filter(Boolean)])
    );
    const list = hours.get(hour) || [];
    list.push({ startMs, sides, words: words(name).filter((w) => !EVENT_NOISE.test(w)), channels });
    hours.set(hour, list);
  });
  return hours;
}
const same = (a, b) =>
  a.indexOf(b) === 0 ||
  b.indexOf(a) === 0 ||
  (a.length >= 5 && b.length >= 5 && a.slice(0, 5) === b.slice(0, 5));
const anyWord = (a, b) => a.some((x) => b.some((y) => same(x, y)));
const teamWords = (side) =>
  words([side.team.fullName, side.team.name, side.team.location].filter(Boolean).join(" "));
function cleanChannel(raw, country) {
  const s = raw
    .replace(/\b[fu]?hd\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const code = Object.keys(COUNTRY_NAMES).find((k) => countryKey(COUNTRY_NAMES[k]) === country);
  const tails = [country, ...(code ? [code.toLowerCase(), ...(ALIASES[code] || [])] : [])].sort(
    (a, b) => b.length - a.length
  );
  const tail = tails.find(
    (t) => s.length > t.length + 1 && s.toLowerCase().slice(-(t.length + 1)) === ` ${t}`
  );
  return tail ? s.slice(0, -tail.length - 1).trim() : s;
}
export function createTvListingOverlay() {
  let previous, previousCountries;
  const memo = new Map();
  return (events, hours, countries) => {
    if (!hours?.size || !countries.size) return events;
    const countryKey = Array.from(countries).sort().join("|");
    if (previous !== hours || previousCountries !== countryKey) {
      previous = hours;
      previousCountries = countryKey;
      memo.clear();
    }
    const keyOf = (s) => norm(s).replace(/ /g, "");
    const us = countries.has("united states");
    return events.map((ev) => {
      if (!ev.hasTime) return ev;
      const key = `${ev.id}|${ev.startMs}|${ev.title}`;
      let extras = memo.get(key);
      if (!extras) {
        const hour = Math.floor(ev.startMs / HOUR),
          teams = ev.home && ev.away;
        const h = teams ? teamWords(ev.home) : [],
          a = teams ? teamWords(ev.away) : [];
        const description = teams ? [] : words(ev.title).filter((w) => !EVENT_NOISE.test(w));
        let closest = teams ? 3 * HOUR : 2 * HOUR,
          listing = null;
        for (let i = hour - 3; i <= hour + 3; i += 1)
          (hours.get(i) || []).forEach((l) => {
            const delta = Math.abs(l.startMs - ev.startMs);
            if (delta > closest || (listing && delta === closest)) return;
            const [x, y] = l.sides;
            const matches = teams
              ? y && ((anyWord(x, h) && anyWord(y, a)) || (anyWord(x, a) && anyWord(y, h)))
              : anyWord(l.words, description);
            if (matches) {
              closest = delta;
              listing = l;
            }
          });
        extras = [];
        const have = new Set();
        listing?.channels.forEach((names, country) => {
          if (countries.has(country))
            names.forEach((raw) => {
              const channel = cleanChannel(raw, country),
                id = keyOf(channel);
              if (channel.length >= 2 && !have.has(id) && extras.length < 6) {
                have.add(id);
                extras.push(channel);
              }
            });
        });
        if (memo.size >= 4000) memo.clear();
        memo.set(key, extras);
      }
      if (!extras.length) return ev;
      const first = us ? ev.broadcasts || [] : extras;
      const other = us ? extras : ev.broadcasts || [];
      const have = new Set(first.map(keyOf));
      return { ...ev, broadcasts: [...first, ...other.filter((n) => !have.has(keyOf(n)))] };
    });
  };
}

const WRESTLING_SHOW =
  /\b(raw|smackdown|nxt|dynamite|collision|rampage|wrestlemania|royal rumble|summerslam|survivor series|all in|all out|double or nothing|forbidden door|full gear|revolution|wrestledream|worlds end|backlash|money in the bank|elimination chamber|clash in paris|saturday night s main event)\b/;
const WRESTLING_NOT_LIVE =
  /\b(greatest|moments|countdown|kickoff|kick off|classic|vault|rewind|this week|best of|the deal with|from the vault|rivals|legends|biography|documentary)\b/;
const BLOCK_SPORT = {
  RUGBY: /\b(volleyball|netball|basketball|darts|snooker|football|soccer|cricket)\b/,
  WRESTLING: /\b(drag race|goldbergs|lip sync)\b/
};
export function guideTitleExcluded(title, exclusions = []) {
  const nt = norm(title);
  return exclusions.some((t) => hasWord(nt, norm(t).trim()));
}
export function guideEvents(...args) {
  const work = guideEventsWork(...args);
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}

export function guideEventsSliced(args, options) {
  return runSportsSlices(guideEventsWork(...args), options);
}

function* guideEventsWork(channels, programmesFor, leagues, settings, from, to, now) {
  const followed = (settings.words || [])
    .map((w) => [w, norm(w).trim()])
    .filter(([, w]) => w.length >= 3);
  const byFirst = new Map();
  leagues
    .filter((l) => l.guideOnly)
    .forEach((l, i) =>
      l.guideWords.forEach((raw) => {
        const word = norm(raw).trim();
        if (word.length < 3) return;
        const first = word.split(" ")[0],
          list = byFirst.get(first) || [];
        list.push([word, l, i]);
        byFirst.set(first, list);
      })
    );
  if (!byFirst.size && !followed.length) return [];
  const groups = new Map(),
    blocked = new Set(settings.blocked || []);
  const shift = (Number(settings.guideShiftMinutes) || 0) * MINUTE;
  let scanned = 0;
  for (let i = 0; i < channels.length; i += 1) {
    if (i % 64 === 0) yield;
    const channel = channels[i];
    if (blocked.has(channel.id) || isBanner(channel.name)) continue;
    const seen = new Set();
    for (const p of programmesFor(channel) || []) {
      if (++scanned % 64 === 0) yield;
      const start = p.start + shift,
        end = p.end + shift;
      if (start < from || start >= to || end <= start || seen.has(start)) continue;
      const nt = norm(p.title),
        category = norm(p.category || "");
      let league = null,
        priority = Infinity;
      new Set(nt.split(" ")).forEach((token) =>
        (byFirst.get(token) || []).forEach(([word, l, i]) => {
          if (i < priority && hasWord(nt, word) && !BLOCK_SPORT[l.sport]?.test(nt)) {
            league = l;
            priority = i;
          }
        })
      );
      if (!league && !followed.length) continue;
      const nd = norm(p.description || "");
      const word = followed.find(([, w]) => hasWord(nt, w) || hasWord(nd, w))?.[0];
      if (
        (!league && !word) ||
        guideTitleExcluded(p.title, settings.excludedGuideTitles) ||
        NOT_LIVE_WORDS.some((w) => hasWord(nt, w)) ||
        /sports non event|classic sport event/.test(category) ||
        fillerOrLoop(channel, p)
      )
        continue;
      const wrestling = league?.sport === "WRESTLING";
      if (wrestling && WRESTLING_NOT_LIVE.test(nt)) continue;
      const title = cleanTitle(p.title);
      const clean = norm(title).trim();
      if (
        !clean ||
        (wrestling &&
          !/^(wwe|aew|tna|nxt|smackdown|monday night raw|raw|wrestlemania|royal rumble|summerslam|survivor series|dynamite|collision|rampage)\b/.test(
            clean
          ))
      )
        continue;
      const live =
        hasWord(nt, "live") ||
        /\(l\)|\[l\]/i.test(p.title) ||
        nd.indexOf(" live ") === 0 ||
        /\blive (?:coverage|action)\b|\bcoverage of\b/.test(nd);
      if (
        !live &&
        !(
          league?.liveByDefault &&
          WRESTLING_SHOW.test(nt) &&
          !league.guideWords.some((w) => hasWord(norm(channel.name), norm(w).trim()))
        )
      )
        continue;
      seen.add(start);
      const key = `${clean}|${Math.floor(start / (15 * MINUTE))}`;
      const old = groups.get(key);
      const hit = { channelId: channel.id, programme: p };
      if (old) {
        if (!old.guideHits.some((h) => h.channelId === channel.id)) old.guideHits.push(hit);
        continue;
      }
      const desc = text(p.description);
      groups.set(key, {
        id: `guide:${(javaHash(key) >>> 0).toString(16)}:${Math.floor(start / MINUTE)}`,
        leagueId: league?.id || "guide/other",
        startMs: start,
        endMs: end,
        hasTime: true,
        state: namedState(start, end, true, now),
        title,
        subtitle: desc.length > 140 ? `${desc.slice(0, 140)}…` : desc || null,
        source: "GUIDE",
        clockDerived: true,
        word,
        guideHits: [hit],
        broadcasts: [],
        home: null,
        away: null,
        status: null
      });
    }
  }
  return Array.from(groups.values());
}

export function listingAt(ev, now) {
  if (!ev.clockDerived || ev.state === GameState.OFF) return ev;
  const state = namedState(ev.startMs, ev.endMs, ev.hasTime, now);
  return ev.state === state
    ? ev
    : { ...ev, state, note: !ev.hasTime && state === GameState.POST ? null : ev.note };
}
export function blendListings(scored, schedules, guide, settings) {
  const bySport = new Map(),
    guideByLeague = new Map(),
    replacedGuide = new Set();
  const allowed = (e) => {
    const choice = settings.listingSources?.[e.leagueId];
    return e.source === "GUIDE" ? choice !== "SCHEDULE" || Boolean(e.word) : choice !== "GUIDE";
  };
  const mids = scored.filter(allowed);
  const fixtures = schedules.filter(allowed);
  const shows = guide.filter(allowed);
  mids.forEach((e) => {
    if (!e.home || !e.away) return;
    const sport = leagueOf(e.leagueId)?.sport,
      list = bySport.get(sport) || [];
    list.push(e);
    bySport.set(sport, list);
  });
  shows.forEach((e) => {
    const list = guideByLeague.get(e.leagueId) || [];
    list.push(e);
    guideByLeague.set(e.leagueId, list);
  });
  const localDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
  const covered = (e) => {
    if (settings.listingSources?.[e.leagueId] && settings.listingSources[e.leagueId] !== "BOTH")
      return false;
    const nt = norm(`${e.title} ${e.subtitle || ""}`);
    return (bySport.get(leagueOf(e.leagueId)?.sport) || []).some(
      (g) =>
        Math.abs(e.startMs - g.startMs) <= 3 * HOUR &&
        [g.home, g.away].some((s) => {
          const name = norm(s.team.name).trim();
          return name.length >= 3 && hasWord(nt, name);
        })
    );
  };
  const kept = fixtures.filter((e) => {
    if (covered(e)) return false;
    const sport = leagueOf(e.leagueId)?.sport;
    const sides = sport === "FIGHTING" ? fightSides(e.title) : null;
    const same = (guideByLeague.get(e.leagueId) || []).filter((g) => {
      const near = e.hasTime
        ? Math.abs(e.startMs - g.startMs) <= 3 * HOUR ||
          (sport === "WRESTLING" &&
            Math.abs(e.startMs - g.startMs) <= 8 * HOUR &&
            norm(withoutAirDate(e.title)) === norm(withoutAirDate(g.title)))
        : localDay(e.startMs, g.startMs);
      if (!near || !sides) return near;
      const nt = norm(`${g.title} ${g.subtitle || ""}`);
      return sides.every((side) => side.some((word) => hasWord(nt, word)));
    });
    if (!same.length) return true;
    if (sides && e.state !== GameState.POST && same.every((g) => g.state === GameState.POST)) {
      same.forEach((g) => replacedGuide.add(g.id));
      return true;
    }
    return false;
  });
  return [...mids, ...kept, ...shows.filter((e) => !replacedGuide.has(e.id) && !covered(e))];
}

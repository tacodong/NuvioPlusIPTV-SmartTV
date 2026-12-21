// Sports (Nuvio + IPTV): "Channels from", which region's (or language's)
// channels a game's list shows (Android SportsChannelRegion.kt). Worked out
// from what's already matched to the game, never by searching again, so a
// change is instant. Saved as Sports setting `channelRegion`: "" = all,
// "UK"/"US"/"IE"/"CA"/"AU", "EN" = any of those, or "lang:es" and the like.

import { hasWord, norm } from "./sportsCatalog.js";

export const ENGLISH = "EN";
const ENGLISH_REGIONS = ["UK", "US", "IE", "CA", "AU"];

const LANGUAGES = [
  ["es", "Spanish"],
  ["fr", "French"],
  ["de", "German"],
  ["it", "Italian"],
  ["pt", "Portuguese"],
  ["nl", "Dutch"],
  ["pl", "Polish"],
  ["tr", "Turkish"],
  ["ar", "Arabic"],
  ["ru", "Russian"]
];

// Every choice (Sports settings); a game page offers only those its channels have.
export const ALL_CHANNEL_REGIONS = [
  ["", "All regions"],
  [ENGLISH, "English (UK, US, Ireland, Canada, Australia)"],
  ["UK", "United Kingdom"],
  ["US", "United States"],
  ["IE", "Ireland"],
  ["CA", "Canada"],
  ["AU", "Australia & New Zealand"]
].concat(LANGUAGES.map(([code, name]) => [`lang:${code}`, name]));

// The same words as the matcher (sportsMatcher.js REGION_WORDS / LANGUAGE_WORDS).
const REGION_WORDS = {
  UK: ["uk", "gb", "united kingdom", "britain", "england", "scotland"],
  IE: ["ie", "ireland", "irish", "irl", "eir"],
  US: ["us", "usa", "united states"],
  CA: ["ca", "canada", "can"],
  AU: ["au", "aus", "australia", "nz", "new zealand"]
};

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

function channelLanguage(channel) {
  const prefix = prefixOf(channel.name);
  const tags = tagsOf(channel.name);
  const group = norm(
    String(channel.group || "")
      .split("|")[0]
      .split(":")[0]
  );
  const keys = Object.keys(LANGUAGE_WORDS);
  for (let i = 0; i < keys.length; i += 1) {
    if (
      LANGUAGE_WORDS[keys[i]].some(
        (w) => hasWord(prefix, w) || hasWord(tags, w) || (w.length > 3 && hasWord(group, w))
      )
    )
      return keys[i];
  }
  return null;
}

// Where a channel says it's from: "lang:es" (another language), else "UK",
// "US", "IE", "CA" or "AU" from its group, the start of its name or a tag
// like "[UK]"; null when it doesn't say (Android channelRegionCode).
export function channelRegionCode(channel) {
  if (!channel) return null;
  const lang = channelLanguage(channel);
  if (lang) return `lang:${lang}`;
  const prefix = prefixOf(channel.name);
  const tags = tagsOf(channel.name);
  const group = norm(channel.group || "");
  const keys = Object.keys(REGION_WORDS);
  for (let i = 0; i < keys.length; i += 1) {
    if (
      REGION_WORDS[keys[i]].some((w) => hasWord(prefix, w) || hasWord(tags, w) || hasWord(group, w))
    )
      return keys[i];
  }
  return null;
}

export function regionName(code) {
  const found = ALL_CHANNEL_REGIONS.find((entry) => entry[0] === code);
  return found ? found[1] : code;
}

// The short form, for the button on the game page.
export function regionShortName(code) {
  if (code === "") return "All regions";
  if (code === ENGLISH) return "English";
  if (code === "UK") return "UK";
  if (code === "US") return "USA";
  if (code === "AU") return "Australia";
  return regionName(code);
}

// Does a channel from channelCode belong to the choice?
export function regionIncludes(channelCode, choice) {
  if (!choice) return true;
  if (channelCode == null) return false;
  if (choice === ENGLISH) return ENGLISH_REGIONS.indexOf(channelCode) !== -1;
  return channelCode === choice;
}

// The choices a game's channels offer, with how many of its channels each has.
export function regionChoicesFor(codes, current) {
  const counts = new Map();
  codes.forEach((code) => {
    if (code != null) counts.set(code, (counts.get(code) || 0) + 1);
  });
  const out = [];
  const english = codes.filter((c) => c != null && ENGLISH_REGIONS.indexOf(c) !== -1).length;
  const keys = Array.from(counts.keys());
  const englishRegions = keys.filter((k) => ENGLISH_REGIONS.indexOf(k) !== -1).length;
  if (english > 0 && (englishRegions > 1 || keys.some((k) => ENGLISH_REGIONS.indexOf(k) === -1)))
    out.push([ENGLISH, english]);
  keys
    .map((code, index) => ({ code, n: counts.get(code), index }))
    .sort((a, b) => b.n - a.n || a.index - b.index)
    .forEach((entry) => out.push([entry.code, entry.n]));
  if (current && !out.some((entry) => entry[0] === current)) out.push([current, 0]);
  return out;
}

const PICKED_SCORE = 150;

// The game's matches for the chosen region (your own picks always stay).
// Returns { shown, inRegion, noneInRegion, elsewhere (how many other channels) }.
export function regionView(matches, choice, otherRegions, groupCount = (list) => list.length) {
  if (!choice) return { shown: matches, inRegion: matches, noneInRegion: false, elsewhere: 0 };
  const inRegion = matches.filter(
    (m) => m.score >= PICKED_SCORE || regionIncludes(channelRegionCode(m.channel), choice)
  );
  const noneInRegion = matches.length > 0 && inRegion.length === 0;
  const keep = new Set(inRegion.map((m) => m.channel.id));
  const elsewhere = groupCount(matches.filter((m) => !keep.has(m.channel.id)));
  return {
    shown: otherRegions || noneInRegion ? matches : inRegion,
    inRegion,
    noneInRegion,
    elsewhere
  };
}

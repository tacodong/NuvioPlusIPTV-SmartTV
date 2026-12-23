// Live TV matches for Nuvio's search: channels whose name matches, then
// channels showing (now or in the next few hours) a programme whose title
// matches. Ported from the Android app's LiveTvSearch.kt. Pure functions, no
// DOM or storage, so they run in Node tests.

export const MAX_HITS = 200;
export const MIN_QUERY_LENGTH = 2;
export const UPCOMING_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Words after a channel's name that only say which copy it is (its quality). */
export const QUALITY_WORDS = new Set([
  "hd",
  "fhd",
  "uhd",
  "sd",
  "4k",
  "hevc",
  "h265",
  "backup",
  "1080p",
  "720p"
]);

function afterLast(text, separator) {
  const index = text.lastIndexOf(separator);
  return index < 0 ? text : text.slice(index + 1);
}

/** "US: CNN HD" / "UK | TNT Sports 1" -> ["cnn"] / ["tnt", "sports", "1"]. */
function nameWords(name) {
  return afterLast(afterLast(String(name || ""), ":"), "|")
    .trim()
    .toLowerCase()
    .split(/[ \-_]/)
    .filter((word) => word && !QUALITY_WORDS.has(word));
}

/** The channel's name without its region prefix and quality tags: "US: TNT HD" -> "tnt". */
export function cleanChannelName(name) {
  return nameWords(name).join(" ");
}

/** How good this copy is, best first: 4K, then FHD, HD, no tag, SD, and backups last. */
export function qualityRank(name) {
  const words = new Set(
    String(name || "")
      .toLowerCase()
      .split(/[ \-_|:()[\]]/)
      .filter(Boolean)
  );
  if (words.has("backup")) return 5;
  if (words.has("4k") || words.has("uhd") || words.has("2160p")) return 0;
  if (words.has("fhd") || words.has("1080p")) return 1;
  if (words.has("hd") || words.has("720p") || words.has("hevc") || words.has("h265")) return 2;
  if (words.has("sd")) return 4;
  return 3;
}

/** 0 = the channel's name is exactly the query, 1 = starts with it, 2 = a word in it starts with it, 3 = contains it. */
export function nameMatchTier(name, query) {
  const words = nameWords(name);
  const clean = words.join(" ");
  // Quality words typed in the search ("tnt hd") are dropped like the ones in channel names.
  const lowered = String(query || "").toLowerCase();
  const typed =
    lowered
      .split(" ")
      .filter((word) => word && !QUALITY_WORDS.has(word))
      .join(" ") || lowered;
  if (clean === typed) return 0;
  if (clean.indexOf(typed) === 0) return 1;
  if (words.some((word) => word.indexOf(typed) === 0)) return 2;
  return 3;
}

/** Up to two initials for a channel without a logo: "US: Fox News HD" -> "FN". */
export function channelInitials(name) {
  return afterLast(afterLast(String(name || ""), ":"), "|")
    .trim()
    .split(/[ \-_]/)
    .filter((word) => word && /[0-9A-Za-z\u00C0-\uFFFF]/.test(word.charAt(0)))
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

/** "in 25 min", "in 2h 5m", "in 3 days" (Android's startsInLabel). */
export function startsInLabel(ms) {
  const minutes = Math.max(1, Math.floor(Number(ms || 0) / 60000));
  if (minutes < 60) return `in ${minutes} min`;
  if (minutes < 24 * 60) return `in ${Math.floor(minutes / 60)}h ${minutes % 60}m`;
  return `in ${Math.floor(minutes / (24 * 60))} days`;
}

/** The programme on air at [now] from a sorted list, or null. */
export function currentProgramme(programmes, now) {
  if (!Array.isArray(programmes)) return null;
  for (let i = 0; i < programmes.length; i += 1) {
    const entry = programmes[i];
    if (entry && now >= entry.start && now < entry.end) return entry;
  }
  return null;
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Live TV hits for [query] over [channels] (playlist order).
 * [programmesFor(channel)] returns the channel's sorted programmes, or null
 * when the guide has none to hand. Returns [{ channel, programme, matchedProgramme }].
 */
export function searchLiveTvChannels({
  channels,
  query,
  programmesFor = () => null,
  now = Date.now(),
  maxHits = MAX_HITS,
  windowMs = UPCOMING_WINDOW_MS
} = {}) {
  const q = String(query || "").trim();
  const list = Array.isArray(channels) ? channels : [];
  if (q.length < MIN_QUERY_LENGTH || !list.length) return [];
  const lowered = q.toLowerCase();
  const isNumber = (channel) => channel.number != null && String(channel.number) === q;

  // Every channel whose name matches, best match first (the exact name, then
  // names that start with it, then the rest); at the same match, names A to Z
  // and each name's copies best quality first. Playlist order otherwise.
  const matched = [];
  list.forEach((channel, index) => {
    if (!channel) return;
    const name = String(channel.name || "");
    if (name.toLowerCase().indexOf(lowered) >= 0 || isNumber(channel)) {
      matched.push({
        channel,
        index,
        tier: isNumber(channel) ? 0 : nameMatchTier(name, q),
        clean: cleanChannelName(name),
        quality: qualityRank(name)
      });
    }
  });
  if (matched.length >= 2) {
    // Old TVs (Chrome < 70) don't sort stably, so playlist order is the last key.
    matched.sort(
      (a, b) =>
        a.tier - b.tier ||
        compareText(a.clean, b.clean) ||
        a.quality - b.quality ||
        a.index - b.index
    );
  }

  const hits = [];
  const seen = new Set();
  for (let i = 0; i < matched.length && hits.length < maxHits; i += 1) {
    const { channel } = matched[i];
    hits.push({
      channel,
      programme: currentProgramme(programmesFor(channel), now),
      matchedProgramme: false
    });
    seen.add(channel);
  }

  // Then channels with a programme whose title matches, airing now or starting
  // within the window.
  const until = now + windowMs;
  for (let i = 0; i < list.length && hits.length < maxHits; i += 1) {
    const channel = list[i];
    if (!channel || seen.has(channel)) continue;
    const programmes = programmesFor(channel);
    if (!Array.isArray(programmes) || !programmes.length) continue;
    for (let p = 0; p < programmes.length; p += 1) {
      const entry = programmes[p];
      if (
        entry &&
        entry.end > now &&
        entry.start < until &&
        String(entry.title || "")
          .toLowerCase()
          .indexOf(lowered) >= 0
      ) {
        hits.push({ channel, programme: entry, matchedProgramme: true });
        break;
      }
    }
  }
  return hits;
}

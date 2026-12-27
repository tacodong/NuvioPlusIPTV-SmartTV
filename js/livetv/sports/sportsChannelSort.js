// Sports (Nuvio + IPTV): your channel order (Android SportsChannelSort.kt and
// the parts of livetv/model/BackupOrder.kt a game page uses): playlists and
// add-ons, then the quality order, then the channel groups you put first. Off
// until something in it has been changed, so Sports keeps its own order until
// then.
//
// Sports settings (Brian's names): `backupSourceOrder` (a line each: a
// playlist's id or "addon|Name"), `backupQualityOrder` ("FHD,4K,HD,SD,?"),
// `preferredGroups` (lowercase group names, first = most wanted) and
// `bestChannelFirst`.

import { channelQuality, savedSourceOrder, sourceKey } from "./sportsMatcher.js";

export const UNKNOWN_QUALITY = "?";
export const QUALITIES = ["4K", "FHD", "HD", "SD", UNKNOWN_QUALITY];
const PICKED_SCORE = 150;
const UNRANKED = Number.MAX_SAFE_INTEGER || 9007199254740991;

// Playlists and add-ons in the order shown: the saved order first, then the
// rest as they come (new ones go to the bottom). keys: the ones Sports uses now.
export function sourceOrder(settings, keys) {
  const saved = savedSourceOrder(settings).filter((k) => keys.indexOf(k) !== -1);
  return saved.concat(keys.filter((k) => saved.indexOf(k) === -1));
}

// The setting for a new order of the shown ones. Saved ones not shown just now
// (another playlist is on, an add-on is off) keep their places.
export function sourceOrderChange(settings, order) {
  const left = order.slice();
  const kept = savedSourceOrder(settings).map((k) => (order.indexOf(k) === -1 ? k : left.shift()));
  return { backupSourceOrder: kept.concat(left).join("\n") };
}

// The quality order, best first unless changed; a missing one goes back where it belongs.
export function qualityOrder(settings = {}) {
  const saved = [];
  String(settings.backupQualityOrder || "")
    .split(",")
    .map((q) => q.trim())
    .forEach((q) => {
      if (QUALITIES.indexOf(q) !== -1 && saved.indexOf(q) === -1) saved.push(q);
    });
  return saved.concat(QUALITIES.filter((q) => saved.indexOf(q) === -1));
}

export function qualityLabel(q) {
  if (q === "4K") return "4K · UHD";
  if (q === "FHD") return "FHD · 1080p";
  if (q === "HD") return "HD · 720p";
  if (q === "SD") return "SD";
  return "Quality not in the name";
}

export function groupKey(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function preferredGroups(settings = {}) {
  const out = [];
  (Array.isArray(settings.preferredGroups) ? settings.preferredGroups : []).forEach((g) => {
    const key = groupKey(g);
    if (key && out.indexOf(key) === -1) out.push(key);
  });
  return out;
}

// Something in the order has been changed from the app's own.
export function orderCustomized(settings = {}) {
  return (
    savedSourceOrder(settings).length > 0 ||
    String(settings.backupQualityOrder || "").trim() !== "" ||
    preferredGroups(settings).length > 0
  );
}

// "4K", "FHD", "HD", "SD" or "?" for a feed: its measured size, else its name.
export function qualityOf(channel, height) {
  if (height >= 1800) return "4K";
  if (height >= 1000) return "FHD";
  if (height >= 700) return "HD";
  if (height > 0) return "SD";
  const named = channelQuality(channel?.name || "");
  if (!named) return UNKNOWN_QUALITY;
  if (named.height >= 1800) return "4K";
  if (named.height >= 1000) return "FHD";
  if (named.height >= 700) return "HD";
  return "SD";
}

// Your order as a ranking, or null while nothing's been changed.
export function channelRanking(settings = {}) {
  if (!orderCustomized(settings)) return null;
  const sources = new Map(savedSourceOrder(settings).map((k, i) => [k, i]));
  const sourceRank = (channel) => {
    if (!sources.size) return 0;
    const key = sourceKey(channel);
    return sources.has(key) ? sources.get(key) : UNRANKED;
  };
  const qualities = String(settings.backupQualityOrder || "").trim()
    ? new Map(qualityOrder(settings).map((q, i) => [q, i]))
    : null;
  const groups = new Map(preferredGroups(settings).map((g, i) => [g, i]));
  const qualityRank = (q) => (qualities ? (qualities.has(q) ? qualities.get(q) : UNRANKED) : 0);
  const groupRank = (channel) => {
    if (!groups.size) return 0;
    const key = groupKey(channel.group);
    return groups.has(key) ? groups.get(key) : UNRANKED;
  };
  return {
    // items in this order; ties keep the order they came in.
    sorted(items, channelOf, qualityOfItem) {
      if (items.length < 2) return items;
      return items
        .map((item, index) => ({
          item,
          index,
          s: sourceRank(channelOf(item)),
          q: qualityRank(qualityOfItem(item)),
          g: groupRank(channelOf(item))
        }))
        .sort((a, b) => a.s - b.s || a.q - b.q || a.g - b.g || a.index - b.index)
        .map((entry) => entry.item);
    }
  };
}

export function isPicked(match) {
  return match.score >= PICKED_SCORE;
}

// { enabled, ordered(matches, heightOf) }: your picks first, as they came,
// then the rest in your order.
export function channelSort(settings = {}) {
  const ranking = channelRanking(settings);
  return {
    enabled: ranking != null,
    ordered(matches, heightOf = () => 0) {
      if (!ranking || matches.length < 2) return matches;
      const picked = matches.filter(isPicked);
      const found = matches.filter((m) => !isPicked(m));
      return picked.concat(
        ranking.sorted(
          found,
          (m) => m.channel,
          (m) => qualityOf(m.channel, heightOf(m))
        )
      );
    }
  };
}

// Moves item i of list by (−1 up, +1 down); null when it can't.
export function moved(list, i, by) {
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return null;
  const out = list.slice();
  const item = out.splice(i, 1)[0];
  out.splice(j, 0, item);
  return out;
}

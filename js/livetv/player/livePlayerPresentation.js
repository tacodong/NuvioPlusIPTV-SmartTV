import { feedQuality } from "./stationBackups.js";

export const SELECT_HOLD_MS = 550;
export const BACKUP_TAP_MS = 400;
export const LIST_MS = 15000;
// The player's own groups (livePlayerGroup in its params).
export const PLAYER_FAVORITES = "player:favorites";
export const PLAYER_RECENTS = "player:recent";
export const PLAYER_PREFS = "nuvio_live_player_display";
export const BAR_LAYOUT = [
  ["poster", "Poster"],
  ["identity", "Channel name & logo"],
  ["tags", "Tags", "Live, quality, sound, catch-up"],
  ["description", "Description"],
  ["progress", "Progress bar", "Always shown while paused"],
  ["clock", "Clock"],
  ["next", "Up next"],
  ["quick", "Down for Quick Channels"],
  ["remind", "Remind me"]
];
export const BAR_SECONDS = [3, 5, 8, 10, 15, 30];
export const DARKNESS = ["Light", "Standard", "Dark"];
export const BACKUP_GROUPING = ["Source", "Quality", "Off"];

export function playerPreferences(saved = {}) {
  const preferences = saved || {};
  return {
    style: preferences.style === "panel" ? "panel" : "fade",
    seconds: BAR_SECONDS.includes(preferences.seconds) ? preferences.seconds : 5,
    darkness: DARKNESS.includes(preferences.darkness) ? preferences.darkness : "Standard",
    layout: Object.fromEntries(BAR_LAYOUT.map(([id]) => [id, preferences.layout?.[id] !== false])),
    quick: preferences.quick !== false,
    quickFavorites: preferences.quickFavorites === true,
    quickRecent: preferences.quickRecent !== false,
    quickFirst: preferences.quickFirst === true,
    quickList: preferences.quickList === "Favorites" ? "Favorites" : "Recently Watched",
    details: preferences.details !== false,
    keepOpen: preferences.keepOpen === true,
    overlay: preferences.overlay !== false,
    backupGrouping: BACKUP_GROUPING.includes(preferences.backupGrouping)
      ? preferences.backupGrouping
      : "Source",
    automaticBackups: preferences.automaticBackups !== false
  };
}

export function wrapIndex(index, delta, length) {
  return length > 0 ? (((index + delta) % length) + length) % length : 0;
}

export function pictureQuality(height, fps) {
  if (!(height > 0)) return "";
  const quality = height >= 2000 ? "4K" : height >= 1000 ? "FHD" : height >= 700 ? "HD" : "SD";
  return fps > 0 ? `${quality} · ${Math.round(fps)} FPS` : quality;
}

export function audioFormat(track) {
  const codec =
    String(track?.profile || "") + " " + String(track?.codec || track?.audioCodec || "");
  if (/atmos|joc/i.test(codec)) return "ATMOS";
  const surround = /e.?ac.?3|dd\+/i.test(codec)
    ? "DD+"
    : /ac.?3|dolby digital/i.test(codec)
      ? "DOLBY"
      : /ac.?4/i.test(codec)
        ? "AC-4"
        : /dts/i.test(codec)
          ? "DTS"
          : "";
  const raw = String(track?.channels ?? track?.channelCount ?? "")
    .toLowerCase()
    .trim();
  const count =
    raw === "5.1"
      ? 6
      : raw === "7.1"
        ? 8
        : raw === "stereo"
          ? 2
          : raw === "mono"
            ? 1
            : parseInt(raw, 10);
  const label =
    { 1: "MONO", 2: "STEREO", 6: "5.1", 8: "7.1" }[count] || (count > 0 ? `${count}CH` : "");
  return surround ? (count > 2 ? `${surround} ${label}` : surround) : label;
}

export function groupBackupFeeds(feeds, mode) {
  const groups = new Map();
  const qualityGroups = { "4K": "4K", FHD: "FHD · 1080P", HD: "HD · 720P", SD: "SD" };
  for (const feed of feeds) {
    const tag = feedQuality(feed.channel.name);
    const normalized =
      { UHD: "4K", "2160P": "4K", "1080P": "FHD", "1080I": "FHD", "720P": "HD" }[tag] || tag;
    const label =
      mode === "Quality"
        ? qualityGroups[normalized] || "OTHER QUALITY"
        : mode === "Source"
          ? feed.source.name || "Playlist"
          : "";
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(feed);
  }
  const entries = Array.from(groups);
  const order = Object.values(qualityGroups).concat("OTHER QUALITY");
  if (mode === "Quality") entries.sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  return entries.flatMap(([label, members]) =>
    members.map((feed, index) => ({
      feed,
      heading: index === 0 ? label : "",
      count: members.length
    }))
  );
}

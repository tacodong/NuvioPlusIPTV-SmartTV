// Loads and keeps the channels of the active Live TV playlist.
// Only one playlist is held in memory at a time to stay light on TVs.

import { parseM3u, looksLikeM3u, readM3uGuideUrl } from "./m3uParser.js";
import {
  fetchText,
  LiveTvRequestError,
  xtreamLiveUrl,
  xtreamLoadLive,
  xtreamLogin,
  xtreamShortEpg
} from "./xtreamClient.js";
import { LiveTvChannelCache } from "./liveTvChannelCache.js";

export const ALL_CHANNELS_GROUP = "__all__";
const UNGROUPED_LABEL = "Other";
const EPG_CACHE_MS = 5 * 60 * 1000;
const EPG_CACHE_LIMIT = 60;
// Android's default "update playlists every" setting: a saved list older than
// this is shown at once and replaced in the background.
export const PLAYLIST_REFRESH_MS = 24 * 60 * 60 * 1000;

let loaded = null; // { sourceId, channels, groups, account, loadedAt }
let loading = null; // { sourceId, promise }
const epgCache = new Map();
let refreshing = null; // sourceId being refreshed in the background
const refreshListeners = new Set();

function fromRecord(record) {
  return {
    channels: record.channels,
    groups: record.groups,
    account: record.account || null,
    epgUrl: record.epgUrl || ""
  };
}

function saveLater(source, result) {
  // After the guide has drawn: writing a big list takes a moment on a TV.
  const timer = setTimeout(() => {
    void LiveTvChannelCache.write(source, result).catch(() => {});
  }, 1500);
  timer?.unref?.();
}

// Downloads the playlist again behind a saved list and swaps it in.
function refreshInBackground(source) {
  if (refreshing === source.id) return;
  refreshing = source.id;
  loadSource(source).then(
    (result) => {
      if (refreshing === source.id) refreshing = null;
      if (loaded?.sourceId !== source.id) return;
      loaded = { sourceId: source.id, loadedAt: Date.now(), savedAt: Date.now(), ...result };
      epgCache.clear();
      saveLater(source, result);
      refreshListeners.forEach((listener) => {
        try {
          listener(loaded);
        } catch (_) {
          // A screen's own problem; the next one still hears about it.
        }
      });
    },
    () => {
      // Keep showing the saved list; the next opening tries again.
      if (refreshing === source.id) refreshing = null;
    }
  );
}

function buildGroups(channels, groupOrder = []) {
  const counts = new Map();
  channels.forEach((channel) => {
    const name = channel.group || UNGROUPED_LABEL;
    counts.set(name, (counts.get(name) || 0) + 1);
  });
  const ordered = [];
  const seen = new Set();
  groupOrder.forEach((name) => {
    const key = name || UNGROUPED_LABEL;
    if (counts.has(key) && !seen.has(key)) {
      seen.add(key);
      ordered.push({ id: key, name: key, count: counts.get(key) });
    }
  });
  counts.forEach((count, name) => {
    if (!seen.has(name)) {
      seen.add(name);
      ordered.push({ id: name, name, count });
    }
  });
  return [{ id: ALL_CHANNELS_GROUP, name: "All channels", count: channels.length }, ...ordered];
}

async function loadSource(source) {
  if (source.type === "xtream") {
    const account = await xtreamLogin(source);
    const { channels, groupOrder } = await xtreamLoadLive(source);
    return { channels, groups: buildGroups(channels, groupOrder), account };
  }
  const text = await fetchText(source.url, {
    headers: source.userAgent ? { "User-Agent": String(source.userAgent) } : {},
    timeoutMs: 120000
  });
  if (!looksLikeM3u(text)) {
    throw new LiveTvRequestError("That link didn't return an M3U playlist.", { kind: "parse" });
  }
  const channels = parseM3u(text);
  const epgUrl = String(source.epgUrl || "").trim() || readM3uGuideUrl(text);
  return { channels, groups: buildGroups(channels), account: null, epgUrl };
}

export const LiveTvRepository = {
  getLoaded(sourceId) {
    return loaded && loaded.sourceId === sourceId ? loaded : null;
  },

  async load(source, { force = false } = {}) {
    if (!source) return null;
    if (!force && loaded?.sourceId === source.id) {
      if (Date.now() - (loaded.savedAt || loaded.loadedAt) > PLAYLIST_REFRESH_MS) {
        refreshInBackground(source);
      }
      return loaded;
    }
    if (!force && loading?.sourceId === source.id) return loading.promise;
    // Let the previous playlist go before loading the next one.
    loaded = null;
    epgCache.clear();
    const saved = force ? Promise.resolve(null) : LiveTvChannelCache.read(source).catch(() => null);
    const promise = saved
      .then((record) => {
        if (record) return { record };
        return loadSource(source).then((result) => ({ result }));
      })
      .then(
        ({ record, result }) => {
          if (loading?.promise === promise) loading = null;
          if (record) {
            // The saved list: shown now, refreshed behind it once it's a day old.
            loaded = {
              sourceId: source.id,
              loadedAt: Date.now(),
              savedAt: Number(record.savedAt) || 0,
              fromCache: true,
              ...fromRecord(record)
            };
            if (Date.now() - loaded.savedAt > PLAYLIST_REFRESH_MS) refreshInBackground(source);
          } else {
            loaded = { sourceId: source.id, loadedAt: Date.now(), savedAt: Date.now(), ...result };
            saveLater(source, result);
          }
          return loaded;
        },
        (error) => {
          if (loading?.promise === promise) loading = null;
          throw error;
        }
      );
    loading = { sourceId: source.id, promise };
    return promise;
  },

  // Checks a playlist before it is saved.
  async verify(source) {
    if (source.type === "xtream") {
      return xtreamLogin(source);
    }
    const text = await fetchText(source.url, {
      headers: source.userAgent ? { "User-Agent": String(source.userAgent) } : {},
      timeoutMs: 120000
    });
    if (!looksLikeM3u(text)) {
      throw new LiveTvRequestError("That link didn't return an M3U playlist.", { kind: "parse" });
    }
    return { channelCount: parseM3u(text).length };
  },

  forget() {
    loaded = null;
    loading = null;
    refreshing = null;
    epgCache.clear();
  },

  // A playlist was removed: drop its saved channels too.
  removeSaved(sourceId) {
    void LiveTvChannelCache.remove(sourceId).catch(() => {});
  },

  // Called with the new list when a background refresh replaces the shown one.
  onRefresh(listener) {
    refreshListeners.add(listener);
    return () => refreshListeners.delete(listener);
  },

  channelsInGroup(groupId) {
    if (!loaded) return [];
    if (!groupId || groupId === ALL_CHANNELS_GROUP) return loaded.channels;
    return loaded.channels.filter((channel) => (channel.group || UNGROUPED_LABEL) === groupId);
  },

  // returnRoute: the screen Back from the player goes to (the guide or search).
  playbackParams(source, channel, { returnRoute = "liveTv", returnRouteParams = {} } = {}) {
    if (!source || !channel) return null;
    const headers = source.userAgent ? { "User-Agent": String(source.userAgent) } : null;
    const candidates = [];
    if (source.type === "xtream") {
      const formats = loaded?.account?.formats || [];
      const order = formats.includes("m3u8") && !formats.includes("ts") ? ["m3u8"] : ["ts", "m3u8"];
      order.forEach((extension) => {
        candidates.push({ extension, url: xtreamLiveUrl(source, channel.streamId, extension) });
      });
    } else {
      candidates.push({ extension: "", url: channel.url });
    }
    const streamCandidates = candidates.map((candidate) => ({
      id: `livetv:${source.id}:${channel.id}${candidate.extension ? `:${candidate.extension}` : ""}`,
      url: candidate.url,
      name: channel.name,
      title: channel.name,
      addonName: candidate.extension ? `Live · ${candidate.extension.toUpperCase()}` : "Live",
      behaviorHints: headers ? { proxyHeaders: { request: headers } } : {}
    }));
    return {
      streamUrl: streamCandidates[0].url,
      itemId: `livetv:${source.id}:${channel.id}`,
      itemType: "channel",
      videoId: streamCandidates[0].id,
      playerTitle: channel.name,
      playerSubtitle: channel.group || "Live TV",
      poster: channel.logo || "",
      startFromBeginning: true,
      returnToStreamOnBack: false,
      returnRoute,
      returnRouteParams,
      streamCandidates
    };
  },

  // Now / next for a channel. Xtream only for now; M3U guides come with XMLTV.
  async nowNext(source, channel) {
    if (!source || !channel || source.type !== "xtream" || !channel.streamId) return null;
    const key = `${source.id}:${channel.streamId}`;
    const cached = epgCache.get(key);
    if (cached && Date.now() - cached.at < EPG_CACHE_MS) return cached.value;
    const listings = await xtreamShortEpg(source, channel.streamId, 4);
    const nowMs = Date.now();
    const current = listings.find((entry) => entry.start <= nowMs && entry.end > nowMs) || null;
    const next = listings.find((entry) => entry.start >= (current ? current.end : nowMs)) || null;
    const value = { now: current, next };
    epgCache.set(key, { at: Date.now(), value });
    if (epgCache.size > EPG_CACHE_LIMIT) {
      epgCache.delete(epgCache.keys().next().value);
    }
    return value;
  }
};

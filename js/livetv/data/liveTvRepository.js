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

export const ALL_CHANNELS_GROUP = "__all__";
const UNGROUPED_LABEL = "Other";
const EPG_CACHE_MS = 5 * 60 * 1000;
const EPG_CACHE_LIMIT = 60;

let loaded = null; // { sourceId, channels, groups, account, loadedAt }
let loading = null; // { sourceId, promise }
const epgCache = new Map();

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
    if (!force && loaded?.sourceId === source.id) return loaded;
    if (!force && loading?.sourceId === source.id) return loading.promise;
    // Let the previous playlist go before loading the next one.
    loaded = null;
    epgCache.clear();
    const promise = loadSource(source).then(
      (result) => {
        if (loading?.promise === promise) loading = null;
        loaded = { sourceId: source.id, loadedAt: Date.now(), ...result };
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
    epgCache.clear();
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

// Loads and keeps the channels of the active Live TV playlist.
// Sports-only sources have a separate, compact cache.

import { applyXtreamLineup } from "./xtreamLineup.js";
import { parseM3u, looksLikeM3u, readM3uGuideUrl } from "./m3uParser.js";
import {
  fetchText,
  xtreamServers,
  LiveTvRequestError,
  xtreamLiveUrl,
  xtreamLoadLive,
  xtreamLogin,
  xtreamShortEpg
} from "./xtreamClient.js";
import { buildCatchupUrl, catchupAlternatives, isCatchupAvailable } from "./catchupUrlBuilder.js";
import { LiveTvGuide } from "./liveTvGuide.js";
import { isSportsOnly, LiveTvSources } from "./liveTvSources.js";
import { isLocked } from "./liveTvLock.js";
import { LiveTvChannelPrefs } from "./liveTvChannelPrefs.js";
import { shareChannelText } from "./compactText.js";
import { playlistSignature, LiveTvChannelCache } from "./liveTvChannelCache.js";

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

const sports = new Map();
let sportsLoad = null;
let sportsSnapshot = null;
let sportsVersion = 0;
let sportsEpoch = 0;

function tagChannels(source, data, prefixId = false) {
  data.channels.forEach((channel) => {
    channel.sourceId = source.id;
    if (isSportsOnly(source)) channel.sportsOnly = true;
    else if (channel.sportsOnly) delete channel.sportsOnly;
    if (prefixId) {
      channel.originalId = channel.id;
      channel.id = `${source.id}/${channel.id}`;
    }
  });
  return data.channels;
}

function replacementFor(sourceId, promise) {
  if (loading?.sourceId === sourceId && loading.promise !== promise) return loading.promise;
  return loaded?.sourceId === sourceId ? loaded : null;
}

function fromRecord(record) {
  return {
    channels: shareChannelText(record.channels),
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
  const signature = playlistSignature(source);
  if (refreshing?.signature === signature && refreshing.sourceId === source.id) return;
  const refresh = { signature, sourceId: source.id };
  refreshing = refresh;
  loadSource(source).then(
    (result) => {
      if (refreshing !== refresh) return;
      refreshing = null;
      if (loaded?.sourceId !== source.id || loaded.signature !== signature) return;
      tagChannels(source, result);
      loaded = {
        sourceId: source.id,
        signature,
        loadedAt: Date.now(),
        savedAt: Date.now(),
        ...result
      };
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
      if (refreshing === refresh) refreshing = null;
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
    let lastError;
    for (const server of xtreamServers(source)) {
      const provider = { ...source, server };
      try {
        const account = await xtreamLogin(provider);
        const { channels, groupOrder } = await xtreamLoadLive(provider);
        if (source.lineupM3uUrl) {
          try {
            const text = await fetchText(source.lineupM3uUrl, { timeoutMs: 120000 });
            const curated = looksLikeM3u(text)
              ? applyXtreamLineup(parseM3u(text), channels, provider)
              : [];
            if (curated.length)
              return {
                channels: curated,
                groups: buildGroups(curated),
                account: { ...account, server }
              };
          } catch (_) {
            /* Android keeps the provider lineup if curation cannot load. */
          }
        }
        return {
          channels,
          groups: buildGroups(channels, groupOrder),
          account: { ...account, server }
        };
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError || new LiveTvRequestError("No Xtream server is configured.", { kind: "auth" });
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
    const signature = playlistSignature(source);
    if (!force && loaded?.sourceId === source.id && loaded.signature === signature) {
      if (Date.now() - (loaded.savedAt || loaded.loadedAt) > PLAYLIST_REFRESH_MS) {
        refreshInBackground(source);
      }
      return loaded;
    }
    if (!force && loading?.sourceId === source.id && loading.signature === signature)
      return loading.promise;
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
          if (loading?.promise !== promise) return replacementFor(source.id, promise);
          loading = null;
          tagChannels(source, record || result);
          if (record) {
            // The saved list: shown now, refreshed behind it once it's a day old.
            loaded = {
              sourceId: source.id,
              signature,
              loadedAt: Date.now(),
              savedAt: Number(record.savedAt) || 0,
              fromCache: true,
              ...fromRecord(record)
            };
            if (Date.now() - loaded.savedAt > PLAYLIST_REFRESH_MS) refreshInBackground(source);
          } else {
            loaded = {
              sourceId: source.id,
              signature,
              loadedAt: Date.now(),
              savedAt: Date.now(),
              ...result
            };
            saveLater(source, result);
          }
          return loaded;
        },
        (error) => {
          if (loading?.promise !== promise) return replacementFor(source.id, promise);
          loading = null;
          throw error;
        }
      );
    loading = { sourceId: source.id, signature, promise };
    return promise;
  },

  async loadForSports({ force = false } = {}) {
    const sources = LiveTvSources.forSports();
    const key = JSON.stringify(
      sources.map((source) => [source.id, playlistSignature(source), isSportsOnly(source)])
    );
    if (sportsLoad?.key === key && (!force || sportsLoad.force)) return sportsLoad.promise;
    const epoch = ++sportsEpoch;
    const job = { key, force, promise: null };
    job.promise = (async () => {
      const ids = new Set(sources.map((source) => source.id));
      sports.forEach((_, id) => {
        if (!ids.has(id)) sports.delete(id);
      });
      const active = sources[0];
      if (active) {
        try {
          const data = await this.load(active, { force });
          if (epoch !== sportsEpoch) return;
          if (data) LiveTvGuide.attach(active, data);
          sports.delete(active.id);
        } catch (_) {
          /* Other sources can still supply Sports channels. */
        }
      }
      // One source at a time: never hold several decoded playlist responses at once.
      for (const source of sources.slice(1)) {
        if (epoch !== sportsEpoch) return;
        const signature = playlistSignature(source);
        const cached = sports.get(source.id);
        if (
          !force &&
          cached?.signature === signature &&
          Date.now() - cached.savedAt < PLAYLIST_REFRESH_MS
        )
          continue;
        if (cached && cached.signature !== signature) sports.delete(source.id);
        try {
          const saved = force ? null : await LiveTvChannelCache.read(source).catch(() => null);
          const fresh = saved && Date.now() - saved.savedAt < PLAYLIST_REFRESH_MS;
          const data = fresh ? fromRecord(saved) : await loadSource(source);
          if (epoch !== sportsEpoch) return;
          // IndexedDB must clone the provider IDs before the Sports namespace is added.
          if (!fresh) await LiveTvChannelCache.write(source, data).catch(() => {});
          if (epoch !== sportsEpoch) return;
          const channels = tagChannels(source, data, true);
          sports.set(source.id, {
            signature,
            savedAt: fresh ? saved.savedAt : Date.now(),
            channels,
            formats: data.account?.formats || [],
            timezone: data.account?.timezone || "",
            server: data.account?.server || source.server
          });
          LiveTvGuide.attachSports(source, {
            epgUrl: data.epgUrl,
            channels,
            account: data.account
          });
        } catch (_) {
          if (!cached || cached.signature !== signature) sports.delete(source.id);
        }
      }
      if (epoch === sportsEpoch)
        LiveTvGuide.retainSports(sources.slice(1).map((source) => source.id));
    })().finally(() => {
      if (sportsLoad === job) sportsLoad = null;
    });
    sportsLoad = job;
    return job.promise;
  },

  sportsChannels({ includeHidden = false } = {}) {
    const sources = LiveTvSources.forSports();
    const active = sources[0];
    const activeData =
      loaded && loaded.sourceId === active?.id && loaded.signature === playlistSignature(active)
        ? loaded
        : null;
    const extra = sources.slice(1).map((source) => {
      const entry = sports.get(source.id);
      return entry?.signature === playlistSignature(source) ? entry : null;
    });
    const hiddenRevision = LiveTvChannelPrefs.revision();
    if (
      !sportsSnapshot ||
      sportsSnapshot.active !== activeData ||
      sportsSnapshot.sportsOnly !== isSportsOnly(active) ||
      sportsSnapshot.hiddenRevision !== hiddenRevision ||
      sportsSnapshot.extra.length !== extra.length ||
      extra.some((entry, i) => entry !== sportsSnapshot.extra[i])
    ) {
      const collections = extra.filter(Boolean).map((entry) => entry.channels);
      const base = activeData?.channels || [];
      const allChannels = collections.length ? base.concat(...collections) : base;
      const hasHidden = allChannels.some((channel) => this.isHidden(channel));
      const version = ++sportsVersion;
      sportsSnapshot = {
        active: activeData,
        sportsOnly: isSportsOnly(active),
        extra,
        hiddenRevision,
        all: { channels: allChannels, version },
        visible: {
          channels: hasHidden
            ? allChannels.filter((channel) => !this.isHidden(channel))
            : allChannels,
          version
        }
      };
    }
    return includeHidden ? sportsSnapshot.all : sportsSnapshot.visible;
  },

  isHidden(channel) {
    if (!channel) return false;
    return LiveTvChannelPrefs.isHidden(channel.sourceId || loaded?.sourceId, channel);
  },

  // Checks a playlist before it is saved.
  async verify(source) {
    if (source.type === "xtream") {
      let lastError;
      for (const server of xtreamServers(source)) {
        try {
          return await xtreamLogin({ ...source, server });
        } catch (error) {
          lastError = error;
        }
      }
      throw (
        lastError || new LiveTvRequestError("No Xtream server is configured.", { kind: "auth" })
      );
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
    sports.delete(sourceId);
    LiveTvGuide.removeSports(sourceId);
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
      const formats =
        (loaded?.sourceId === source.id
          ? loaded.account?.formats
          : sports.get(source.id)?.formats) || [];
      const order = formats.includes("m3u8") && !formats.includes("ts") ? ["m3u8"] : ["ts", "m3u8"];
      const winner =
        loaded?.sourceId === source.id ? loaded.account?.server : sports.get(source.id)?.server;
      const servers = xtreamServers(source, winner);
      servers.forEach((server) =>
        order.forEach((extension) => {
          candidates.push({
            extension,
            url: xtreamLiveUrl({ ...source, server }, channel.streamId, extension)
          });
        })
      );
    } else {
      candidates.push({ extension: "", url: channel.url });
    }
    if (!candidates.length) return null;
    const streamCandidates = candidates.map((candidate, index) => ({
      id: `livetv:${source.id}:${channel.id}${candidate.extension ? `:${candidate.extension}` : ""}${index >= 2 ? `:${index}` : ""}`,
      url: candidate.url,
      name: channel.name,
      title: channel.name,
      addonName: candidate.extension ? `Live · ${candidate.extension.toUpperCase()}` : "Live",
      behaviorHints: headers ? { proxyHeaders: { request: headers } } : {}
    }));
    return {
      ...(isLocked(source.id, channel)
        ? {
            lockedSourceId: source.id,
            lockedChannelId: channel.id,
            lockedChannel: {
              id: channel.id,
              ...(channel.originalId ? { originalId: channel.originalId } : {}),
              group: channel.group || ""
            }
          }
        : {}),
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

  archivePlaybackParams(source, channel, programme, { now = Date.now() } = {}) {
    if (!isCatchupAvailable(channel, programme, now)) return null;
    const live = this.playbackParams(source, channel);
    if (!live) return null;
    const serverTimezone =
      loaded?.sourceId === source.id ? loaded.account?.timezone : sports.get(source.id)?.timezone;
    const primary = buildCatchupUrl(
      live.streamUrl,
      channel.catchup,
      programme.start,
      programme.end,
      { now, preferHls: true, serverTimezone }
    );
    if (!/^https?:\/\//i.test(primary || "")) return null;
    const variants = catchupAlternatives(primary, {
      serverTimezone,
      airedMinutes: Math.floor((now - programme.start) / 60000)
    });
    const streamCandidates = [primary, ...variants].map((url, index) => ({
      ...live.streamCandidates[0],
      url,
      id: `${live.itemId}:archive:${programme.start}:${index}`,
      name: programme.title,
      title: programme.title,
      addonName: "Catch-up"
    }));
    return {
      ...live,
      streamUrl: primary,
      streamCandidates,
      itemId: `${live.itemId}:archive:${programme.start}`,
      itemType: "catchup",
      videoId: streamCandidates[0].id,
      playerTitle: programme.title,
      playerSubtitle: channel.name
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

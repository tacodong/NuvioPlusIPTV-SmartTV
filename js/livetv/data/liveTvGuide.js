// Programme guide for the Live TV grid.
// M3U playlists: the XMLTV link from the playlist (or the one saved with it),
// read in a stream and kept only for this playlist's channels, from 2 hours
// ago to 14 hours ahead. Xtream logins: the provider's short guide, fetched
// for the rows on screen and kept for 10 minutes.

import { createXmltvReader, normalizeGuideKey } from "./xmltvParser.js";
import { LiveTvRequestError, xtreamShortEpg } from "./xtreamClient.js";

const PAST_MS = 2 * 60 * 60 * 1000;
const AHEAD_MS = 14 * 60 * 60 * 1000;
const XMLTV_TIMEOUT_MS = 180000;
const XMLTV_REFRESH_MS = 6 * 60 * 60 * 1000;
const XTREAM_TTL_MS = 10 * 60 * 1000;
const XTREAM_LIMIT = 12;
const XTREAM_PARALLEL = 3;
const XTREAM_CACHE_LIMIT = 400;

let state = null; // { sourceId, kind, status, error, programmes, loadedAt, epgUrl }
const listeners = new Set();
let xtreamQueue = [];
let xtreamActive = 0;
let generation = 0;

function notify() {
  listeners.forEach((listener) => {
    try {
      listener(state);
    } catch (_) {
      // A screen that has gone away shouldn't stop the others.
    }
  });
}

export function guideKeyFor(channel) {
  if (!channel) return "";
  if (channel.streamId != null && channel.id && String(channel.id).indexOf("xt:") === 0) {
    return `xt:${channel.streamId}`;
  }
  const tvgId = String(channel.tvgId || "")
    .trim()
    .toLowerCase();
  return tvgId || `n:${normalizeGuideKey(channel.name)}`;
}

function wantedFor(channels) {
  const ids = new Set();
  const names = new Map();
  channels.forEach((channel) => {
    const key = guideKeyFor(channel);
    if (!key) return;
    if (key.indexOf("n:") !== 0) ids.add(key);
    const name = normalizeGuideKey(channel.name);
    if (name && !names.has(name)) names.set(name, key);
  });
  return { ids, names };
}

function gzipUrl(url) {
  return /\.gz(?:$|[?#])/i.test(url);
}

function guideCandidates(url) {
  if (gzipUrl(url) && typeof DecompressionStream !== "function") {
    // Older TVs can't unzip: most guide hosts also offer the plain .xml.
    return [url.replace(/\.gz(?=$|[?#])/i, ""), url];
  }
  return [url];
}

async function streamGuide(url, reader, isCurrent) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), XMLTV_TIMEOUT_MS);
  try {
    let response;
    try {
      response = await fetch(url, { signal: controller?.signal, credentials: "omit" });
    } catch (error) {
      throw new LiveTvRequestError(
        String(error?.name) === "AbortError"
          ? "The guide took too long to download."
          : "Couldn't reach the guide link.",
        { kind: String(error?.name) === "AbortError" ? "timeout" : "network" }
      );
    }
    if (!response.ok) {
      throw new LiveTvRequestError(
        `The guide link answered with an error (HTTP ${response.status}).`,
        {
          status: response.status,
          kind: "http"
        }
      );
    }
    let body = response.body || null;
    if (gzipUrl(url)) {
      if (!body || typeof DecompressionStream !== "function") {
        throw new LiveTvRequestError("This TV can't open zipped (.gz) guides.", { kind: "parse" });
      }
      body = body.pipeThrough(new DecompressionStream("gzip"));
    }
    if (body && typeof body.getReader === "function" && typeof TextDecoder === "function") {
      const decoder = new TextDecoder("utf-8");
      const chunks = body.getReader();
      for (;;) {
        const { done, value } = await chunks.read();
        if (!isCurrent()) {
          chunks.cancel().catch(() => {});
          return false;
        }
        if (done) break;
        reader.push(decoder.decode(value, { stream: true }));
      }
      reader.push(decoder.decode());
    } else {
      reader.push(await response.text());
    }
    return true;
  } finally {
    clearTimeout(timer);
  }
}

async function loadXmltv(run, url, channels) {
  const { ids, names } = wantedFor(channels);
  const now = Date.now();
  let lastError = null;
  for (const candidate of guideCandidates(url)) {
    const reader = createXmltvReader({
      wantedIds: ids,
      wantedNames: names,
      from: now - PAST_MS,
      to: now + AHEAD_MS
    });
    try {
      const finished = await streamGuide(candidate, reader, () => run === generation);
      if (!finished) return;
      const { programmes } = reader.finish();
      if (run !== generation) return;
      state = { ...state, status: "ready", error: "", programmes, loadedAt: Date.now() };
      notify();
      return;
    } catch (error) {
      lastError = error;
    }
  }
  if (run !== generation) return;
  state = {
    ...state,
    status: "error",
    error: String(lastError?.message || "Couldn't load the guide.")
  };
  notify();
}

function pumpXtream() {
  while (xtreamActive < XTREAM_PARALLEL && xtreamQueue.length) {
    const job = xtreamQueue.shift();
    if (!state || state.sourceId !== job.sourceId || job.run !== generation) continue;
    xtreamActive += 1;
    xtreamShortEpg(job.source, job.channel.streamId, XTREAM_LIMIT)
      .then(
        (listings) => listings,
        () => []
      )
      .then((listings) => {
        xtreamActive -= 1;
        if (state && job.run === generation) {
          state.programmes.set(job.key, listings);
          state.fetchedAt.set(job.key, Date.now());
          state.pending.delete(job.key);
          while (state.programmes.size > XTREAM_CACHE_LIMIT) {
            const oldest = state.programmes.keys().next().value;
            state.programmes.delete(oldest);
            state.fetchedAt.delete(oldest);
          }
          notify();
        }
        pumpXtream();
      });
  }
}

export const LiveTvGuide = {
  // Call after a playlist's channels load. Starts the guide download for M3U.
  attach(source, data, { force = false } = {}) {
    if (!source || !data) {
      this.forget();
      return;
    }
    const kind = source.type === "xtream" ? "xtream" : data.epgUrl ? "xmltv" : "none";
    const fresh =
      state &&
      state.sourceId === source.id &&
      state.kind === kind &&
      state.epgUrl === (data.epgUrl || "") &&
      (kind !== "xmltv" ||
        state.status === "loading" ||
        (state.status === "ready" && Date.now() - state.loadedAt < XMLTV_REFRESH_MS));
    if (fresh && !force) return;
    generation += 1;
    xtreamQueue = [];
    state = {
      sourceId: source.id,
      source,
      kind,
      epgUrl: data.epgUrl || "",
      status: kind === "xmltv" ? "loading" : kind === "xtream" ? "ready" : "none",
      error: "",
      programmes: new Map(),
      fetchedAt: new Map(),
      pending: new Set(),
      loadedAt: 0
    };
    notify();
    if (kind === "xmltv") void loadXmltv(generation, data.epgUrl, data.channels || []);
  },

  status() {
    return state ? { kind: state.kind, status: state.status, error: state.error } : null;
  },

  // Programmes for a channel: an array (empty when the guide has nothing),
  // or null while they are still on their way.
  programmesFor(channel) {
    if (!state || !channel) return [];
    const key = guideKeyFor(channel);
    const list = state.programmes.get(key);
    if (list) return list;
    if (state.kind === "xmltv" && state.status === "loading") return null;
    if (state.kind === "xtream" && state.pending.has(key)) return null;
    if (state.kind === "xtream") return null;
    return [];
  },

  // Asks the provider for the guide of these channels (Xtream only).
  request(channels) {
    if (!state || state.kind !== "xtream") return;
    const now = Date.now();
    let added = false;
    (channels || []).forEach((channel) => {
      if (!channel || channel.streamId == null) return;
      const key = guideKeyFor(channel);
      if (state.pending.has(key)) return;
      const fetched = state.fetchedAt.get(key);
      if (fetched && now - fetched < XTREAM_TTL_MS) return;
      state.pending.add(key);
      xtreamQueue.push({
        key,
        channel,
        source: state.source,
        sourceId: state.sourceId,
        run: generation
      });
      added = true;
    });
    if (added) pumpXtream();
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  forget() {
    generation += 1;
    xtreamQueue = [];
    state = null;
  }
};

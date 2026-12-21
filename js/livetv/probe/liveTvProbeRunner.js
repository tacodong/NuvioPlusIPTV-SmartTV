// Live TV hardware probe: measures, on a real TV, whether the app can reach an
// IPTV provider and the Live TV cloud, and how heavy a full guide is to read.
// Its answers decide where playlist and guide loading run in phase 1
// (docs/iptv/phase1-plan.md, step 1). It never shows or logs credentials.

import pako from "pako";
import { SessionStore } from "../../core/storage/sessionStore.js";
import { ServerConfigurationStore } from "../../data/local/serverConfigurationStore.js";
import { createTagCounter } from "./tagCounter.js";

export const LIVE_TV_CLOUD_URL = "https://livetv-cloud.nuvioplusiptv.workers.dev";
// Local test settings, never committed (see .gitignore). Format in
// docs/iptv/probe.md.
export const PROBE_CONFIG_PATH = "assets/livetv-probe.local.json";

const REQUEST_TIMEOUT_MS = 60000;
const GUIDE_TIMEOUT_MS = 180000;
const INFLATE_SLICE_BYTES = 64 * 1024;

function now() {
  return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
}

function heapBytes() {
  const memory = typeof performance !== "undefined" ? performance.memory : null;
  return memory && Number.isFinite(memory.usedJSHeapSize) ? memory.usedJSHeapSize : null;
}

function megabytes(bytes) {
  return bytes == null ? "n/a" : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function seconds(ms) {
  return `${(ms / 1000).toFixed(1)} s`;
}

function yieldToBrowser() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

function trimSlash(value) {
  return String(value || "")
    .trim()
    .replace(/\/+$/, "");
}

// The URL with login details replaced, safe to show on screen and in logs.
export function redactUrl(url, secrets = []) {
  let text = String(url || "");
  secrets
    .filter((secret) => secret && String(secret).length > 0)
    .forEach((secret) => {
      text = text.split(String(secret)).join("***");
      text = text.split(encodeURIComponent(String(secret))).join("***");
    });
  return text;
}

export function buildProbeTargets(config = {}) {
  const xtream = config.xtream || {};
  const server = trimSlash(xtream.server);
  const username = String(xtream.username || "");
  const password = String(xtream.password || "");
  const hasXtream = Boolean(server && username && password);
  const auth = hasXtream
    ? `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`
    : "";
  return {
    hasXtream,
    secrets: [username, password],
    headers: config.userAgent ? { "User-Agent": String(config.userAgent) } : {},
    login: hasXtream ? `${server}/player_api.php?${auth}` : "",
    liveCategories: hasXtream ? `${server}/player_api.php?${auth}&action=get_live_categories` : "",
    liveStreams: hasXtream ? `${server}/player_api.php?${auth}&action=get_live_streams` : "",
    m3u:
      String(config.m3uUrl || "").trim() ||
      (hasXtream ? `${server}/get.php?${auth}&type=m3u_plus&output=ts` : ""),
    guide: String(config.xmltvUrl || "").trim() || (hasXtream ? `${server}/xmltv.php?${auth}` : ""),
    liveUrl(streamId, extension) {
      if (!hasXtream || !streamId) {
        return "";
      }
      return `${server}/live/${encodeURIComponent(username)}/${encodeURIComponent(password)}/${encodeURIComponent(String(streamId))}.${extension}`;
    }
  };
}

function describeError(error) {
  const name = String(error?.name || "");
  const message = String(error?.message || error || "unknown error");
  if (name === "AbortError") {
    return { kind: "timeout", message: "timed out" };
  }
  if (name === "TypeError") {
    // Browsers report blocked cross-origin requests and network failures the
    // same way, as a TypeError with no status.
    return { kind: "network-or-cors", message };
  }
  return { kind: "error", message };
}

async function timedFetch(
  url,
  { headers = {}, responseType = "text", timeoutMs = REQUEST_TIMEOUT_MS } = {}
) {
  const started = now();
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers,
      signal: controller?.signal,
      credentials: "omit"
    });
    let body = null;
    let bytes = 0;
    if (responseType === "arraybuffer") {
      body = await response.arrayBuffer();
      bytes = body.byteLength;
    } else {
      body = await response.text();
      bytes = body.length;
    }
    return { ok: response.ok, status: response.status, ms: now() - started, bytes, body };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      ms: now() - started,
      bytes: 0,
      body: null,
      error: describeError(error)
    };
  } finally {
    clearTimeout(timer);
  }
}

function timedXhr(url, { headers = {}, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const started = now();
  return new Promise((resolve) => {
    let request;
    try {
      request = new XMLHttpRequest();
      request.open("GET", url, true);
      request.timeout = timeoutMs;
      Object.keys(headers).forEach((name) => {
        try {
          request.setRequestHeader(name, headers[name]);
        } catch (_) {
          // Browsers refuse some headers (User-Agent on most engines).
        }
      });
    } catch (error) {
      resolve({ ok: false, status: 0, ms: now() - started, bytes: 0, error: describeError(error) });
      return;
    }
    request.onload = () =>
      resolve({
        ok: request.status >= 200 && request.status < 300,
        status: request.status,
        ms: now() - started,
        bytes: String(request.responseText || "").length
      });
    request.onerror = () =>
      resolve({
        ok: false,
        status: request.status || 0,
        ms: now() - started,
        bytes: 0,
        error: { kind: "network-or-cors", message: "XMLHttpRequest failed" }
      });
    request.ontimeout = () =>
      resolve({
        ok: false,
        status: 0,
        ms: now() - started,
        bytes: 0,
        error: { kind: "timeout", message: "timed out" }
      });
    request.send();
  });
}

function resultLine(test, label, outcome, detail) {
  return { test, label, ok: Boolean(outcome?.ok), detail };
}

function fetchDetail(outcome) {
  if (outcome.error) {
    return `failed after ${seconds(outcome.ms)}: ${outcome.error.kind} (${outcome.error.message})`;
  }
  return `HTTP ${outcome.status}, ${megabytes(outcome.bytes)} in ${seconds(outcome.ms)}`;
}

export async function loadProbeConfig() {
  const outcome = await timedFetch(PROBE_CONFIG_PATH, { timeoutMs: 5000 });
  if (!outcome.ok || !outcome.body) {
    return { config: null, error: `No ${PROBE_CONFIG_PATH} in this build` };
  }
  try {
    return { config: JSON.parse(outcome.body), error: null };
  } catch (_) {
    return { config: null, error: `${PROBE_CONFIG_PATH} is not valid JSON` };
  }
}

// Test 1: can the app reach the provider directly?
export async function runProviderTests(config, report) {
  const targets = buildProbeTargets(config);
  const results = [];
  const push = (line) => {
    results.push(line);
    report?.(line);
  };
  if (!targets.hasXtream && !targets.m3u) {
    push({
      test: "provider",
      label: "Settings",
      ok: false,
      detail: "No Xtream login or M3U URL in the probe settings"
    });
    return { results, firstStreamId: null };
  }

  let firstStreamId = config.liveStreamId ? String(config.liveStreamId) : null;
  if (targets.hasXtream) {
    const loginFetch = await timedFetch(targets.login, { headers: targets.headers });
    let loginDetail = fetchDetail(loginFetch);
    if (loginFetch.ok) {
      try {
        const info = JSON.parse(loginFetch.body);
        const status = info?.user_info?.status || "unknown";
        const formats = Array.isArray(info?.user_info?.allowed_output_formats)
          ? info.user_info.allowed_output_formats.join("/")
          : "n/a";
        loginDetail += `, account ${status}, formats ${formats}, server time zone ${info?.server_info?.timezone || "n/a"}`;
      } catch (_) {
        loginDetail += ", reply is not JSON";
      }
    }
    push(resultLine("provider", "Xtream login (fetch)", loginFetch, loginDetail));

    const loginXhr = await timedXhr(targets.login, { headers: targets.headers });
    push(resultLine("provider", "Xtream login (XMLHttpRequest)", loginXhr, fetchDetail(loginXhr)));

    const categories = await timedFetch(targets.liveCategories, { headers: targets.headers });
    let categoriesDetail = fetchDetail(categories);
    if (categories.ok) {
      try {
        categoriesDetail += `, ${JSON.parse(categories.body).length} groups`;
      } catch (_) {
        categoriesDetail += ", reply is not JSON";
      }
    }
    push(resultLine("provider", "Live groups", categories, categoriesDetail));

    const heapBefore = heapBytes();
    const streams = await timedFetch(targets.liveStreams, { headers: targets.headers });
    let streamsDetail = fetchDetail(streams);
    if (streams.ok) {
      const parseStarted = now();
      try {
        const list = JSON.parse(streams.body);
        const count = Array.isArray(list) ? list.length : Object.keys(list || {}).length;
        const first = Array.isArray(list) ? list[0] : null;
        if (!firstStreamId && first?.stream_id != null) {
          firstStreamId = String(first.stream_id);
        }
        streamsDetail += `, ${count} channels, JSON parse ${seconds(now() - parseStarted)}, heap ${megabytes(heapBefore)} → ${megabytes(heapBytes())}`;
      } catch (_) {
        streamsDetail += ", reply is not JSON";
      }
    }
    streams.body = null;
    push(resultLine("provider", "Live channel list", streams, streamsDetail));
  }

  if (targets.m3u) {
    const m3u = await timedFetch(targets.m3u, {
      headers: targets.headers,
      responseType: "arraybuffer",
      timeoutMs: GUIDE_TIMEOUT_MS
    });
    let m3uDetail = fetchDetail(m3u);
    if (m3u.ok && m3u.body) {
      const counter = createTagCounter(["#EXTINF"]);
      counter.push(new Uint8Array(m3u.body));
      m3uDetail += `, ${counter.counts["#EXTINF"]} entries`;
    }
    m3u.body = null;
    push(resultLine("provider", "M3U playlist", m3u, m3uDetail));
  }

  return { results, firstStreamId };
}

// Test 3: download a full guide and read it in chunks, keeping only counts.
export async function runGuideTest(config, report) {
  const targets = buildProbeTargets(config);
  if (!targets.guide) {
    const line = {
      test: "guide",
      label: "Guide",
      ok: false,
      detail: "No guide URL or Xtream login in the probe settings"
    };
    report?.(line);
    return [line];
  }
  const heapStart = heapBytes();
  let heapPeak = heapStart;
  const sampleHeap = () => {
    const value = heapBytes();
    if (value != null && (heapPeak == null || value > heapPeak)) {
      heapPeak = value;
    }
  };

  const download = await timedFetch(targets.guide, {
    headers: targets.headers,
    responseType: "arraybuffer",
    timeoutMs: GUIDE_TIMEOUT_MS
  });
  sampleHeap();
  if (!download.ok || !download.body) {
    const line = resultLine("guide", "Guide download", download, fetchDetail(download));
    report?.(line);
    return [line];
  }
  const downloadLine = resultLine("guide", "Guide download", download, fetchDetail(download));
  report?.(downloadLine);

  const bytes = new Uint8Array(download.body);
  download.body = null;
  const gzipped = bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  const counter = createTagCounter(["<channel", "<programme"]);
  const started = now();
  let readError = null;
  let slices = 0;
  try {
    if (gzipped) {
      const inflator = new pako.Inflate();
      inflator.onData = (chunk) => counter.push(chunk);
      for (let offset = 0; offset < bytes.length; offset += INFLATE_SLICE_BYTES) {
        const end = Math.min(bytes.length, offset + INFLATE_SLICE_BYTES);
        inflator.push(bytes.subarray(offset, end), end >= bytes.length);
        if (inflator.err) {
          throw new Error(inflator.msg || `inflate error ${inflator.err}`);
        }
        slices += 1;
        if (slices % 8 === 0) {
          sampleHeap();
          await yieldToBrowser();
        }
      }
    } else {
      for (let offset = 0; offset < bytes.length; offset += INFLATE_SLICE_BYTES) {
        counter.push(bytes.subarray(offset, Math.min(bytes.length, offset + INFLATE_SLICE_BYTES)));
        slices += 1;
        if (slices % 8 === 0) {
          sampleHeap();
          await yieldToBrowser();
        }
      }
    }
  } catch (error) {
    readError = describeError(error);
  }
  sampleHeap();
  const counts = counter.counts;
  const readLine = {
    test: "guide",
    label: "Guide read",
    ok: !readError,
    detail: readError
      ? `failed after ${seconds(now() - started)}: ${readError.message}`
      : `${gzipped ? "gzip, " : ""}${megabytes(counter.totalBytes)} of XML in ${seconds(now() - started)}, ` +
        `${counts["<channel"]} channels, ${counts["<programme"]} programmes, ` +
        `heap ${megabytes(heapStart)} → peak ${megabytes(heapPeak)}`
  };
  report?.(readLine);
  return [downloadLine, readLine];
}

function publishableKey() {
  return String(ServerConfigurationStore.getActive?.()?.publishableKey || "").trim();
}

// Test 4: can the app read the Live TV cloud setup with the Nuvio session?
// Shows only counts and the revision, never the setup itself.
export async function runCloudTest(report) {
  const token = SessionStore.accessToken;
  if (!token) {
    const line = {
      test: "cloud",
      label: "Live TV cloud",
      ok: false,
      detail: "Not signed in to a Nuvio account"
    };
    report?.(line);
    return [line];
  }
  const headers = { Authorization: `Bearer ${token}` };
  const key = publishableKey();
  if (key) {
    headers.apikey = key;
  }
  const outcome = await timedFetch(`${LIVE_TV_CLOUD_URL}/v1/setup`, { headers, timeoutMs: 20000 });
  let detail = fetchDetail(outcome);
  if (outcome.status === 200) {
    try {
      const payload = JSON.parse(outcome.body);
      const data = payload?.data || {};
      let playlists = "n/a";
      try {
        playlists = JSON.parse(data.playlists?.v || "[]").length;
      } catch (_) {
        // Leave "n/a".
      }
      detail += `, revision ${payload?.revision}, ${Object.keys(data).length} settings, ${playlists} playlists`;
    } catch (_) {
      detail += ", reply is not JSON";
    }
  } else if (outcome.status === 404) {
    detail += " (reached the service; this account has no Live TV setup saved)";
  }
  outcome.body = null;
  const line = resultLine(
    "cloud",
    "Live TV cloud /v1/setup",
    { ok: outcome.status === 200 || outcome.status === 404 },
    detail
  );
  report?.(line);
  return [line];
}

// Test 2: the player route parameters for an Xtream live channel.
export function buildLivePlaybackParams(config, streamId, extension) {
  const targets = buildProbeTargets(config);
  const url = targets.liveUrl(streamId, extension);
  if (!url) {
    return null;
  }
  const title = `Probe channel ${streamId} (.${extension})`;
  const candidate = {
    id: `livetv-probe:${streamId}:${extension}`,
    url,
    name: title,
    title,
    addonName: "Live TV probe",
    behaviorHints: config.userAgent
      ? { proxyHeaders: { request: { "User-Agent": String(config.userAgent) } } }
      : {}
  };
  return {
    streamUrl: url,
    itemId: `livetv-probe:${streamId}`,
    itemType: "channel",
    videoId: candidate.id,
    playerTitle: title,
    playerSubtitle: "Live TV probe",
    startFromBeginning: true,
    returnToStreamOnBack: false,
    streamCandidates: [candidate]
  };
}

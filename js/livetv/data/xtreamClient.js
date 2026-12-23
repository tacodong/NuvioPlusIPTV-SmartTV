// Xtream Codes API client for Live TV: login, live categories and channels,
// stream links and the short programme guide (now / next).
// Logins never appear in errors or logs.

const REQUEST_TIMEOUT_MS = 45000;

export function normalizeServer(input) {
  let server = String(input || "").trim();
  if (!server) return "";
  if (!/^https?:\/\//i.test(server)) server = `http://${server}`;
  server = server.replace(/[?#].*$/, "");
  server = server.replace(/\/(player_api|get|xmltv|panel_api)\.php$/i, "");
  return server.replace(/\/+$/, "");
}

export function xtreamServers(source, preferred) {
  return Array.from(
    new Set(
      [
        preferred,
        source.server,
        ...(Array.isArray(source.xtreamBackupHosts) ? source.xtreamBackupHosts : [])
      ]
        .map(normalizeServer)
        .filter(Boolean)
    )
  );
}

// An Xtream "get.php?username=…&password=…" playlist link carries the login:
// use the API instead, which gives categories and the guide.
export function xtreamFromPlaylistUrl(url) {
  const text = String(url || "").trim();
  const match = text.match(/^(https?:\/\/[^?#]+?)\/get\.php\?([^#]*)$/i);
  if (!match) return null;
  const params = {};
  match[2].split("&").forEach((pair) => {
    const index = pair.indexOf("=");
    if (index <= 0) return;
    try {
      params[decodeURIComponent(pair.slice(0, index))] = decodeURIComponent(
        pair.slice(index + 1).replace(/\+/g, " ")
      );
    } catch (_) {
      // Ignore a malformed parameter.
    }
  });
  if (!params.username || !params.password) return null;
  return {
    server: normalizeServer(match[1]),
    username: params.username,
    password: params.password
  };
}

function apiUrl(source, action, extra = "") {
  const auth = `username=${encodeURIComponent(source.username)}&password=${encodeURIComponent(source.password)}`;
  return `${normalizeServer(source.server)}/player_api.php?${auth}${action ? `&action=${action}` : ""}${extra}`;
}

export class LiveTvRequestError extends Error {
  constructor(message, { status = 0, kind = "error" } = {}) {
    super(message);
    this.name = "LiveTvRequestError";
    this.status = status;
    this.kind = kind;
  }
}

export async function fetchText(url, { headers = {}, timeoutMs = REQUEST_TIMEOUT_MS } = {}) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(url, { headers, signal: controller?.signal, credentials: "omit" });
  } catch (error) {
    clearTimeout(timer);
    if (String(error?.name) === "AbortError") {
      throw new LiveTvRequestError("The provider took too long to answer.", { kind: "timeout" });
    }
    throw new LiveTvRequestError("Couldn't reach the provider. Check the address.", {
      kind: "network"
    });
  }
  try {
    const text = await response.text();
    if (!response.ok) {
      throw new LiveTvRequestError(
        `The provider answered with an error (HTTP ${response.status}).`,
        {
          status: response.status,
          kind: "http"
        }
      );
    }
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJson(url, options) {
  const text = await fetchText(url, options);
  try {
    return JSON.parse(text);
  } catch (_) {
    throw new LiveTvRequestError("The provider's answer wasn't valid Xtream data.", {
      kind: "parse"
    });
  }
}

function headersFor(source) {
  return source.userAgent ? { "User-Agent": String(source.userAgent) } : {};
}

export async function xtreamLogin(source) {
  const info = await fetchJson(apiUrl(source, ""), { headers: headersFor(source) });
  const user = info?.user_info;
  if (!user || Number(user.auth) !== 1) {
    throw new LiveTvRequestError("The provider didn't accept that username and password.", {
      kind: "auth"
    });
  }
  const status = String(user.status || "");
  if (status && status.toLowerCase() !== "active") {
    throw new LiveTvRequestError(`The provider says this account is ${status.toLowerCase()}.`, {
      kind: "auth"
    });
  }
  const formats = Array.isArray(user.allowed_output_formats)
    ? user.allowed_output_formats.map((format) => String(format).toLowerCase())
    : [];
  return {
    formats,
    expiresAt: user.exp_date ? Number(user.exp_date) * 1000 : null,
    maxConnections: Number(user.max_connections) || null,
    timezone: info?.server_info?.timezone || ""
  };
}

export async function xtreamLoadLive(source) {
  const headers = headersFor(source);
  const [categories, streams] = await Promise.all([
    fetchJson(apiUrl(source, "get_live_categories"), { headers }),
    fetchJson(apiUrl(source, "get_live_streams"), { headers, timeoutMs: 120000 })
  ]);
  const categoryNames = new Map();
  const categoryOrder = [];
  (Array.isArray(categories) ? categories : []).forEach((category) => {
    const id = String(category?.category_id ?? "");
    if (!id) return;
    categoryNames.set(id, String(category.category_name || "").trim());
    categoryOrder.push(String(category.category_name || "").trim());
  });
  const channels = [];
  (Array.isArray(streams) ? streams : []).forEach((stream) => {
    const streamId = stream?.stream_id;
    if (streamId == null) return;
    const channel = {
      id: `xt:${streamId}`,
      streamId: String(streamId),
      name: String(stream.name || "").trim() || `Channel ${streamId}`,
      group: categoryNames.get(String(stream.category_id ?? "")) || ""
    };
    if (stream.stream_icon) channel.logo = String(stream.stream_icon);
    if (stream.epg_channel_id) channel.tvgId = String(stream.epg_channel_id);
    if (stream.num != null && stream.num !== "") channel.number = String(stream.num);
    if (Number(stream.tv_archive) === 1) {
      channel.catchup = { type: "xtream", days: Number(stream.tv_archive_duration) || 0 };
    }
    channels.push(channel);
  });
  return { channels, groupOrder: categoryOrder };
}

export function xtreamLiveUrl(source, streamId, extension = "ts") {
  return `${normalizeServer(source.server)}/live/${encodeURIComponent(source.username)}/${encodeURIComponent(
    source.password
  )}/${encodeURIComponent(String(streamId))}.${extension}`;
}

// Most providers send guide titles and descriptions in base64, some send
// plain text. Plain words can also be valid base64 ("Business"), so text is
// only decoded when it is strict base64 and comes out as readable UTF-8.
const BASE64_TEXT = /^[A-Za-z0-9+/]+={0,2}$/;
// eslint-disable-next-line no-control-regex
const UNREADABLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFD]/;

export function decodeBase64Text(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (text.length % 4 !== 0 || !BASE64_TEXT.test(text)) return text;
  try {
    const decoded = decodeURIComponent(escape(atob(text)));
    return decoded && !UNREADABLE.test(decoded) ? decoded : text;
  } catch (_) {
    return text;
  }
}

function epgTime(entry, timestampKey, textKey) {
  const stamp = Number(entry?.[timestampKey]);
  if (Number.isFinite(stamp) && stamp > 0) return stamp * 1000;
  const parsed = Date.parse(String(entry?.[textKey] || "").replace(" ", "T"));
  return Number.isFinite(parsed) ? parsed : null;
}

// Now and next for one channel, from the provider's short guide.
export async function xtreamShortEpg(source, streamId, limit = 4) {
  const data = await fetchJson(
    apiUrl(source, "get_short_epg", `&stream_id=${encodeURIComponent(streamId)}&limit=${limit}`),
    {
      headers: headersFor(source),
      timeoutMs: 15000
    }
  );
  return parseListings(data);
}

export async function xtreamArchiveEpg(source, streamId) {
  const data = await fetchJson(
    apiUrl(source, "get_simple_data_table", `&stream_id=${encodeURIComponent(streamId)}`),
    { headers: headersFor(source), timeoutMs: 20000 }
  );
  return parseListings(data);
}

function parseListings(data) {
  const listings = Array.isArray(data?.epg_listings) ? data.epg_listings : [];
  return listings
    .map((entry) => ({
      title: decodeBase64Text(entry.title),
      description: decodeBase64Text(entry.description),
      start: epgTime(entry, "start_timestamp", "start"),
      end: epgTime(entry, "stop_timestamp", "end")
    }))
    .filter((entry) => entry.title && entry.start && entry.end)
    .sort((a, b) => a.start - b.start);
}

// Live TV (fork): Setup Sync for the TV app's playlists.
//
// The phone, TV and desktop apps keep one saved Live TV setup per Nuvio account
// (the /v1/setup service). Until homelessbrian's livetv-cloud accepts this
// app, it talks to the Desktop fork's stand-in (sync-standin/), which speaks
// the same protocol; LIVETV_SYNC_URL names it, and sync is off when it's blank.
//
// The saved setup is Android's preference export: { key: { t, v } }. This app
// only reads and writes the "playlists" entry (a JSON list, Android's field
// names) and leaves every other key, and any playlist kind it can't play
// (Stalker, add-on lists), exactly as it found them. Playlists are combined
// one by one against what this TV and the saved copy agreed on last time, so
// an add or removal on either side carries over, and nothing is overwritten
// blindly: a save names the revision it was based on, and the service refuses
// an out-of-date one.

const PLAYLISTS_KEY = "playlists";

const trim = (value) => String(value ?? "").trim();
const lower = (value) => trim(value).toLowerCase();

function normalizeServer(value) {
  return lower(value)
    .replace(/\/+$/, "")
    .replace(/^(https?:\/\/[^/:]+):(80|443)$/, "$1");
}

// The playlist list inside a saved setup (raw Android objects), or [].
export function readCloudPlaylists(data) {
  const entry = data && typeof data === "object" ? data[PLAYLISTS_KEY] : null;
  if (!entry || typeof entry !== "object") return [];
  try {
    const list = typeof entry.v === "string" ? JSON.parse(entry.v) : entry.v;
    return Array.isArray(list) ? list.filter((item) => item && typeof item === "object") : [];
  } catch (_) {
    return [];
  }
}

export function withCloudPlaylists(data, list) {
  return {
    ...(data && typeof data === "object" ? data : {}),
    [PLAYLISTS_KEY]: { t: "str", v: JSON.stringify(list) }
  };
}

function cloudKind(raw) {
  const kind = lower(raw.sourceType || raw.providerKind);
  if (kind === "stalker" || raw.stalkerConfig || raw.stalker) return "";
  if (kind === "xtream" || (!kind && trim(raw.xtreamServer))) return "xtream";
  if (kind === "m3u" || (!kind && !trim(raw.xtreamServer))) return trim(raw.url) ? "m3u" : "";
  return "";
}

// A saved playlist as this app's source, or null for kinds it can't play.
export function toTvSource(raw) {
  if (!raw || !trim(raw.id) || raw.enabled === false || raw.importLive === false) return null;
  const kind = cloudKind(raw);
  const common = { id: trim(raw.id), name: trim(raw.name), userAgent: trim(raw.userAgent) };
  if (kind === "xtream") {
    return {
      ...common,
      type: "xtream",
      server: trim(raw.xtreamServer),
      username: trim(raw.xtreamUsername),
      password: String(raw.xtreamPassword ?? "")
    };
  }
  if (kind === "m3u") return { ...common, type: "m3u", url: trim(raw.url) };
  return null;
}

// This app's source in Android's shape, on top of the saved entry when there
// is one, so fields only the other apps use are kept.
export function toCloudPlaylist(source, existing = null) {
  const xtream = source.type === "xtream";
  const base = existing || {
    enabled: true,
    fallbackUserAgent: "",
    useEmbeddedEpg: true,
    linkServer: "",
    linkUsername: "",
    linkPassword: "",
    vodInPlaylist: false,
    vodSwitchSet: false,
    lastUpdatedMs: 0,
    lastError: "",
    channelCount: 0,
    importVod: false,
    importLive: true,
    streamFormat: "auto",
    serverTimezone: "",
    catchupTimezone: "",
    catchupNoHlsSince: 0,
    logoSource: "playlist",
    guideShiftMinutes: 0,
    catchupShiftMinutes: 0
  };
  return {
    ...base,
    id: source.id,
    name: trim(source.name) || (xtream ? "Xtream" : "Playlist"),
    sourceType: xtream ? "xtream" : "m3u",
    url: xtream ? trim(existing?.url) : trim(source.url),
    userAgent: trim(source.userAgent),
    xtreamServer: xtream ? trim(source.server) : "",
    xtreamUsername: xtream ? trim(source.username) : "",
    xtreamPassword: xtream ? String(source.password ?? "") : ""
  };
}

// What a playlist is, for telling the same one apart across devices.
export function sourceIdentity(source) {
  if (!source) return "";
  if (source.type === "xtream") {
    return `x|${normalizeServer(source.server)}|${lower(source.username)}`;
  }
  return `m|${trim(source.url)}`;
}

// Fingerprint of everything this app syncs about a playlist.
export function sourceFingerprint(source) {
  if (!source) return "";
  return JSON.stringify([
    source.type,
    trim(source.name),
    trim(source.userAgent),
    source.type === "xtream" ? normalizeServer(source.server) : trim(source.url),
    source.type === "xtream" ? trim(source.username) : "",
    source.type === "xtream" ? String(source.password ?? "") : ""
  ]);
}

function tvFields(source) {
  const { id, type, name, userAgent, server, username, password, url } = source;
  return type === "xtream"
    ? { id, type, name, userAgent, server, username, password }
    : { id, type, name, userAgent, url };
}

/**
 * Combines this TV's playlists with the saved copy.
 *  base:   { [id]: fingerprint } agreed last time, or null before the first sync
 *  local:  this TV's sources
 *  remote: the saved copy's raw playlist list
 * Returns { local, remote, base, localChanged, remoteChanged, renamed }:
 * renamed maps a local id to the saved copy's id for the same playlist.
 */
export function mergePlaylists({ base, local, remote }) {
  const localList = Array.isArray(local) ? local : [];
  const remoteRaw = Array.isArray(remote) ? remote : [];
  const renamed = {};

  // The first time, the same playlist on both sides is one playlist: use the
  // saved copy's id for it here.
  let locals = localList.map((source) => ({ ...source }));
  const remoteSources = new Map();
  remoteRaw.forEach((raw) => {
    const source = toTvSource(raw);
    if (source) remoteSources.set(source.id, source);
  });
  if (!base) {
    const byIdentity = new Map();
    remoteSources.forEach((source) => byIdentity.set(sourceIdentity(source), source.id));
    locals = locals.map((source) => {
      if (remoteSources.has(source.id)) return source;
      const match = byIdentity.get(sourceIdentity(source));
      if (!match || locals.some((other) => other.id === match)) return source;
      renamed[source.id] = match;
      return { ...source, id: match };
    });
  }

  const previous = base || {};
  const localById = new Map(locals.map((source) => [source.id, source]));
  const nextLocal = [];
  const remoteOut = new Map(remoteRaw.map((raw) => [trim(raw.id), raw]));
  const removeRemote = new Set();
  const addRemote = [];
  let localChanged = Object.keys(renamed).length > 0;
  let remoteChanged = false;

  locals.forEach((source) => {
    const theirs = remoteSources.get(source.id);
    const known = Object.prototype.hasOwnProperty.call(previous, source.id);
    if (!theirs) {
      if (known && base) {
        // Removed on another device.
        localChanged = true;
        return;
      }
      if (remoteOut.has(source.id)) {
        // Saved as a kind or state this app doesn't show (turned off, say):
        // keep it saved as it is and leave it out here.
        localChanged = true;
        return;
      }
      addRemote.push(toCloudPlaylist(source));
      remoteChanged = true;
      nextLocal.push(source);
      return;
    }
    const mine = sourceFingerprint(source);
    const saved = sourceFingerprint(theirs);
    if (mine === saved) {
      nextLocal.push(source);
      return;
    }
    if (base && previous[source.id] === saved) {
      // Changed here only: save this TV's version.
      remoteOut.set(source.id, toCloudPlaylist(source, remoteOut.get(source.id)));
      remoteChanged = true;
      nextLocal.push(source);
      return;
    }
    // Changed there, or on both sides: the saved copy wins.
    nextLocal.push({ ...source, ...tvFields(theirs) });
    localChanged = true;
  });

  remoteSources.forEach((theirs, id) => {
    if (localById.has(id)) return;
    if (base && Object.prototype.hasOwnProperty.call(previous, id)) {
      // Removed on this TV.
      removeRemote.add(id);
      remoteChanged = true;
      return;
    }
    nextLocal.push({ ...theirs, addedAt: Date.now() });
    localChanged = true;
  });

  const nextRemote = remoteRaw
    .filter((raw) => !removeRemote.has(trim(raw.id)))
    .map((raw) => remoteOut.get(trim(raw.id)) || raw)
    .concat(addRemote);

  const nextBase = {};
  nextLocal.forEach((source) => {
    nextBase[source.id] = sourceFingerprint(source);
  });
  return {
    local: nextLocal,
    remote: nextRemote,
    base: nextBase,
    localChanged,
    remoteChanged,
    renamed
  };
}

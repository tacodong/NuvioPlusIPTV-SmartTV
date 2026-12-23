// Saved Live TV playlists (Xtream logins and M3U links) on this TV.
// Stored on the device; Setup Sync (../sync) shares them with the account's
// other devices when it's set up.

import { LocalStore } from "../../core/storage/localStore.js";

const SOURCES_KEY = "nuvioIptv.liveTvSources.v1";
const ACTIVE_KEY = "nuvioIptv.liveTvActiveSource.v1";

function readAll() {
  const value = LocalStore.get(SOURCES_KEY, []);
  return Array.isArray(value) ? value.filter((source) => source && source.id && source.type) : [];
}

const changeListeners = new Set();

function changed(detail = {}) {
  changeListeners.forEach((listener) => {
    try {
      listener(detail);
    } catch (_) {
      // A listener's own problem.
    }
  });
}

function newId() {
  return `src-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

export function sourceLabel(source) {
  if (!source) return "";
  if (source.name) return source.name;
  try {
    const host = String(source.type === "xtream" ? source.server : source.url).replace(
      /^https?:\/\//i,
      ""
    );
    return host.split(/[/?#]/)[0] || "Playlist";
  } catch (_) {
    return "Playlist";
  }
}

export function isSportsOnly(sourceOrChannel) {
  return sourceOrChannel?.sportsOnly === true;
}

function activeFrom(sources) {
  const activeId = LocalStore.get(ACTIVE_KEY, "");
  const normal = sources.filter((source) => !isSportsOnly(source));
  const eligible = normal.length ? normal : sources;
  return eligible.find((source) => source.id === activeId) || eligible[0] || null;
}

export const LiveTvSources = {
  list() {
    return readAll();
  },

  get(id) {
    return readAll().find((source) => source.id === id) || null;
  },

  getActive() {
    return activeFrom(readAll());
  },

  forSports() {
    const sources = readAll();
    const active = activeFrom(sources);
    const result = active ? [active] : [];
    const seen = new Set(result.map((source) => source.id));
    sources.forEach((source) => {
      if (isSportsOnly(source) && !seen.has(source.id)) {
        result.push(source);
        seen.add(source.id);
      }
    });
    return result;
  },

  setActive(id) {
    LocalStore.set(ACTIVE_KEY, String(id || ""));
  },

  add(source) {
    const saved = { ...source, id: newId(), addedAt: Date.now() };
    const sources = readAll();
    sources.push(saved);
    LocalStore.set(SOURCES_KEY, sources);
    if (!isSportsOnly(saved)) this.setActive(saved.id);
    changed();
    return saved;
  },

  update(id, fields) {
    const sources = readAll();
    const index = sources.findIndex((source) => source.id === id);
    if (index < 0) return null;
    const saved = { ...sources[index], ...fields, id };
    sources[index] = saved;
    LocalStore.set(SOURCES_KEY, sources);
    changed();
    return saved;
  },

  remove(id) {
    const sources = readAll().filter((source) => source.id !== id);
    LocalStore.set(SOURCES_KEY, sources);
    if (LocalStore.get(ACTIVE_KEY, "") === id) {
      this.setActive(sources[0]?.id || "");
    }
    changed();
  },

  // The whole list at once (Setup Sync).
  replaceAll(sources, { fromSync = false } = {}) {
    LocalStore.set(
      SOURCES_KEY,
      (Array.isArray(sources) ? sources : []).filter((source) => source && source.id && source.type)
    );
    changed({ fromSync });
  },

  onChange(listener) {
    changeListeners.add(listener);
    return () => changeListeners.delete(listener);
  }
};

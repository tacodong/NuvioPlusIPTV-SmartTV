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

export const LiveTvSources = {
  list() {
    return readAll();
  },

  get(id) {
    return readAll().find((source) => source.id === id) || null;
  },

  getActive() {
    const sources = readAll();
    const activeId = LocalStore.get(ACTIVE_KEY, "");
    return sources.find((source) => source.id === activeId) || sources[0] || null;
  },

  setActive(id) {
    LocalStore.set(ACTIVE_KEY, String(id || ""));
  },

  add(source) {
    const saved = { ...source, id: newId(), addedAt: Date.now() };
    const sources = readAll();
    sources.push(saved);
    LocalStore.set(SOURCES_KEY, sources);
    this.setActive(saved.id);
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

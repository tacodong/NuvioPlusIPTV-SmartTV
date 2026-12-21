// Saved Live TV playlists (Xtream logins and M3U links) on this TV.
// Stored only on the device, like the rest of the app's settings.

import { LocalStore } from "../../core/storage/localStore.js";

const SOURCES_KEY = "nuvioIptv.liveTvSources.v1";
const ACTIVE_KEY = "nuvioIptv.liveTvActiveSource.v1";

function readAll() {
  const value = LocalStore.get(SOURCES_KEY, []);
  return Array.isArray(value) ? value.filter((source) => source && source.id && source.type) : [];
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
    return saved;
  },

  remove(id) {
    const sources = readAll().filter((source) => source.id !== id);
    LocalStore.set(SOURCES_KEY, sources);
    if (LocalStore.get(ACTIVE_KEY, "") === id) {
      this.setActive(sources[0]?.id || "");
    }
  }
};

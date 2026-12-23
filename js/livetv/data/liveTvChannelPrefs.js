// Local channel and category preferences, keyed separately for each playlist.
import { LocalStore } from "../../core/storage/localStore.js";

const KEY = "nuvioIptv.liveTvChannelPrefs.v1";
let cached;
let revision = -1;
const listeners = new Set();

function read() {
  const next = LocalStore.revision(KEY);
  if (revision !== next || !cached) {
    cached = LocalStore.get(KEY, {});
    revision = next;
  }
  return cached;
}

export const LiveTvChannelPrefs = {
  revision() {
    return LocalStore.revision(KEY);
  },
  get(sourceId, kind, id) {
    return read()[sourceId]?.[kind]?.[id] || {};
  },
  update(sourceId, kind, id, change) {
    const all = read();
    const source = all[sourceId] || {};
    const entries = source[kind] || {};
    LocalStore.set(KEY, {
      ...all,
      [sourceId]: { ...source, [kind]: { ...entries, [id]: { ...entries[id], ...change } } }
    });
    listeners.forEach((listener) => {
      try {
        listener({ sourceId, kind, id });
      } catch (_) {
        /* Other screens still hear about it. */
      }
    });
  },
  isFavorite(sourceId, channel) {
    return Boolean(
      channel && this.get(sourceId, "channels", channel.originalId || channel.id).favorite
    );
  },
  setFavorite(sourceId, channel, on) {
    if (!sourceId || !channel || this.isFavorite(sourceId, channel) === Boolean(on)) return;
    this.update(sourceId, "channels", channel.originalId || channel.id, { favorite: Boolean(on) });
  },
  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  isHidden(sourceId, channel) {
    return (
      this.get(sourceId, "channels", channel.originalId || channel.id).hidden === true ||
      this.get(sourceId, "groups", channel.group || "Other").hidden === true
    );
  }
};

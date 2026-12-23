// Live TV on Home (Nuvio + IPTV): the Live TV and Sports rows you added to
// Home, kept per profile on this TV (Android: HomeSavedRows.kt). Where a row
// sits and whether it is turned off live with the other Home catalogs, under
// the row's "livetv_" key.

import { createProfileScopedStore } from "../../data/local/profileScopedStore.js";
import { HomeCatalogStore } from "../../data/local/homeCatalogStore.js";
import { homeLiveRowKey } from "./homeLiveRowsKeys.js";

export const KIND_CHANNELS = "channels";
export const KIND_SPORTS = "sports";
export const SOURCE_FAVORITES = "favorites";
export const SOURCE_RECENTS = "recents";
export const GROUP_PREFIX = "group:";
export const SORTS = ["yours", "number", "ending"];

function normalizeRow(row) {
  if (!row || typeof row !== "object" || !row.id || !row.kind) return null;
  // A kind from a newer version is kept as it is, and just not shown.
  if (row.kind !== KIND_CHANNELS && row.kind !== KIND_SPORTS) return row;
  return {
    id: String(row.id),
    kind: row.kind,
    source: String(row.source || ""),
    sourceName: String(row.sourceName || ""),
    title: String(row.title || "").trim(),
    sort: SORTS.indexOf(row.sort) >= 0 ? row.sort : SORTS[0],
    showNext: row.showNext !== false,
    hidePlaceholders: row.hidePlaceholders === true
  };
}

function normalize(value) {
  const seen = new Set();
  const rows = (Array.isArray(value?.rows) ? value.rows : []).map(normalizeRow).filter((row) => {
    if (!row || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
  return { rows };
}

const store = createProfileScopedStore({
  key: "nuvioIptv.homeLiveRows.v1",
  normalize,
  // Off by default in every profile, and reading it writes nothing.
  seedFromPrimary: false,
  persistMissingProfile: false
});

function save(rows) {
  store.replaceForProfile(null, { rows }, { silentSync: true });
}

function newId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export const HomeLiveRowsStore = {
  /** Every row this version can show. */
  list() {
    return (store.get()?.rows || []).filter(
      (row) => row.kind === KIND_CHANNELS || row.kind === KIND_SPORTS
    );
  },

  get(id) {
    return this.list().find((row) => row.id === id) || null;
  },

  /** The rows that are turned on. */
  enabled() {
    const rows = this.list();
    if (!rows.length) return rows;
    const disabled = new Set(HomeCatalogStore.get().disabled || []);
    return rows.filter((row) => !disabled.has(homeLiveRowKey(row.id)));
  },

  /** Adds a row at the top of Home and returns it. */
  add(fields) {
    const row = normalizeRow({ ...fields, id: newId() });
    save([row, ...(store.get()?.rows || [])]);
    HomeCatalogStore.setOrder([homeLiveRowKey(row.id), ...(HomeCatalogStore.get().order || [])], {
      silentSync: true
    });
    return row;
  },

  update(id, change) {
    save((store.get()?.rows || []).map((row) => (row.id === id ? { ...row, ...change, id } : row)));
  },

  remove(id) {
    const key = homeLiveRowKey(id);
    save((store.get()?.rows || []).filter((row) => row.id !== id));
    const prefs = HomeCatalogStore.get();
    HomeCatalogStore.set(
      {
        order: (prefs.order || []).filter((entry) => entry !== key),
        disabled: (prefs.disabled || []).filter((entry) => entry !== key)
      },
      { silentSync: true }
    );
  }
};

// The three original-language settings in profile sync (feature multi-language).
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

const rows = new Map();
globalThis.localStorage = {
  get length() {
    return rows.size;
  },
  key: (index) => [...rows.keys()][index] ?? null,
  getItem: (key) => (rows.has(key) ? rows.get(key) : null),
  setItem: (key, value) => rows.set(key, String(value)),
  removeItem: (key) => rows.delete(key),
  clear: () => rows.clear()
};

const { TmdbSettingsStore } = await import("../../data/local/tmdbSettingsStore.js");
const {
  applyRemoteBlob,
  buildComparableFeaturesFromBlob,
  buildComparableFeaturesFromLocal,
  buildOutgoingBlob
} = await import("./profileSettingsSyncServiceHelpers-05-supported-feature-names.js");

const NAMES = [
  "tmdb_prefer_original_language",
  "tmdb_original_language_only",
  "tmdb_original_language_opt_out"
];
const LOCAL = {
  preferOriginalLanguage: true,
  originalLanguages: ["ja", "ko"],
  originalLanguageOptOut: ["movie:5", "tv:7"]
};
const read = () => {
  const { preferOriginalLanguage, originalLanguages, originalLanguageOptOut } =
    TmdbSettingsStore.getForProfile("1");
  return { preferOriginalLanguage, originalLanguages, originalLanguageOptOut };
};
const blobWith = (tmdb) => ({ version: 1, features: { tmdb_settings: tmdb } });

beforeEach(() => {
  rows.clear();
  TmdbSettingsStore.setForProfile("1", { enabled: true, ...LOCAL }, { silentSync: true });
});

test("the settings go out under the shared names and types", () => {
  const sent = buildOutgoingBlob("1").features.tmdb_settings;
  assert.deepEqual(sent.tmdb_prefer_original_language, { type: "boolean", value: true });
  assert.deepEqual(sent.tmdb_original_language_only, { type: "string_set", value: ["ja", "ko"] });
  assert.deepEqual(sent.tmdb_original_language_opt_out, {
    type: "string_set",
    value: ["movie:5", "tv:7"]
  });
});

test("they survive a round trip to another profile state", () => {
  const blob = buildOutgoingBlob("1");
  rows.clear();
  applyRemoteBlob("1", blob);
  assert.deepEqual(read(), LOCAL);
  assert.deepEqual(
    buildComparableFeaturesFromBlob(blob).tmdb_settings,
    buildComparableFeaturesFromLocal("1").tmdb_settings
  );
});

test("a sync without all three keeps the local values", () => {
  applyRemoteBlob("1", blobWith({ tmdb_enabled: { type: "boolean", value: false } }));
  assert.equal(TmdbSettingsStore.getForProfile("1").enabled, false);
  assert.deepEqual(read(), LOCAL);
});

test("a sync with any of the three replaces all three", () => {
  const values = [
    { type: "boolean", value: true },
    { type: "string_set", value: ["zh"] },
    { type: "string_set", value: ["tv:9"] }
  ];
  const defaults = {
    preferOriginalLanguage: false,
    originalLanguages: [],
    originalLanguageOptOut: []
  };
  const expected = [
    { ...defaults, preferOriginalLanguage: true },
    { ...defaults, originalLanguages: ["zh"] },
    { ...defaults, originalLanguageOptOut: ["tv:9"] }
  ];
  NAMES.forEach((name, index) => {
    TmdbSettingsStore.setForProfile("1", LOCAL, { silentSync: true });
    applyRemoteBlob("1", blobWith({ [name]: values[index] }));
    assert.deepEqual(read(), expected[index], name);
  });
});

test("an empty set turns every choice off", () => {
  applyRemoteBlob(
    "1",
    blobWith({ tmdb_original_language_only: { type: "string_set", value: [] } })
  );
  assert.deepEqual(read().originalLanguages, []);
});

test("a TV that never used the option matches a sync from a device without it", () => {
  rows.clear();
  const blob = buildOutgoingBlob("1");
  NAMES.forEach((name) => delete blob.features.tmdb_settings[name]);
  assert.deepEqual(
    buildComparableFeaturesFromBlob(blob).tmdb_settings,
    buildComparableFeaturesFromLocal("1").tmdb_settings
  );
});

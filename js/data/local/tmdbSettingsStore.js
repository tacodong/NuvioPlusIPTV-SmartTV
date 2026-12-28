import { normalizeOriginalLanguages } from "../../core/language/tmdbLanguage.js";
import { createProfileScopedStore } from "./profileScopedStore.js";

const KEY = "tmdbSettings";

const DEFAULTS = {
  enabled: false,
  modernHomeEnabled: false,
  enrichContinueWatching: true,
  language: "en",
  useArtwork: true,
  useBasicInfo: true,
  useDetails: true,
  useCredits: true,
  useProductions: true,
  useNetworks: true,
  useEpisodes: true,
  useSeasonPosters: false,
  useTrailers: true,
  useMoreLikeThis: true,
  useCollections: true,
  // Live TV (fork): original-language titles (feature multi-language).
  preferOriginalLanguage: false,
  originalLanguages: [],
  originalLanguageOptOut: []
};

/** Titles switched back with the globe: "movie:<TMDB id>" or "tv:<TMDB id>". */
function normalizeOriginalLanguageOptOut(value) {
  const keys = (Array.isArray(value) ? value : [])
    .map((key) => String(key ?? "").trim())
    .filter((key) => /^(movie|tv):\d+$/.test(key));
  return Array.from(new Set(keys)).sort();
}

export function normalizeTmdbLanguageCode(value = DEFAULTS.language) {
  const normalized = String(value || DEFAULTS.language)
    .trim()
    .replace(/_/g, "-");
  if (!normalized) {
    return DEFAULTS.language;
  }

  const [rawLanguage = DEFAULTS.language, rawRegion = ""] = normalized.split("-", 2);
  const language = rawLanguage.toLowerCase() || DEFAULTS.language;
  const region = /^[a-z]{2}$/i.test(rawRegion) ? rawRegion.toUpperCase() : rawRegion;
  return region ? `${language}-${region}` : language;
}

function normalizeTmdbSettings(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    enabled: Boolean(source.enabled),
    modernHomeEnabled: Boolean(source.modernHomeEnabled),
    enrichContinueWatching: source.enrichContinueWatching !== false,
    language: normalizeTmdbLanguageCode(source.language),
    useArtwork: source.useArtwork !== false,
    useBasicInfo: source.useBasicInfo !== false,
    useDetails: source.useDetails !== false,
    useCredits: source.useCredits !== false,
    useProductions: source.useProductions !== false,
    useNetworks: source.useNetworks !== false,
    useEpisodes: source.useEpisodes !== false,
    useSeasonPosters: source.useSeasonPosters === true,
    useTrailers: source.useTrailers !== false,
    useMoreLikeThis: source.useMoreLikeThis !== false,
    useCollections: source.useCollections !== false,
    preferOriginalLanguage: source.preferOriginalLanguage === true,
    originalLanguages: normalizeOriginalLanguages(source.originalLanguages),
    originalLanguageOptOut: normalizeOriginalLanguageOptOut(source.originalLanguageOptOut)
  };
}

const store = createProfileScopedStore({
  key: KEY,
  normalize: normalizeTmdbSettings
});

export const TmdbSettingsStore = {
  getForProfile(profileId) {
    return store.getForProfile(profileId);
  },

  get() {
    return store.get();
  },

  replaceForProfile(profileId, nextValue, options = {}) {
    return store.replaceForProfile(profileId, nextValue, options);
  },

  setForProfile(profileId, partial, options = {}) {
    return store.setForProfile(profileId, partial, options);
  },

  set(partial, options = {}) {
    return store.set(partial, options);
  }
};

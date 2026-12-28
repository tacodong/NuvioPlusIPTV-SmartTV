import { TmdbSettingsStore } from "../../data/local/tmdbSettingsStore.js";

import { normalizeFeaturePayload, stringOrNull, booleanOrNull } from "./profileSettingsSyncServiceHelpers-01-pull-rpc.js";

import {
  normalizeTmdbLanguageForAndroid,
  normalizeTmdbLanguageForWeb
} from "./profileSettingsSyncServiceHelpers-03-normalize-continue-watching-sort-mode-for-android.js";

// Live TV (fork): original-language titles, under the names every fork syncs.
const ORIGINAL_LANGUAGE_KEYS = ["tmdb_prefer_original_language", "tmdb_original_language_only", "tmdb_original_language_opt_out"];

/** The three settings in a blob, missing ones as their defaults, or null when it has none of them. */
function readOriginalLanguageSettings(raw) {
  if (ORIGINAL_LANGUAGE_KEYS.every((key) => raw[key] == null)) {
    return null;
  }
  const list = (value) =>
    (Array.isArray(value) ? value : String(value ?? "").split(","))
      .map((entry) => String(entry ?? "").trim())
      .filter(Boolean)
      .sort();
  return {
    preferOriginalLanguage: booleanOrNull(raw.tmdb_prefer_original_language) === true,
    originalLanguages: list(raw.tmdb_original_language_only),
    originalLanguageOptOut: list(raw.tmdb_original_language_opt_out)
  };
}

export const tmdb_settings = {
  export(profileId) {
    const settings = TmdbSettingsStore.getForProfile(profileId);
    return {
      tmdb_enabled: Boolean(settings.enabled),
      tmdb_modern_home_enabled: Boolean(settings.modernHomeEnabled),
      tmdb_enrich_continue_watching: settings.enrichContinueWatching !== false,
      tmdb_language: normalizeTmdbLanguageForAndroid(settings.language),
      tmdb_use_artwork: settings.useArtwork !== false,
      tmdb_use_basic_info: settings.useBasicInfo !== false,
      tmdb_use_details: settings.useDetails !== false,
      tmdb_use_credits: settings.useCredits !== false,
      tmdb_use_productions: settings.useProductions !== false,
      tmdb_use_networks: settings.useNetworks !== false,
      tmdb_use_episodes: settings.useEpisodes !== false,
      tmdb_use_season_posters: settings.useSeasonPosters === true,
      tmdb_use_trailers: settings.useTrailers !== false,
      tmdb_use_more_like_this: settings.useMoreLikeThis !== false,
      tmdb_use_collections: settings.useCollections !== false,
      tmdb_prefer_original_language: settings.preferOriginalLanguage,
      tmdb_original_language_only: settings.originalLanguages,
      tmdb_original_language_opt_out: settings.originalLanguageOptOut
    };
  },
  project(rawFeature = {}) {
    const raw = normalizeFeaturePayload(rawFeature);
    const projected = {};
    [
      "tmdb_enabled",
      "tmdb_modern_home_enabled",
      "tmdb_enrich_continue_watching",
      "tmdb_use_artwork",
      "tmdb_use_basic_info",
      "tmdb_use_details",
      "tmdb_use_release_dates",
      "tmdb_use_credits",
      "tmdb_use_productions",
      "tmdb_use_networks",
      "tmdb_use_episodes",
      "tmdb_use_season_posters",
      "tmdb_use_trailers",
      "tmdb_use_more_like_this",
      "tmdb_use_collections"
    ].forEach((key) => {
      if (booleanOrNull(raw[key]) != null) {
        projected[key] = Boolean(raw[key]);
      }
    });
    if (stringOrNull(raw.tmdb_language)) {
      projected.tmdb_language = normalizeTmdbLanguageForAndroid(raw.tmdb_language);
    }
    // Only when they differ from the defaults, so that a blob from a device without
    // the option compares equal to a TV that never used it.
    const original = readOriginalLanguageSettings(raw);
    if (original?.preferOriginalLanguage) {
      projected.tmdb_prefer_original_language = true;
    }
    if (original?.originalLanguages.length) {
      projected.tmdb_original_language_only = original.originalLanguages;
    }
    if (original?.originalLanguageOptOut.length) {
      projected.tmdb_original_language_opt_out = original.originalLanguageOptOut;
    }
    return projected;
  },
  import(profileId, rawFeature = {}) {
    const raw = normalizeFeaturePayload(rawFeature);
    const partial = {};
    if (booleanOrNull(raw.tmdb_enabled) != null) {
      partial.enabled = Boolean(raw.tmdb_enabled);
    }
    if (booleanOrNull(raw.tmdb_modern_home_enabled) != null) {
      partial.modernHomeEnabled = Boolean(raw.tmdb_modern_home_enabled);
    }
    if (booleanOrNull(raw.tmdb_enrich_continue_watching) != null) {
      partial.enrichContinueWatching = Boolean(raw.tmdb_enrich_continue_watching);
    }
    if (stringOrNull(raw.tmdb_language)) {
      partial.language = normalizeTmdbLanguageForWeb(raw.tmdb_language);
    }
    if (booleanOrNull(raw.tmdb_use_artwork) != null) {
      partial.useArtwork = Boolean(raw.tmdb_use_artwork);
    }
    if (booleanOrNull(raw.tmdb_use_basic_info) != null) {
      partial.useBasicInfo = Boolean(raw.tmdb_use_basic_info);
    }
    if (booleanOrNull(raw.tmdb_use_details) != null) {
      partial.useDetails = Boolean(raw.tmdb_use_details);
    }
    if (booleanOrNull(raw.tmdb_use_credits) != null) {
      partial.useCredits = Boolean(raw.tmdb_use_credits);
    }
    if (booleanOrNull(raw.tmdb_use_productions) != null) {
      partial.useProductions = Boolean(raw.tmdb_use_productions);
    }
    if (booleanOrNull(raw.tmdb_use_networks) != null) {
      partial.useNetworks = Boolean(raw.tmdb_use_networks);
    }
    if (booleanOrNull(raw.tmdb_use_episodes) != null) {
      partial.useEpisodes = Boolean(raw.tmdb_use_episodes);
    }
    if (booleanOrNull(raw.tmdb_use_season_posters) != null) {
      partial.useSeasonPosters = Boolean(raw.tmdb_use_season_posters);
    }
    if (booleanOrNull(raw.tmdb_use_trailers) != null) {
      partial.useTrailers = Boolean(raw.tmdb_use_trailers);
    }
    if (booleanOrNull(raw.tmdb_use_more_like_this) != null) {
      partial.useMoreLikeThis = Boolean(raw.tmdb_use_more_like_this);
    }
    if (booleanOrNull(raw.tmdb_use_collections) != null) {
      partial.useCollections = Boolean(raw.tmdb_use_collections);
    }
    // A device without the option leaves all three out: keep this TV's values then.
    Object.assign(partial, readOriginalLanguageSettings(raw));
    if (!Object.keys(partial).length) {
      return false;
    }
    TmdbSettingsStore.setForProfile(profileId, partial, { silentSync: true });
    return true;
  }
};

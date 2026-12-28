// Live TV (fork): when TMDB titles show in their original language (feature multi-language).
// The rules are in js/core/language/originalLanguage.js; this reads the settings for them.
import { TmdbSettingsStore } from "../../data/local/tmdbSettingsStore.js";
import { BoundedCache } from "../util/boundedCache.js";

/** The picked "Original languages" ([] means all), or null while TMDB or the option is off. */
export function pickedOriginalLanguages(settings = TmdbSettingsStore.get()) {
  return settings?.enabled && settings.preferOriginalLanguage
    ? settings.originalLanguages || []
    : null;
}

/** Whether the globe switched this title ("movie:<id>" or "tv:<id>") back. */
export function isSwitchedBack(titleKey, settings = TmdbSettingsStore.get()) {
  return (settings?.originalLanguageOptOut || []).indexOf(titleKey) >= 0;
}

/** The globe: switches one title back to the metadata language, or on again. */
export function toggleOriginalLanguage(titleKey) {
  const settings = TmdbSettingsStore.get();
  const others = (settings.originalLanguageOptOut || []).filter((key) => key !== titleKey);
  TmdbSettingsStore.set({
    originalLanguageOptOut: isSwitchedBack(titleKey, settings) ? others : others.concat([titleKey])
  });
}

let savedTag = { raw: null, profileId: null, tag: "" };

/** originalTextTag() for the saved settings. Home asks once per card, so it avoids parsing them. */
function savedOriginalTextTag() {
  let raw = null;
  let profileId = null;
  try {
    raw = localStorage.getItem("tmdbSettings");
    profileId = localStorage.getItem("activeProfileId");
  } catch (_error) {
    // Without storage the settings are the defaults, with the option off.
  }
  if (!raw || raw.indexOf('"preferOriginalLanguage":true') < 0) {
    return "";
  }
  if (savedTag.raw !== raw || savedTag.profileId !== profileId) {
    savedTag = { raw, profileId, tag: originalTextTag(TmdbSettingsStore.get()) };
  }
  return savedTag.tag;
}

/**
 * Marks text saved on the TV with the settings it was made with, so that a change doesn't show old
 * text. "" while the option is off, so text saved without the option stays as it was.
 */
export function originalTextTag(settings = null) {
  if (!settings) {
    return savedOriginalTextTag();
  }
  const languages = pickedOriginalLanguages(settings);
  if (!languages) {
    return "";
  }
  const source = [settings.language, languages, settings.originalLanguageOptOut || []].join("|");
  let hash = 5381;
  for (let index = 0; index < source.length; index += 1) {
    hash = ((hash << 5) + hash + source.charCodeAt(index)) >>> 0;
  }
  return `original:${hash.toString(36)}`;
}

// Original language and country per show. The title page asks for a show's details and its
// episodes at the same time, so the episodes wait for that request instead of repeating it.
const showOrigins = new BoundedCache(100);

/** Remembers a show's origin from a details request that is already running. */
export function rememberShowOrigin(tmdbId, detailsRequest) {
  const key = String(tmdbId);
  const origin = detailsRequest
    .then((data) =>
      data?.original_language
        ? {
            originalLanguage: String(data.original_language),
            originCountry: (Array.isArray(data.origin_country) && data.origin_country[0]) || null
          }
        : null
    )
    .catch(() => null)
    .then((value) => {
      if (!value && showOrigins.get(key) === origin) {
        showOrigins.delete(key);
      }
      return value;
    });
  showOrigins.set(key, origin);
  return origin;
}

/** A show's { originalLanguage, originCountry }, or null. loadDetails runs only when it's unknown. */
export function showOrigin(tmdbId, loadDetails) {
  return showOrigins.get(String(tmdbId)) || rememberShowOrigin(tmdbId, loadDetails());
}

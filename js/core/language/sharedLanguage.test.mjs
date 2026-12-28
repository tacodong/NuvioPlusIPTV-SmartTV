// The language rules against the fixtures shared with the other forks (feature multi-language).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  AVAILABLE_LANGUAGE_OPTIONS,
  languageLabelKey,
  languageMatchesPreference,
  normalizeLanguageCode
} from "./languageCodes.js";
import {
  TMDB_METADATA_LANGUAGE_CHOICES,
  TMDB_ORIGINAL_LANGUAGE_CHOICES,
  normalizeTmdbLanguageSetting,
  originalLanguageCodes,
  tmdbLanguageChoiceFor,
  tmdbRequestLanguage
} from "./tmdbLanguage.js";
import {
  originalEpisodeLocale,
  originalLanguageApplies,
  originalLanguageText,
  originalLanguageTitleKey,
  originalLogoLanguages,
  pickOriginalLogo
} from "./originalLanguage.js";
import { FORK_FEATURE_STRINGS } from "../../i18n/forkFeatureStrings.js";

const fixture = async (name) =>
  JSON.parse(
    await readFile(
      new URL(
        `../../../shared/nuvio-fork-features/features/multi-language/fixtures/${name}.json`,
        import.meta.url
      ),
      "utf8"
    )
  );
const [catalog, codes, tmdb, original] = await Promise.all(
  ["language-catalog", "language-codes", "tmdb-language", "original-language"].map(fixture)
);

/** Runs every case; an empty or renamed fixture list fails instead of passing silently. */
function each(cases, run) {
  assert.ok(Array.isArray(cases) && cases.length > 0, "the fixture has no cases");
  cases.forEach((entry) => assert.deepEqual(run(entry), entry.expected, JSON.stringify(entry)));
}

test("language lists match the shared catalogue, and every name has a string", () => {
  assert.deepEqual(AVAILABLE_LANGUAGE_OPTIONS, catalog.player);
  assert.deepEqual(TMDB_METADATA_LANGUAGE_CHOICES, catalog.tmdbMetadata.choices);
  assert.deepEqual(TMDB_ORIGINAL_LANGUAGE_CHOICES, catalog.tmdbOriginal.choices);
  TMDB_METADATA_LANGUAGE_CHOICES.concat(TMDB_ORIGINAL_LANGUAGE_CHOICES).forEach(({ labelKey }) =>
    assert.ok(FORK_FEATURE_STRINGS.en[labelKey], labelKey)
  );
});

test("language codes", () => {
  each(codes.normalize, ({ input }) => normalizeLanguageCode(input));
  each(codes.matchesPreference, ({ track, target }) => languageMatchesPreference(track, target));
  each(codes.labelKeyFor, ({ input }) => languageLabelKey(input));
  AVAILABLE_LANGUAGE_OPTIONS.forEach(({ code, labelKey }) =>
    assert.equal(languageLabelKey(code), labelKey)
  );
});

test("TMDB language settings", () => {
  each(tmdb.requestCode, ({ input }) => tmdbRequestLanguage(input));
  each(tmdb.normalizeSetting, ({ input }) => normalizeTmdbLanguageSetting(input));
  each(tmdb.originalLanguageCodes, ({ input }) => originalLanguageCodes(input));
  each(tmdb.metadataChoiceFor, ({ input }) =>
    tmdbLanguageChoiceFor(TMDB_METADATA_LANGUAGE_CHOICES, input)
  );
});

test("original-language titles, episodes and logos", () => {
  each(original.applies, (entry) =>
    originalLanguageApplies(entry.languages, entry.originalLanguage, entry.locale)
  );
  each(original.episodeLocale, (entry) =>
    originalEpisodeLocale(
      entry.languages,
      entry.originalLanguage,
      entry.originCountry,
      entry.locale
    )
  );
  each(original.text, (entry) => originalLanguageText(entry));
  each(original.logoLanguages, (entry) => originalLogoLanguages(entry.originalLanguage));
  each(original.pickLogo, (entry) =>
    pickOriginalLogo(entry.logos, entry.originalLanguage, entry.locale)
  );
  each(original.titleKey, (entry) => originalLanguageTitleKey(entry.tmdbId, entry.isSeries));
});

// TMDB metadata language and original-language settings. Ported from nuvio-fork-features
// kotlin/.../language/TmdbLanguage.kt (feature multi-language).
// Cases: shared/nuvio-fork-features/features/multi-language/fixtures/tmdb-language.json.
import { AVAILABLE_LANGUAGE_OPTIONS } from "./languageCodes.js";

/** The metadata "Language" picker: the player's list plus the regional English TMDB offers. */
export const TMDB_METADATA_LANGUAGE_CHOICES = Object.freeze(
  AVAILABLE_LANGUAGE_OPTIONS.concat([
    { code: "en-AU", labelKey: "settings_tmdb_language_picker_english_australia" },
    { code: "en-CA", labelKey: "settings_tmdb_language_picker_english_canada" },
    { code: "en-GB", labelKey: "settings_tmdb_language_picker_english_uk" }
  ])
);

/** The "Original languages" picker: two-letter codes. TMDB files Cantonese titles under zh. */
export const TMDB_ORIGINAL_LANGUAGE_CHOICES = Object.freeze(
  AVAILABLE_LANGUAGE_OPTIONS.filter((option) => option.code.length === 2).map((option) =>
    option.code === "zh"
      ? { code: "zh", labelKey: "settings_tmdb_language_picker_chinese_cantonese" }
      : option
  )
);

/** The setting as stored: trimmed, "_" as "-", blank as "". */
export function normalizeTmdbLanguageSetting(value) {
  return String(value ?? "")
    .trim()
    .replace(/_/g, "-");
}

/** The language= for TMDB: "en" when unset, "pt-br" as "pt-BR", "es-419" (not in TMDB) as "es-MX". */
export function tmdbRequestLanguage(language) {
  const raw = normalizeTmdbLanguageSetting(language);
  if (!raw) {
    return "en";
  }
  const parts = raw.split("-");
  const normalized =
    parts.length === 2 ? `${parts[0].toLowerCase()}-${parts[1].toUpperCase()}` : raw.toLowerCase();
  return normalized === "es-419" ? "es-MX" : normalized;
}

/** Original-language codes as stored: lower-case two-letter codes only, no repeats, sorted. */
export function normalizeOriginalLanguages(languages) {
  const codes = (Array.isArray(languages) ? languages : [])
    .map((code) =>
      String(code ?? "")
        .trim()
        .toLowerCase()
    )
    .filter((code) => /^[a-z]{2}$/.test(code));
  return Array.from(new Set(codes)).sort();
}

/** The codes in a comma-separated setting. Blank means all languages. */
export function originalLanguageCodes(value) {
  return normalizeOriginalLanguages(String(value ?? "").split(","));
}

/** The picker entry for a stored code, or the code itself (no labelKey) when the list lacks it. */
export function tmdbLanguageChoiceFor(choices, code) {
  const normalized = normalizeTmdbLanguageSetting(code).toLowerCase();
  const match = choices.find((option) => option.code.toLowerCase() === normalized);
  return match
    ? { code: match.code, labelKey: match.labelKey }
    : { code: String(code ?? ""), labelKey: null };
}

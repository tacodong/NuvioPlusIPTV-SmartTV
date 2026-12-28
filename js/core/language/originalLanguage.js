// Titles, descriptions, episode text and logos in a title's original language. Ported from
// nuvio-fork-features kotlin/.../language/OriginalLanguage.kt (feature multi-language).
// Cases: shared/nuvio-fork-features/features/multi-language/fixtures/original-language.json.
//
// `languages` is the "Original languages" setting: [] means every language, null means the option
// doesn't apply (off, or this title switched back). `locale` is the metadata language as sent to TMDB.

const MAINLAND_FIRST = ["CN", "SG", "TW", "HK"];
const HONG_KONG_FIRST = ["HK", "TW", "CN"];

const isChinese = (code) => code === "zh" || code === "cn";
const primaryOf = (code) =>
  String(code || "")
    .split("-")[0]
    .toLowerCase();
const present = (value) => (String(value ?? "").trim() ? value : null);

/** Whether a title in originalLanguage should show in it. Chinese always can, to pick the script. */
export function originalLanguageApplies(languages, originalLanguage, locale) {
  if (!languages || !present(originalLanguage)) {
    return false;
  }
  const original = originalLanguage.toLowerCase();
  const base = primaryOf(original);
  const allowed = isChinese(base) ? "zh" : base;
  return (
    (!languages.length || languages.indexOf(allowed) >= 0) &&
    (isChinese(original) || original !== primaryOf(locale))
  );
}

function chineseRegions(original, locale) {
  if (isChinese(primaryOf(locale))) {
    const text = String(locale);
    const dash = text.indexOf("-");
    const region = dash < 0 ? "" : text.slice(dash + 1).toUpperCase();
    if (region === "TW") return ["TW", "HK", "CN", "SG"];
    if (region === "HK") return HONG_KONG_FIRST;
    if (region === "CN" || region === "SG") return MAINLAND_FIRST;
  }
  return original === "cn" ? HONG_KONG_FIRST : MAINLAND_FIRST;
}

/** The language= for the extra season request, or null when episodes stay as they are. */
export function originalEpisodeLocale(languages, originalLanguage, originCountry, locale) {
  if (!originalLanguageApplies(languages, originalLanguage, locale)) {
    return null;
  }
  const original = originalLanguage.toLowerCase();
  if (isChinese(original)) {
    return `zh-${chineseRegions(original, locale)[0]}`;
  }
  return present(originCountry) ? `${original}-${originCountry.toUpperCase()}` : original;
}

/**
 * The title and description to show, or null when the option doesn't apply to this title. A null
 * part keeps the metadata-language text. translations: [{ language, region, title, overview }].
 */
export function originalLanguageText({
  languages,
  originalLanguage,
  originalTitle,
  originCountries = [],
  productionCountries = [],
  translations = [],
  locale
}) {
  if (!originalLanguageApplies(languages, originalLanguage, locale)) {
    return null;
  }
  const original = originalLanguage.toLowerCase();
  const find = (language, region) =>
    translations.find((entry) => entry.language === language && entry.region === region);
  let translation = null;
  if (isChinese(original)) {
    const alternate = original === "zh" ? "cn" : "zh";
    const regions = chineseRegions(original, locale);
    for (let index = 0; index < regions.length && !translation; index += 1) {
      translation = find(original, regions[index]) || find(alternate, regions[index]);
    }
  } else {
    translation =
      find(original, originCountries[0] || productionCountries[0]) ||
      translations.find((entry) => entry.language === original);
  }
  return {
    title: present(translation?.title) || present(originalTitle),
    overview: present(translation?.overview)
  };
}

/** The logo languages to ask TMDB for in a title's original language. */
export function originalLogoLanguages(originalLanguage) {
  const original = originalLanguage.toLowerCase();
  return isChinese(original) ? ["zh", "cn"] : [original];
}

/**
 * The best original-language logo's path: Chinese by region first, then by rating; the first one
 * wins a tie. logos: [{ path, language, region, rating }].
 */
export function pickOriginalLogo(logos, originalLanguage, locale) {
  const original = originalLanguage.toLowerCase();
  const languages = originalLogoLanguages(original);
  const regions = isChinese(original) ? chineseRegions(original, locale) : [];
  const rank = (logo) => {
    const index = regions.indexOf(logo.region);
    return index < 0 ? regions.length : index;
  };
  const best = logos
    .filter((logo) => languages.indexOf(logo.language) >= 0 && present(logo.path))
    .reduce((current, logo) => {
      if (!current) return logo;
      const order =
        rank(logo) - rank(current) || Number(current.rating || 0) - Number(logo.rating || 0);
      return order < 0 ? logo : current;
    }, null);
  return best ? best.path : null;
}

/** The key a title is remembered under when it's switched back to the metadata language. */
export function originalLanguageTitleKey(tmdbId, isSeries) {
  return `${isSeries ? "tv" : "movie"}:${tmdbId}`;
}

// Language codes as the player, subtitle and TMDB settings read them. Ported from
// nuvio-fork-features kotlin/.../language/LanguageCodes.kt (feature multi-language).
// Cases: shared/nuvio-fork-features/features/multi-language/fixtures/language-codes.json.

/** The player's language list, in the shared order. Labels are in js/i18n/forkFeatureStrings.js. */
export const AVAILABLE_LANGUAGE_OPTIONS = Object.freeze([
  { code: "af", labelKey: "lang_afrikaans" },
  { code: "sq", labelKey: "lang_albanian" },
  { code: "am", labelKey: "lang_amharic" },
  { code: "ar", labelKey: "lang_arabic" },
  { code: "hy", labelKey: "lang_armenian" },
  { code: "az", labelKey: "lang_azerbaijani" },
  { code: "eu", labelKey: "lang_basque" },
  { code: "be", labelKey: "lang_belarusian" },
  { code: "bn", labelKey: "lang_bengali" },
  { code: "bs", labelKey: "lang_bosnian" },
  { code: "bg", labelKey: "lang_bulgarian" },
  { code: "my", labelKey: "lang_burmese" },
  { code: "ca", labelKey: "lang_catalan" },
  { code: "zh", labelKey: "lang_chinese" },
  { code: "zh-CN", labelKey: "lang_chinese_simplified" },
  { code: "zh-TW", labelKey: "lang_chinese_traditional" },
  { code: "hr", labelKey: "lang_croatian" },
  { code: "cs", labelKey: "lang_czech" },
  { code: "da", labelKey: "lang_danish" },
  { code: "nl", labelKey: "lang_dutch" },
  { code: "en", labelKey: "lang_english" },
  { code: "et", labelKey: "lang_estonian" },
  { code: "tl", labelKey: "lang_filipino" },
  { code: "fi", labelKey: "lang_finnish" },
  { code: "fr", labelKey: "lang_french" },
  { code: "gl", labelKey: "lang_galician" },
  { code: "ka", labelKey: "lang_georgian" },
  { code: "de", labelKey: "lang_german" },
  { code: "el", labelKey: "lang_greek" },
  { code: "gu", labelKey: "lang_gujarati" },
  { code: "he", labelKey: "lang_hebrew" },
  { code: "hi", labelKey: "lang_hindi" },
  { code: "hu", labelKey: "lang_hungarian" },
  { code: "is", labelKey: "lang_icelandic" },
  { code: "id", labelKey: "lang_indonesian" },
  { code: "ga", labelKey: "lang_irish" },
  { code: "it", labelKey: "lang_italian" },
  { code: "ja", labelKey: "lang_japanese" },
  { code: "kn", labelKey: "lang_kannada" },
  { code: "kk", labelKey: "lang_kazakh" },
  { code: "km", labelKey: "lang_khmer" },
  { code: "ko", labelKey: "lang_korean" },
  { code: "lo", labelKey: "lang_lao" },
  { code: "lv", labelKey: "lang_latvian" },
  { code: "lt", labelKey: "lang_lithuanian" },
  { code: "mk", labelKey: "lang_macedonian" },
  { code: "ms", labelKey: "lang_malay" },
  { code: "ml", labelKey: "lang_malayalam" },
  { code: "mt", labelKey: "lang_maltese" },
  { code: "mr", labelKey: "lang_marathi" },
  { code: "mn", labelKey: "lang_mongolian" },
  { code: "ne", labelKey: "lang_nepali" },
  { code: "no", labelKey: "lang_norwegian" },
  { code: "pa", labelKey: "lang_punjabi" },
  { code: "fa", labelKey: "lang_persian" },
  { code: "pl", labelKey: "lang_polish" },
  { code: "pt", labelKey: "lang_portuguese_portugal" },
  { code: "pt-BR", labelKey: "lang_portuguese_brazil" },
  { code: "ro", labelKey: "lang_romanian" },
  { code: "ru", labelKey: "lang_russian" },
  { code: "sr", labelKey: "lang_serbian" },
  { code: "si", labelKey: "lang_sinhala" },
  { code: "sk", labelKey: "lang_slovak" },
  { code: "sl", labelKey: "lang_slovenian" },
  { code: "es", labelKey: "lang_spanish" },
  { code: "es-419", labelKey: "lang_spanish_latin_america" },
  { code: "sw", labelKey: "lang_swahili" },
  { code: "sv", labelKey: "lang_swedish" },
  { code: "ta", labelKey: "lang_tamil" },
  { code: "te", labelKey: "lang_telugu" },
  { code: "th", labelKey: "lang_thai" },
  { code: "tr", labelKey: "lang_turkish" },
  { code: "uk", labelKey: "lang_ukrainian" },
  { code: "ur", labelKey: "lang_urdu" },
  { code: "uz", labelKey: "lang_uzbek" },
  { code: "vi", labelKey: "lang_vietnamese" },
  { code: "cy", labelKey: "lang_welsh" },
  { code: "zu", labelKey: "lang_zulu" }
]);

const CODE_ALIASES = {
  "pt-pt": "pt",
  pt_br: "pt-BR",
  "pt-br": "pt-BR",
  br: "pt-BR",
  pob: "pt-BR",
  eng: "en",
  spa: "es",
  "es-419": "es-419",
  es_419: "es-419",
  "es-la": "es-419",
  "es-lat": "es-419",
  fra: "fr",
  fre: "fr",
  deu: "de",
  ger: "de",
  ita: "it",
  por: "pt",
  rus: "ru",
  jpn: "ja",
  kor: "ko",
  zho: "zh",
  chi: "zh",
  zht: "zh-TW",
  zhs: "zh-CN",
  "chi-tw": "zh-TW",
  "chi-cn": "zh-CN",
  "zh-tw": "zh-TW",
  zh_tw: "zh-TW",
  "zh-cn": "zh-CN",
  zh_cn: "zh-CN",
  ara: "ar",
  hin: "hi",
  nld: "nl",
  dut: "nl",
  pol: "pl",
  swe: "sv",
  nor: "no",
  dan: "da",
  fin: "fi",
  tur: "tr",
  ell: "el",
  gre: "el",
  heb: "he",
  tha: "th",
  vie: "vi",
  ind: "id",
  msa: "ms",
  may: "ms",
  ces: "cs",
  cze: "cs",
  hun: "hu",
  ron: "ro",
  rum: "ro",
  ukr: "uk",
  bul: "bg",
  hrv: "hr",
  srp: "sr",
  slk: "sk",
  slo: "sk",
  slv: "sl",
  cat: "ca",
  alb: "sq",
  sqi: "sq",
  bos: "bs",
  mac: "mk",
  mkd: "mk",
  lav: "lv",
  lit: "lt",
  est: "et",
  isl: "is",
  ice: "is",
  glg: "gl",
  baq: "eu",
  eus: "eu",
  wel: "cy",
  cym: "cy",
  gle: "ga",
  ben: "bn",
  tam: "ta",
  tel: "te",
  mal: "ml",
  kan: "kn",
  mar: "mr",
  pan: "pa",
  guj: "gu",
  urd: "ur",
  fas: "fa",
  per: "fa",
  amh: "am",
  swa: "sw",
  zul: "zu",
  afr: "af",
  mlt: "mt",
  bel: "be",
  geo: "ka",
  kat: "ka",
  arm: "hy",
  hye: "hy",
  aze: "az",
  kaz: "kk",
  uzb: "uz",
  mon: "mn",
  khm: "km",
  lao: "lo",
  mya: "my",
  bur: "my",
  sin: "si",
  nep: "ne",
  tgl: "tl",
  fil: "tl"
};

const NAME_ALIASES = {
  afrikaans: "af",
  albanian: "sq",
  amharic: "am",
  arabic: "ar",
  armenian: "hy",
  azerbaijani: "az",
  basque: "eu",
  belarusian: "be",
  bengali: "bn",
  bosnian: "bs",
  bulgarian: "bg",
  burmese: "my",
  catalan: "ca",
  chinese: "zh",
  mandarin: "zh",
  croatian: "hr",
  czech: "cs",
  danish: "da",
  dutch: "nl",
  english: "en",
  estonian: "et",
  filipino: "tl",
  finnish: "fi",
  french: "fr",
  galician: "gl",
  georgian: "ka",
  german: "de",
  greek: "el",
  gujarati: "gu",
  hebrew: "he",
  hindi: "hi",
  hungarian: "hu",
  icelandic: "is",
  indonesian: "id",
  irish: "ga",
  italian: "it",
  japanese: "ja",
  kannada: "kn",
  kazakh: "kk",
  khmer: "km",
  korean: "ko",
  lao: "lo",
  latvian: "lv",
  lithuanian: "lt",
  macedonian: "mk",
  malay: "ms",
  malayalam: "ml",
  maltese: "mt",
  marathi: "mr",
  mongolian: "mn",
  nepali: "ne",
  norwegian: "no",
  persian: "fa",
  polish: "pl",
  punjabi: "pa",
  romanian: "ro",
  russian: "ru",
  serbian: "sr",
  sinhala: "si",
  slovak: "sk",
  slovenian: "sl",
  swahili: "sw",
  swedish: "sv",
  tamil: "ta",
  telugu: "te",
  thai: "th",
  turkish: "tr",
  ukrainian: "uk",
  urdu: "ur",
  uzbek: "uz",
  vietnamese: "vi",
  welsh: "cy",
  zulu: "zu"
};

// Longest names are tried first. Names of equal length keep their declaration order, which
// the index settles: Array.prototype.sort isn't stable before Chrome 70.
const NAMES_LONGEST_FIRST = Object.keys(NAME_ALIASES)
  .map((name, index) => ({ name, index }))
  .sort((left, right) => right.name.length - left.name.length || left.index - right.index)
  .map((entry) => entry.name);

const PORTUGUESE_WORDS = ["portuguese", "portugues"];
const BRAZIL_WORDS = [
  "brazil",
  "brasil",
  "brazilian",
  "brasileiro",
  "pt br",
  "ptbr",
  "pob",
  "(br)"
];
const SPANISH_WORDS = ["spanish", "espanol", "castellano"];
const LATIN_AMERICA_WORDS = [
  "latin",
  "latino",
  "latinoamerica",
  "latinoamericano",
  "lat am",
  "latam",
  "es 419",
  "es419",
  "(419)"
];

const own = (map, key) => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null);
const lower = (code) => (code ? code.toLowerCase() : null);

/**
 * A language code, ISO 639-2 code or English language name (as track and subtitle metadata give
 * them) as a lower-case code: "eng" -> "en", "Portuguese (Brazil)" -> "pt-br". Null for blank.
 */
export function normalizeLanguageCode(language) {
  const raw = String(language ?? "")
    .trim()
    .replace(/_/g, "-")
    .toLowerCase();
  if (!raw) {
    return null;
  }
  const text = raw.replace(/[-./]/g, " ").replace(/\s+/g, " ").trim();
  const mentions = (words) => words.some((word) => text.indexOf(word) >= 0);

  if (mentions(PORTUGUESE_WORDS)) {
    return mentions(BRAZIL_WORDS) ? "pt-br" : "pt";
  }
  if (mentions(SPANISH_WORDS)) {
    return mentions(LATIN_AMERICA_WORDS) ? "es-419" : "es";
  }

  const known = lower(own(CODE_ALIASES, raw)) || own(NAME_ALIASES, text);
  if (known) {
    return known;
  }
  if (text.indexOf(" ") >= 0) {
    const padded = ` ${text} `;
    const name = NAMES_LONGEST_FIRST.find((entry) => padded.indexOf(` ${entry} `) >= 0);
    if (name) {
      return NAME_ALIASES[name];
    }
  }

  const dash = raw.indexOf("-");
  const primary = dash < 0 ? raw : raw.slice(0, dash);
  const suffix = dash < 0 ? "" : raw.slice(dash + 1);
  const alias = lower(own(CODE_ALIASES, primary));
  if (!suffix.trim()) {
    return alias || primary;
  }
  return alias && alias.indexOf("-") >= 0 ? alias : `${alias || primary}-${suffix}`;
}

const primaryOf = (code) => code.split("-")[0];

/** True when a track in trackLanguage satisfies a preference for targetLanguage. */
export function languageMatchesPreference(trackLanguage, targetLanguage) {
  const track = normalizeLanguageCode(trackLanguage);
  const target = normalizeLanguageCode(targetLanguage);
  return Boolean(track && target && primaryOf(track) === primaryOf(target));
}

/** The string key naming a language, or null when the list has no such language. */
export function languageLabelKey(code) {
  const normalized = normalizeLanguageCode(code);
  const option =
    normalized &&
    AVAILABLE_LANGUAGE_OPTIONS.find((entry) => normalizeLanguageCode(entry.code) === normalized);
  return option ? option.labelKey : null;
}

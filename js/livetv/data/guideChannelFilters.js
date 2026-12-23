// Android GuideChannelFilters.kt and LiveTvGuideScreen.kt: explicit language labels and numbered feeds.
export const listingModes = ["All channels", "Has listings", "Missing listings"];
const numberedFeed = /^(.{1,48}?\s#?\d{1,5})\s*(?::(?!\d{2}\b)|[-–]\s+)\s*(.+)$/;
const feedSuffix = /^(.+?)\s+\(([^()]{1,40})\)$/;

export function guideFeedLabel(name) {
  const feed = numberedFeed.exec(name.trim());
  if (!feed) return [name, ""];
  const suffix = feedSuffix.exec(feed[2]);
  return suffix ? [suffix[1], `${suffix[2]} · ${feed[1]}`] : [feed[2], feed[1]];
}

export const guideLanguages = [
  ["en", "English", "en|eng|english audio|english commentary"],
  ["es", "Spanish", "spa|espanol|castellano|espanol latino|latino|latinoamerica|deportes"],
  ["fr", "French", "fra|fre|francais"],
  ["de", "German", "deu|ger|deutsch"],
  ["it", "Italian", "ita|italiano"],
  ["pt", "Portuguese", "por|portugues|portugues brasileiro"],
  ["nl", "Dutch", "nld|dut|nederlands"],
  ["pl", "Polish", "pol|polski"],
  ["tr", "Turkish", "tur|turkce"],
  ["ar", "Arabic", "ara"],
  ["ru", "Russian", "rus|русский"],
  ["hi", "Hindi", "hin|हिन्दी"],
  ["te", "Telugu", "tel|తెలుగు"],
  ["zh", "Chinese", "zho|chi|mandarin|cantonese"],
  ["ja", "Japanese", "jpn"],
  ["ko", "Korean", "kor"]
];
const aliases = new Map();
guideLanguages.forEach(([code, label, names]) => {
  [label.toLowerCase(), ...names.split("|")].forEach((name) => aliases.set(name, code));
});
function evidence(value) {
  const text = String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const codes = new Set();
  const add = (raw, explicit = false) => {
    const label = raw.trim();
    const code =
      aliases.get(label) ||
      (explicit && guideLanguages.some(([key]) => key === label) ? label : "");
    if (code) codes.add(code);
  };
  text
    .replace(/\s*\(\d{4}-\d{2}-\d{2}[^)]*\)\s*$/, "")
    .split(/[:|/·]/)
    .forEach((raw) => add(raw));
  text.replace(/[[(]([^\])]{2,32})[\])]/g, (_, label) => {
    add(label);
    return "";
  });
  text.replace(/\b(?:lang(?:uage)?|audio)\s*[:=]\s*([a-z-]+)/g, (_, label) => {
    add(label, true);
    return "";
  });
  if (/\ben\s+espanol\b/.test(text)) codes.add("es");
  if (/\bin\s+english\b/.test(text)) codes.add("en");
  return codes;
}

export function matchesGuideLanguage(channel, language, includeUnknown) {
  if (!language) return true;
  let codes = evidence(channel.name);
  if (!codes.size) codes = evidence(channel.group);
  return language === "unknown"
    ? codes.size === 0
    : codes.has(language) || (!codes.size && includeUnknown);
}

export function matchesGuideListings(programmes, mode, now) {
  if (!mode || programmes === null) return true;
  const has = (programmes || []).some(
    (programme) => programme.end > now && programme.start < now + 86400000
  );
  return mode === 1 ? has : !has;
}

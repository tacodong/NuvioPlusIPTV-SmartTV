// Country labels follow Android MuiFlags. Artwork is shared with the Sports page.
const blocked = new Set([
  "AR",
  "EN",
  "CA",
  "TV",
  "HD",
  "SD",
  "FM",
  "AM",
  "PM",
  "AI",
  "XX",
  "VIP",
  "PPV",
  "UHD",
  "FHD",
  "HEVC",
  "VOD",
  "ON",
  "OR",
  "SO",
  "TO",
  "MY",
  "ME",
  "AS",
  "AT",
  "IS",
  "BY",
  "GO",
  "IF",
  "OF",
  "UP",
  "US2",
  "EU",
  "LQ",
  "SQ"
]);
const aliases = { UK: "gb", EL: "gr", UAE: "ae", USA: "us", KSA: "sa", EPL: "gb" };
const names = new Map();
const codes = new Set();
const fold = (value) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ـ/g, " ")
    .toLowerCase();
const add = (code, ...labels) => {
  codes.add(code);
  labels.forEach((label) => names.set(fold(label), code));
};
add("us", "usa", "america", "united states of america", "etats unis", "estados unidos", "american");
add(
  "gb",
  "uk",
  "britain",
  "great britain",
  "british",
  "england",
  "scotland",
  "wales",
  "northern ireland",
  "royaume uni",
  "reino unido",
  "grossbritannien"
);
add("tr", "turkey", "turkiye", "turkish", "turquie", "turquia", "turkei", "تركيا", "ترکیه");
add("cz", "czech republic", "czechia", "czech");
add("ae", "uae", "emirates", "united arab emirates", "emirati", "الامارات", "الإمارات");
add("nl", "holland", "dutch", "netherland", "pays bas", "paises bajos", "niederlande", "nederland");
add("kr", "korea", "south korea", "korean", "coree du sud");
add("kp", "north korea");
add("ci", "ivory coast", "cote d ivoire", "ivorian");
add("hk", "hong kong");
add("ru", "russia", "russian", "russie", "rusia", "russland");
add("fr", "france", "french", "francia", "frankreich", "فرنسا");
add("es", "spain", "espana", "espagne", "spanien", "اسبانيا", "إسبانيا");
add("de", "germany", "german", "allemagne", "alemania", "deutschland", "المانيا", "ألمانيا");
add("it", "italy", "italian", "italie", "italia", "italien", "ايطاليا", "إيطاليا");
add("pt", "portugal", "portuguese", "portugais", "البرتغال");
add("br", "brazil", "brasil", "bresil", "brazilian", "البرازيل");
add("be", "belgium", "belgique", "belgica", "belgian", "belgien", "بلجيكا");
add("ch", "switzerland", "suisse", "suiza", "swiss", "schweiz", "سويسرا");
add("ma", "morocco", "maroc", "marruecos", "moroccan", "marokko", "المغرب");
add("dz", "algeria", "algerie", "argelia", "algerian", "algerien", "الجزائر");
add("tn", "tunisia", "tunisie", "tunez", "tunisian", "tunesien", "تونس");
add("eg", "egypt", "egypte", "egipto", "egyptian", "agypten", "مصر");
add("ly", "libya", "libye", "libyan", "libia", "ليبيا");
add(
  "sa",
  "saudi arabia",
  "saudi",
  "arabie saoudite",
  "arabia saudita",
  "السعودية",
  "المملكة العربية السعودية"
);
add("qa", "qatar", "qatari", "katar", "قطر");
add("kw", "kuwait", "kuwaiti", "koweit", "الكويت");
add("bh", "bahrain", "bahraini", "bahrein", "البحرين");
add("om", "oman", "omani", "عمان", "سلطنة عمان");
add("iq", "iraq", "iraqi", "irak", "العراق");
add("sy", "syria", "syrian", "syrie", "siria", "سوريا", "سورية");
add("lb", "lebanon", "lebanese", "liban", "libano", "لبنان");
add("jo", "jordan", "jordanian", "jordanie", "الاردن", "الأردن");
add("ps", "palestine", "palestinian", "فلسطين");
add("ye", "yemen", "yemeni", "اليمن");
add("sd", "sudan", "sudanese", "soudan", "السودان");
add("mr", "mauritania", "mauritanie", "موريتانيا");
add("so", "somalia", "somali", "الصومال");
add("ir", "iran", "iranian", "ايران", "إيران");
add("il", "israel", "israeli");
add("in", "india", "indian", "inde", "الهند");
add("pk", "pakistan", "pakistani", "باكستان");
add("pl", "poland", "polish", "pologne", "polonia", "polen", "polska");
add("ro", "romania", "romanian", "roumanie", "rumania", "rumanien");
add("gr", "greece", "greek", "grece", "grecia", "griechenland");
add("se", "sweden", "swedish", "suede", "suecia", "schweden");
add("no", "norway", "norwegian", "norvege", "noruega", "norwegen");
add("dk", "denmark", "danish", "danemark", "dinamarca", "danemark");
add("fi", "finland", "finnish", "finlande", "finlandia");
add("ie", "ireland", "irish", "irlande", "irlanda", "irland");
add("at", "austria", "austrian", "autriche", "osterreich");
add("ca", "canada", "canadian", "كندا");
add("mx", "mexico", "mexican", "mexique");
add("ar", "argentina", "argentine", "argentinian");
add("au", "australia", "australian", "australie");
add("za", "south africa", "afrique du sud", "sudafrica");
add("xk", "kosovo");
add("cn", "china", "chinese", "chine");
add("jp", "japan", "japanese", "japon");
add("es", "la liga", "laliga");
add("it", "serie a", "serie b", "calcio");
add("de", "bundesliga");
add("fr", "ligue", "ligue 1", "ligue 2");
add("gb", "premier league", "efl");
add("nl", "eredivisie");
add("pt", "primeira liga", "liga portugal");
add("tr", "super lig");
["english", "spanish", "arabic", "arab", "persian", "latino", "africa", "asia", "europe"].forEach(
  (word) => names.delete(word)
);
const split = /[^0-9a-z\u0370-\u1fff]+/;
const world =
  /(?:^|\s)(?:international|world|worldwide|global|4k|sport|sports|internacional|monde|mundo)(?:$|\s)/;
function lookupCode(token) {
  if (!/^[A-Z]{2,3}$/.test(token) || blocked.has(token)) return "";
  return aliases[token] || (codes.has(token.toLowerCase()) ? token.toLowerCase() : "");
}
function lookupName(text) {
  const words = fold(text)
    .split(split)
    .filter(Boolean)
    .map((word) => word.replace(/([^0-9])\d+$/, "$1"));
  for (let n = 3; n > 0; n -= 1) {
    for (let i = 0; i + n <= words.length; i += 1) {
      const country = names.get(words.slice(i, i + n).join(" "));
      if (country) return country;
    }
  }
  return "";
}
export function flagCodeFor(title) {
  const parts = String(title || "")
    .split(/\s*[|–—:•·/]+\s*|\s+-\s+|\s+_\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return "";
  const first = parts.shift();
  const code =
    lookupCode(first) ||
    lookupCode(/^([A-Z]{2,3})[-_ ]/.exec(first)?.[1] || "") ||
    lookupName(first);
  if (code) return code;
  for (const part of parts) {
    const another = lookupName(part) || lookupCode(part);
    if (another) return another;
  }
  return world.test(fold(title).split(split).join(" ")) ? "*globe" : "";
}

export function countryFlagArtwork(code) {
  const bands = {
    fr: ["#0055a4", "#fff", "#ef4135"],
    it: ["#009246", "#fff", "#ce2b37"],
    de: ["#000", "#dc0000", "#ffce00"],
    es: ["#aa151b", "#f1bf00", "#aa151b"],
    nl: ["#ae1c28", "#fff", "#21468b"],
    ar: ["#75aadb", "#fff", "#75aadb"],
    be: ["#000", "#fae042", "#ed2939"],
    mx: ["#006847", "#fff", "#ce1126"],
    at: ["#ed2939", "#fff", "#ed2939"],
    ru: ["#fff", "#0039a6", "#d52b1e"]
  };
  const colors = bands[code];
  const vertical = ["fr", "it", "be", "mx"].indexOf(code) >= 0;
  const boxes = colors
    ?.map(
      (color, i) =>
        `<rect x="${vertical ? i * 14 : 0}" y="${vertical ? 0 : i * 14}" width="${vertical ? 14 : 42}" height="${vertical ? 42 : 14}" fill="${color}"/>`
    )
    .join("");
  const custom = {
    us: '<rect width="42" height="42" fill="#fff"/><path d="M0 3h42M0 15h42M0 27h42M0 39h42" stroke="#b22234" stroke-width="6"/><rect width="22" height="22" fill="#3c3b6e"/>',
    eu: '<rect width="42" height="42" fill="#003399"/><circle cx="21" cy="21" r="11" fill="none" stroke="#ffcc00" stroke-width="3" stroke-dasharray="2 4"/>',
    br: '<rect width="42" height="42" fill="#009c3b"/><path d="M3 21 21 8l18 13-18 13Z" fill="#ffdf00"/><circle cx="21" cy="21" r="8" fill="#002776"/>',
    ca: '<rect width="42" height="42" fill="#fff"/><path d="M0 0h9v42H0zM33 0h9v42h-9zM21 9l3 8 4-2-1 6 4 2-9 5v6h-2v-6l-9-5 4-2-1-6 4 2z" fill="#d80621"/>',
    jp: '<rect width="42" height="42" fill="#fff"/><circle cx="21" cy="21" r="10" fill="#bc002d"/>'
  }[code];
  return (
    boxes ||
    custom ||
    {
      gb: '<rect width="42" height="42" fill="#012169"/><path d="M0 0l42 42M42 0 0 42" stroke="#fff" stroke-width="8"/><path d="M0 0l42 42M42 0 0 42" stroke="#c8102e" stroke-width="3"/><path d="M21 0v42M0 21h42" stroke="#fff" stroke-width="11"/><path d="M21 0v42M0 21h42" stroke="#c8102e" stroke-width="6"/>',
      "gb-eng":
        '<rect width="42" height="42" fill="#fff"/><path d="M0 21h42M21 0v42" stroke="#c8102e" stroke-width="8"/>',
      "gb-sct":
        '<rect width="42" height="42" fill="#0065bd"/><path d="M0 0l42 42M42 0 0 42" stroke="#fff" stroke-width="8"/>'
    }[code] ||
    ""
  );
}

export function flagMarkup(countryCode) {
  const code = String(countryCode || "").toLowerCase();
  if (!/^[a-z]{2}(?:-[a-z]{3})?$/.test(code) && code !== "*globe") return "";
  const globe =
    '<circle cx="21" cy="21" r="17"/><ellipse cx="21" cy="21" rx="8" ry="17"/><path d="M4 21h34"/>';
  const art = countryFlagArtwork(code);
  return art || code === "*globe"
    ? `<svg viewBox="0 0 42 42"${art ? "" : ' fill="none" stroke="currentColor" stroke-width="3"'} aria-hidden="true">${art || globe}</svg>`
    : code.toUpperCase();
}

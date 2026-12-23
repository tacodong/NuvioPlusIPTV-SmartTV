// Android GuideStationIdentity.kt, UsStationAliases.kt and GuideStations.kt.
const countries = new Set(
  "ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw".split(
    " "
  )
);
const countryTag = /^\s*(?:\|([a-z]{2,3})\||\[([a-z]{2,3})\]|([a-z]{2,3})\s*(?:[:|]|\s-\s))\s*/;
const networks = "abc|cbs|nbc|fox|cw|pbs|univision|telemundo";
const networkName = new RegExp(`\\b(${networks})(?=\\s|[0-9(]|$)`);
const localGroup = new RegExp(
  `^(?:\\|na\\|\\s*)?(?:[^a-z0-9]+\\s*)?(?:usa\\s+|local\\s*-\\s*)?(?:${networks})(?:$|\\s+(?:network|hd|raw)\\b)`
);
const marketFirst = new RegExp(`,\\s*[a-z]{2}\\s+([kw][a-z]{3})\\s+(?:${networks})\\s+\\d{1,3}\\b`);
const numberedCall = new RegExp(
  `^(?:${networks})\\s+\\d{1,3}\\s+([kw][a-z]{3})\\s+\\(([a-z]+(?:\\s+[a-z]+)+)\\)`
);
const guideCall = new RegExp(
  `^(?:(?:${networks})\\d*)?([kw][a-z]{3})(?:-(?:dt|tv|ld|cd))?\\.us(?:\\d+|_locals\\d+)?$|^(?:loc\\.)+(?:${networks})\\s+\\(([kw][a-z]{3})\\)`
);
const quality =
  /\b(?:hd|fhd|uhd|sd|4k|8k|hevc|h\.?26[45]|1080[pi]|720p|2160p|\d{2,3}\s?fps|backup|bkp|bk|raw)\b/g;
const ambiguous =
  /^(?:(?:abc|cbs|nbc|fox|pbs|cw|the cw|my network tv|univision|telemundo|channel)(?:\s*\d+)?|\d+)$/;
const eventSlot = /^(?:stream|event|match|ppv|live)(?:\s*\d+)?$/;
const fold = (value) => {
  const text = String(value || "");
  return (text.normalize?.("NFKC") || text).trim().toLowerCase();
};

function country(tag) {
  const value = tag && (tag[1] || tag[2] || tag[3]);
  return value === "usa" ? "us" : value === "uk" ? "gb" : countries.has(value) ? value : null;
}

function affiliate(label, id, local) {
  const network = networkName.exec(label);
  if (!network || (!local && network.index !== 0)) return null;
  const marker =
    /[[(]([kw][a-z]{3})(?:-(?:dt|tv|ld|cd))?[\])]/.exec(label) ||
    (local && numberedCall.exec(label));
  const call = (marker || (local && marketFirst.exec(label)))?.[1];
  if (!call) return null;
  const fromId = guideCall.exec(id);
  if (fromId && (fromId[1] || fromId[2]) !== call) return null;
  if (/[kw][a-z]{3}(?:[-.]?(?:dt|tv|ld|cd)[2-9]|[-.][2-9])\.us(?:\d+|_locals\d+)?$/.test(id))
    return null;
  if (
    /\b(?:alt(?:ernate)?|plus|weather|news|radio|spanish|espanol|deportes|delayed|timeshift|subchannel|multicast|simulcast|dt[2-9])\b|\b\d{1,3}[.-]\d{1,2}\b|\+/.test(
      label
    )
  )
    return null;
  if (
    /\b(?:east|west|pacific|mountain|central)(?:\s+(?:hd|fhd|uhd|sd|raw|4k|\d{2,3}fps))*\s*$/.test(
      label
    )
  )
    return null;
  const rest = marker
    ? label.slice(0, marker.index) + label.slice(marker.index + marker[0].length)
    : label;
  const notes = /[[(]([^\])]+)[\])]/g;
  let note;
  while ((note = notes.exec(rest))) {
    const value = note[1].trim();
    if (
      !/^(?:hd|fhd|uhd|sd|raw|4k|bkp|bk|backup)$/.test(value) &&
      !(local && /^[adfhps]$/.test(value))
    )
      return null;
  }
  return `us-affiliate:${network[1]}:${call}`;
}

export function stationIdentity(channel) {
  let label = fold(channel.name);
  const tag = countryTag.exec(label);
  const labelCountry = country(tag);
  if (labelCountry) label = label.slice(tag[0].length);
  const group = fold(channel.group);
  const groupTag = countryTag.exec(group);
  const groupCountry = country(groupTag);
  const lane = groupCountry ? group.slice(groupTag[0].length) : group;
  const local = localGroup.test(lane);
  const nhl =
    /^(?:nhl package|(?:\|na\|\s*)?usa nhl)$/.test(lane) &&
    (groupCountry === "us" || /^(?:\|na\||usa )/.test(lane));
  const usaSports = /^(?:\|na\|\s*)?usa\s+sports(?:$|\s)/.test(group) && /^sp\s+-\s+/.test(label);
  let wrapped = null;
  if (/^at&t(?:$|\s)/.test(lane) && /^at&t\s*:\s*/.test(label)) {
    label = label.replace(/^at&t\s*:\s*/, "");
    wrapped = groupCountry;
  } else if (
    groupCountry === "us" &&
    /(?:^|\s)prime\s+(?:sports|live)(?:$|\s)/.test(lane) &&
    /^us-p\s*\|/.test(label)
  ) {
    label = label.replace(/^us-p\s*\|\s*/, "");
    wrapped = "us";
  } else if (usaSports) {
    label = label.replace(/^sp\s+-\s+/, "");
    wrapped = "us";
  }
  if (/(?:^|\s)sling\s+sports(?:$|\s)/.test(lane)) label = label.replace(/\s+\(s\)\s*$/, "");
  const guideId = String(channel.tvgId || "")
    .trim()
    .toLowerCase();
  const idSuffix = /\.([a-z]{2})$/.exec(guideId)?.[1];
  const idCountry = idSuffix === "uk" ? "gb" : idSuffix;
  const hint = labelCountry || idCountry || wrapped || (nhl ? "us" : local ? groupCountry : null);
  if (hint === "us") {
    label = label
      .replace(
        /^(?:at\s*&\s*t\s+)?sports\s*net\s+\[([a-z]+(?:\s+[a-z]+)*)\](?=\s|$)/,
        "sportsnet $1"
      )
      .replace(/^at\s*&\s*t\s+sports\s*net(?=\s)/, "sportsnet")
      .replace(/^(nhl network|nfl network)\s+\(us\)(?=\s|$)/, "$1")
      .replace(/^nfl\s*-\s*(?=nfl\s+red\s*zone\b)/, "");
    if (nhl) label = label.replace(/^nhl\s+team\s*\|\s*([a-z]+(?:\s+[a-z]+){1,4})$/, "nhl $1");
  }
  // A consumed left delimiter replaces Android's lookbehind on Chrome 38.
  const cleaned = label
    .replace(/[[\]()]/g, " ")
    .replace(/\+/g, " plus ")
    .replace(/(^|[^\d.])[257]\.[01](?![\d.])/g, "$1 ")
    .replace(quality, " ")
    .replace(/[^a-z0-9\s\u00c0-\uffef]|[\u2000-\u206f\u2190-\u2bff\u3000-\u303f\ud800-\udfff]/g, "")
    .trim()
    .replace(/\s+/g, " ");
  const suffix = /^(?:espn usa|fox sports [12] usa?)$/.test(cleaned) ? "us" : null;
  const region = hint || suffix;
  if (
    cleaned.length < 2 ||
    [labelCountry, idCountry, wrapped, suffix].some((value) => value && value !== region)
  )
    return null;
  const timeFeed = /(?:east|west)(?=$|[.\-_])/.exec(guideId)?.[0] || "";
  const common = {
    "espn 2": "espn2",
    "espn u": "espnu",
    "espn news": "espnnews",
    espnews: "espnnews"
  };
  const us = {
    "espn 1": "espn",
    espn1: "espn",
    "espn usa": "espn",
    "fox news channel": "fox news",
    "nbc golf": "golf channel",
    "nbc golf channel": "golf channel",
    fs1: "fox sports 1",
    "fox sports 1 us": "fox sports 1",
    "fox sports 1 usa": "fox sports 1",
    fs2: "fox sports 2",
    "fox sports 2 us": "fox sports 2",
    "fox sports 2 usa": "fox sports 2"
  };
  const alias = (table) =>
    Object.prototype.hasOwnProperty.call(table, cleaned) ? table[cleaned] : null;
  const cbsSports =
    usaSports &&
    cleaned === "cbs sports" &&
    /^(?:cbssportsnetwork\.us|us-cbs sports network usa)$/.test(guideId);
  const name =
    (region === "us" && affiliate(label, guideId, local)) ||
    alias(common) ||
    (region === "us" && alias(us)) ||
    (cbsSports ? "cbs sports network" : cleaned);
  return { name, region, timeFeed, guideId };
}

export const feedKey = ({ source, channel }) => `livetv:${source.id}:${channel.id}`;

// Only retain candidates for the current station, not a second copy of the catalog.
export function matchingFeeds(current, catalogs) {
  const identity = stationIdentity(current.channel);
  if (!identity || eventSlot.test(identity.name)) return [];
  const candidates = [];
  const regions = new Set();
  if (identity.region) regions.add(identity.region);
  for (const { source, channels } of catalogs) {
    for (const channel of channels) {
      const other = stationIdentity(channel);
      if (other?.name !== identity.name) continue;
      if (other.region) regions.add(other.region);
      candidates.push({ feed: { source, channel }, identity: other });
    }
  }
  const seen = new Set([feedKey(current)]);
  const alternatives = candidates
    .filter(({ feed, identity: other }) => {
      const key = feedKey(feed);
      if (seen.has(key) || other.timeFeed !== identity.timeFeed) return false;
      if (regions.size > 1 && other.region !== identity.region) return false;
      if (
        ambiguous.test(identity.name) &&
        (!identity.guideId || identity.guideId !== other.guideId)
      )
        return false;
      seen.add(key);
      return true;
    })
    .map(({ feed }) => feed);
  return alternatives
    .filter((feed) => feed.source.id !== current.source.id)
    .concat(alternatives.filter((feed) => feed.source.id === current.source.id));
}

export function feedQuality(name) {
  return /\b(?:8k|4k|uhd|fhd|hd|sd|2160p|1080[pi]|720p)\b/i.exec(name)?.[0].toUpperCase() || "";
}

// After the shared engine exhausts its own recovery, give a feed one clean retry,
// then advance without cycling through already failed feeds on this tune.
export function nextFeedAfterFailure(current, alternatives, previous = {}) {
  const key = feedKey(current);
  const tried = previous.tried || [];
  if (previous.retry !== key) return { feed: current, state: { retry: key, tried } };
  const exhausted = tried.concat(key);
  const feed = alternatives.find((entry) => !exhausted.includes(feedKey(entry)));
  return feed ? { feed, state: { retry: null, tried: exhausted } } : null;
}

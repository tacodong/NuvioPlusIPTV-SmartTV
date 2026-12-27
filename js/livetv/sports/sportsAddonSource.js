// Installed, enabled Stremio sports add-ons; no built-in endpoint or app key.
// Like Android, inspect listings first and resolve streams only for a game the
// viewer opens. Metadata/streams stay in memory, never the public disk cache.
import { fetchText } from "../data/xtreamClient.js";
import { allLeagues, hasWord, norm } from "./sportsCatalog.js";
import { GameState, parseIso } from "./sportsFeeds.js";
import { createFeedCache, HOUR, MINUTE } from "./sportsFeedPolicy.js";
import { channelQuality, cleanTitle, SPORTS_ADDON_SOURCE } from "./sportsMatcher.js";
import { rows, text } from "./sportsOtherFeeds.js";
import { javaHash } from "./sportsTeamColors.js";

export const ADDON_SOURCE = SPORTS_ADDON_SOURCE;
const PREFIX = /^https?:\/\//i;
const NOW_CATALOG = /live|today|event|match|game|fixture|upcoming|tonight|ppv|pay per view/i;
const VOD_CATALOG = /replay|recap|highlight|catch ?up|catch-up/i;
const SKIP = /iptv|channel|24\/7|news|vod|music|radio|live ?tv/i;
const DONATION = /support us|donat|ko-fi|kofi|patreon|buy me a coffee/i;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const ZONES = {
  UTC: 0,
  GMT: 0,
  BST: 1,
  CET: 1,
  CEST: 2,
  ET: -5,
  EST: -5,
  EDT: -4,
  CT: -6,
  CST: -6,
  CDT: -5,
  MT: -7,
  MST: -7,
  MDT: -6,
  PT: -8,
  PST: -8,
  PDT: -7,
  IST: 5.5,
  JST: 9,
  AEST: 10,
  AEDT: 11,
  NZST: 12,
  NZDT: 13
};
const get = createFeedCache(async (url) => JSON.parse(await fetchText(url)));
const enc = (v) => encodeURIComponent(v);

export function sportsCatalogs(addon, replay = false) {
  const candidates = rows(addon.catalogs).filter(
    (c) =>
      c.id &&
      c.apiType &&
      !/^(movie|series|anime)$/i.test(c.apiType) &&
      !rows(c.extra).some((e) => e.isRequired && !(replay && /^(genre|skip)$/i.test(e.name)))
  );
  if (replay) return candidates.filter((c) => VOD_CATALOG.test(`${c.id} ${c.name}`)).slice(0, 6);
  const nonVod = candidates.filter(
    (c) => !VOD_CATALOG.test(`${c.id} ${c.name}`) && !SKIP.test(`${c.id} ${c.name}`)
  );
  const strong = nonVod.filter((c) => NOW_CATALOG.test(`${c.id} ${c.name}`));
  return (strong.length ? strong : nonVod.filter((c) => /^(sport|sports)$/i.test(c.apiType))).slice(
    0,
    6
  );
}
function urlFor(addon, resource, type, id, args = "") {
  const base = text(addon.baseUrl);
  if (!PREFIX.test(base)) return null;
  const queryAt = base.indexOf("?");
  const path = (queryAt < 0 ? base : base.slice(0, queryAt))
    .replace(/(?:\/manifest\.json)?\/+$/, "")
    .replace(/\/manifest\.json$/, "");
  return `${path}/${resource}/${enc(type)}/${enc(id)}${args}.json${queryAt < 0 ? "" : base.slice(queryAt)}`;
}
function zoneOffset(zone) {
  if (!zone) return 0;
  const offset = /^([+-])(\d\d):?(\d\d)$/.exec(zone);
  if (offset) return (offset[1] === "-" ? -1 : 1) * (Number(offset[2]) + Number(offset[3]) / 60);
  return ZONES[zone.toUpperCase()];
}
export function addonTime(strings) {
  const values = strings.map(text).filter(Boolean);
  for (const s of values) {
    const iso = /\b(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)?/i.exec(
      s
    );
    if (iso) {
      const offset = zoneOffset(iso[3] === "Z" ? "UTC" : iso[3]);
      const ms = parseIso(`${iso[1]}T${iso[2]}Z`);
      if (ms != null && offset != null) return { startMs: ms - offset * HOUR, hasTime: true };
    }
    const stamp =
      /\b(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})\s*[·,–—-]?\s*(\d\d?):(\d\d)\s+([a-z]{2,5}|[+-]\d\d:?\d\d)\b/i.exec(
        s
      );
    if (stamp) {
      const month = MONTHS.indexOf(stamp[2].toLowerCase()),
        offset = zoneOffset(stamp[6]);
      if (month >= 0 && offset != null)
        return {
          startMs:
            Date.UTC(
              Number(stamp[3]),
              month,
              Number(stamp[1]),
              Number(stamp[4]),
              Number(stamp[5])
            ) -
            offset * HOUR,
          hasTime: true
        };
    }
  }
  for (const s of values) {
    const iso = /\b(\d{4}-\d\d-\d\d)\b/.exec(s);
    if (iso) return { startMs: parseIso(`${iso[1]}T12:00Z`), hasTime: false };
    const day = /\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3})[a-z]*\.?,?\s+(\d{4})\b/i.exec(s);
    const month = /\b([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/i.exec(s);
    const name = day?.[2] || month?.[1];
    const index = name ? MONTHS.indexOf(name.toLowerCase()) : -1;
    const number = Number(day?.[1] || month?.[2]);
    if (index >= 0 && number >= 1 && number <= 31)
      return {
        startMs: Date.UTC(Number(day?.[3] || month?.[3]), index, number, 12),
        hasTime: false
      };
  }
  return { startMs: null, hasTime: false };
}
const matchWords = (t) =>
  [t.name, t.fullName, t.location, t.abbr].map((s) => norm(s).trim()).filter((s) => s.length >= 3);
export function addonMatches(event, game, replay, now) {
  const title = norm(game.name);
  if (event.home && event.away) {
    const teamIn = (side, t) => matchWords(side.team).some((w) => hasWord(t, w));
    const sides = title
      .trim()
      .split(/ (?:at|vs|v|versus) /)
      .map(norm);
    const [left, right] = sides;
    if (sides.length === 2) {
      if (!(
        (teamIn(event.home, left) && teamIn(event.away, right)) ||
        (teamIn(event.away, left) && teamIn(event.home, right))
      ))
        return false;
    } else if (!(teamIn(event.home, title) && teamIn(event.away, title))) return false;
  } else {
    const words = Array.from(
      new Set(
        norm(event.title)
          .trim()
          .split(" ")
          .filter((w) => w.length >= 4)
      )
    );
    const hits = words.filter((w) => hasWord(title, w)).length;
    if (hits < 2 || hits * 10 < words.length * 6) return false;
  }
  return game.startMs != null && event.hasTime
    ? Math.abs(game.startMs - event.startMs) <= (!game.hasTime ? 30 : replay ? 36 : 5) * HOUR
    : Math.abs(now - event.startMs) <= (replay ? 240 : 20) * HOUR;
}
export function parseAddonGames(addon, catalog, root) {
  return rows(root?.metas)
    .filter((m) => text(m.id) && text(m.name))
    .map((m) => ({
      addon,
      id: text(m.id),
      type: text(m.type) || catalog.apiType,
      name: cleanTitle(m.name),
      ...addonTime([m.description, m.releaseInfo, m.released, m.name]),
      poster: text(m.poster)
    }));
}
function catalogArgs(catalog, event, search) {
  const values = [];
  const genre = rows(catalog.extra).find((e) => e.name === "genre" && e.isRequired);
  if (genre) {
    const sport = allLeagues().find((l) => l.id === event?.leagueId)?.sport;
    const words = {
      FOOTBALL: ["football", "soccer"],
      AMERICAN_FOOTBALL: ["american football", "nfl"],
      RACING: ["racing", "motorsport"],
      AUSSIE_RULES: ["aussie rules", "afl"]
    };
    const wanted = (words[sport] || [String(sport || "").toLowerCase()]).concat("all");
    const option = wanted
      .map((w) => rows(genre.options).find((v) => String(v).toLowerCase() === w))
      .find(Boolean);
    if (!option) return null;
    values.push(`genre=${enc(option)}`);
  }
  if (search) values.push(`search=${enc(search)}`);
  return values.length ? `/${values.join("&")}` : "";
}
async function readGames(addon, catalog, replay, event, search) {
  const args = catalogArgs(catalog, event, search);
  const url = args == null ? null : urlFor(addon, "catalog", catalog.apiType, catalog.id, args);
  return url
    ? parseAddonGames(
        addon,
        catalog,
        await get(url, replay ? 10 * MINUTE : 90000).catch(() => null)
      )
    : [];
}
async function enabledAddons() {
  const { addonRepository } = await import("../../data/repository/addonRepository.js");
  return rows(await addonRepository.getInstalledAddons({ staleWhileRevalidate: true })).filter(
    (a) => PREFIX.test(a.baseUrl || "")
  );
}
// Your add-ons with live games, by name (Android liveStreamAddonNames).
export async function liveAddonNames() {
  const names = (await enabledAddons())
    .filter((addon) => sportsCatalogs(addon).length)
    .map((addon) => addon.displayName || addon.name)
    .filter(Boolean);
  return Array.from(new Set(names));
}
export async function findAddonMatches(event, now = Date.now()) {
  if (!event || event.state === GameState.OFF) return [];
  const replay = event.state === GameState.POST;
  if (!replay && Math.abs(event.startMs - now) > 20 * HOUR) return [];
  if (replay && now - event.startMs > 10 * 24 * HOUR) return [];
  const addons = await enabledAddons();
  const sets = await Promise.all(
    addons.map(async (addon) => {
      const catalogs = sportsCatalogs(addon, replay);
      const pages = await Promise.all(catalogs.map((c) => readGames(addon, c, replay, event)));
      const belongs = (g) => addonMatches(event, g, replay, now);
      let games = [].concat(...pages).filter(belongs);
      if (!games.length) {
        const query = [event.home?.team?.name, event.away?.team?.name].filter(Boolean);
        if (!query.length) query.push(event.title.slice(0, 30));
        const searches = [];
        catalogs
          .filter((c) => rows(c.extra).some((e) => e.name === "search"))
          .forEach((c) =>
            query.forEach((q) => searches.push(readGames(addon, c, replay, event, q)))
          );
        games = [].concat(...(await Promise.all(searches))).filter(belongs);
      }
      const distinct = Array.from(
        new Map(games.map((g) => [`${g.type}|${g.id}`, g])).values()
      ).slice(0, 3);
      const streams = await Promise.all(
        distinct.map(async (g) => {
          const url = urlFor(addon, "stream", g.type, g.id);
          if (!url) return [];
          const root = await get(url, replay ? 10 * MINUTE : 90000).catch(() => null);
          const seen = new Set();
          return rows(root?.streams)
            .map((s, i) => {
              const url = text(s.url),
                info = [s.name, s.title, s.description].filter(Boolean).join(" ");
              if (!PREFIX.test(url) || DONATION.test(info) || seen.has(url)) return null;
              seen.add(url);
              const group = addon.displayName || addon.name;
              const name =
                [s.name, s.title || text(s.description).split("\n")[0]]
                  .filter(Boolean)
                  .join(" · ")
                  .slice(0, 70) || group;
              const id = `addon:${(javaHash(addon.baseUrl) >>> 0).toString(16)}:${g.id}:${i}`;
              const channel = {
                id,
                sourceId: ADDON_SOURCE,
                sourceName: group,
                name,
                url,
                logo: addon.logo,
                group,
                groupId: ADDON_SOURCE,
                requestHeaders: s.behaviorHints?.proxyHeaders?.request || null
              };
              return {
                channel,
                score: 100,
                how: `From ${group}`,
                program: null,
                quality: channelQuality(info),
                catchup: replay
              };
            })
            .filter(Boolean);
        })
      );
      return [].concat(...streams).slice(0, 12);
    })
  );
  return [].concat(...sets);
}

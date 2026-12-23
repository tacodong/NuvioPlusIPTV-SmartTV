// Finished-game clips from the keyless providers in Android's SportsVideos.kt.
import { withRequestTimeout } from "../../core/network/requestTimeout.js";
import { leagueOf, norm } from "./sportsCatalog.js";
import { ESPN, easternDayKey, parseIso } from "./sportsFeeds.js";

const HOUR = 3600000;
const DAY = 24 * HOUR;
const MLB = "https://statsapi.mlb.com/api/v1/";
const LABELS = {
  replay: "Replay",
  condensed: "Condensed game",
  recap: "Recap",
  highlights: "Highlights",
  play: "Play"
};
const KINDS = Object.keys(LABELS);
const SOURCES = ["NHL", "MLB", "ESPN", "YouTube"];
const list = (value) => (Array.isArray(value) ? value : []);
const clean = (value) => String(value == null ? "" : value).trim();
const https = (value) => (/^https:\/\/[^\s/]+\/\S+$/i.test(clean(value)) ? clean(value) : "");
const joined = (value) => norm(value).replace(/ /g, "");

export function youtubeId(value) {
  return (
    /^https:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})(?:[?&#/]|$)/i.exec(
      clean(value)
    )?.[1] || ""
  );
}

function video(provider, id, title, kind, seconds, urls, thumbnail = "") {
  if (!title || !urls.length) return null;
  return {
    id: `${provider.toLowerCase()}:${id || urls[0]}`,
    title,
    kind,
    from: provider,
    seconds: Number(seconds) > 0 ? Math.floor(seconds) : null,
    url: urls[0],
    urls,
    thumbnail,
    ytId: youtubeId(urls[0]),
    short: /youtube\.com\/shorts\//i.test(urls[0])
  };
}

export function replayDetail(row) {
  const seconds = row.seconds;
  const remainder = seconds % 60;
  const clock = seconds
    ? `${Math.floor(seconds / 60)}:${remainder < 10 ? "0" : ""}${remainder}`
    : "";
  return [LABELS[row.kind], row.from, clock].filter(Boolean).join(" · ");
}

function distance(image) {
  return image.width > 0 && image.height > 0
    ? Math.abs(image.width - 440) + Math.abs(image.height - 248)
    : 1e6;
}

export function parseEspnReplays(root) {
  return list(root?.videos)
    .map((v) => {
      const title = clean(v?.headline);
      const src = v?.links?.source;
      const urls = [src?.HLS?.href, src?.HD?.href, src?.href].map(https).filter(Boolean);
      const kind = /condensed/i.test(title)
        ? "condensed"
        : /recap/i.test(title)
          ? "recap"
          : /game highlight/i.test(v?.tracking?.coverageType || "") ||
              /game highlights/i.test(title)
            ? "highlights"
            : "play";
      const thumbnail =
        (Array.isArray(v?.thumbnail) ? v.thumbnail.slice() : [v?.thumbnail])
          .map((image) => ({
            url: https(typeof image === "string" ? image : image?.href),
            width: Number(image?.width),
            height: Number(image?.height)
          }))
          .filter((image) => image.url)
          .sort((a, b) => distance(a) - distance(b))[0]?.url || "";
      return video("ESPN", v?.id, title, kind, v?.duration, Array.from(new Set(urls)), thumbnail);
    })
    .filter(Boolean);
}

function sameTeam(side, name) {
  const n = joined(name);
  return Boolean(
    n &&
    [side?.team?.name, side?.team?.fullName].some((value) => {
      const t = joined(value);
      return t && (t === n || t.slice(-n.length) === n || n.slice(-t.length) === t);
    })
  );
}

export function findMlbGame(ev, root) {
  // Same matchup can play twice. Keep Brian's five-hour window, then take the nearest start.
  let best = null;
  let distance = Infinity;
  list(root?.dates).forEach((date) =>
    list(date?.games).forEach((game) => {
      const start = parseIso(game?.gameDate);
      const diff = start == null ? 5 * HOUR : Math.abs(start - ev.startMs);
      if (
        game?.gamePk > 0 &&
        (start == null || diff < 5 * HOUR) &&
        diff < distance &&
        sameTeam(ev.away, game.teams?.away?.team?.name) &&
        sameTeam(ev.home, game.teams?.home?.team?.name)
      ) {
        best = game.gamePk;
        distance = diff;
      }
    })
  );
  return best;
}

export function parseMlbReplays(root) {
  return list(root?.highlights?.highlights?.items)
    .map((item) => {
      const title = clean(item?.title) || clean(item?.headline);
      const keys = list(item?.keywordsAll).map((key) => clean(key?.value).toLowerCase());
      const kind =
        /^condensed game/i.test(title) || keys.some((key) => key.indexOf("condensed") !== -1)
          ? "condensed"
          : keys.some((key) => key === "game-recap" || key === "mlbcom_game_recap")
            ? "recap"
            : "play";
      const copies = list(item?.playbacks).filter((copy) => https(copy?.url));
      const hls = copies.find((copy) => /\.m3u8/i.test(copy.url));
      const mp4 =
        copies.find((copy) => /^mp4avc$/i.test(copy.name)) ||
        copies.find((copy) => /\.mp4/i.test(copy.url));
      const clock = clean(item?.duration);
      const seconds = /^\d+(?::\d+)*$/.test(clock)
        ? clock.split(":").reduce((acc, n) => acc * 60 + Number(n), 0)
        : null;
      return video(
        "MLB",
        item?.id,
        title,
        kind,
        seconds,
        Array.from(new Set([hls?.url, mp4?.url].map(https).filter(Boolean)))
      );
    })
    .filter(Boolean);
}

export function mergeReplays(rows) {
  const seen = new Set();
  const sourceOrder = (source) =>
    SOURCES.indexOf(source) === -1 ? SOURCES.length : SOURCES.indexOf(source);
  const deduped = rows.filter((row) => {
    const key = row.ytId || row.url;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  let plays = 0;
  return deduped
    .map((row, index) => ({ row, index }))
    .sort(
      (a, b) =>
        KINDS.indexOf(a.row.kind) - KINDS.indexOf(b.row.kind) ||
        sourceOrder(a.row.from) - sourceOrder(b.row.from) ||
        a.index - b.index
    )
    .map(({ row }) => row)
    .filter((row) => row.kind !== "play" || ++plays <= 30);
}

async function json(url) {
  return withRequestTimeout(async (signal) => {
    const response = await fetch(url, { credentials: "omit", signal });
    if (!response.ok) throw new Error("Replay provider unavailable");
    return response.json();
  }, 12000);
}

async function mlbReplays(ev) {
  for (const offset of [0, -1]) {
    const day = easternDayKey(ev.startMs + offset * DAY).replace(
      /^(\d{4})(\d{2})(\d{2})$/,
      "$1-$2-$3"
    );
    const game = findMlbGame(ev, await json(`${MLB}schedule?sportId=1&date=${day}`));
    if (game) return parseMlbReplays(await json(`${MLB}game/${Number(game)}/content`));
  }
  return [];
}

// A summary can redirect to or contain a different event. Check its identity
// rather than treating the requested URL as proof of what was returned.
export function replaySummaryMatches(ev, root) {
  if (!ev?.espnId) return false;
  const id = String(ev.espnId);
  const header = root?.header;
  if (header?.id != null) return String(header.id) === id;
  return list(header?.competitions).some((competition) => String(competition?.id) === id);
}

export async function fetchReplays(ev) {
  const league = leagueOf(ev.leagueId);
  const path = league?.espnPath || league?.id || (ev.espnId ? ev.leagueId : "");
  const espn =
    ev.espnId && /^[\w.-]+\/[\w.-]+$/.test(path)
      ? json(`${ESPN}${path}/summary?event=${encodeURIComponent(ev.espnId)}`).then((root) =>
          replaySummaryMatches(ev, root) ? parseEspnReplays(root) : []
        )
      : null;
  const mlb = ev.leagueId === "baseball/mlb" ? mlbReplays(ev) : null;
  let failed = false;
  const safe = (task) =>
    task
      ? task.catch(() => {
          failed = true;
          return [];
        })
      : [];
  const [leagueRows, espnRows] = await Promise.all([safe(mlb), safe(espn)]);
  const kept = leagueRows.some((row) => row.kind === "play")
    ? espnRows.filter((row) => row.kind !== "play")
    : espnRows;
  return { rows: mergeReplays(leagueRows.concat(kept)), failed };
}

// Music (fork): words in time with the song from LRCLIB, a free community
// database, after Android's LrcLib.kt; without the timing from YouTube Music.
import { askHelper } from "../nutube/youtubeClient.js";

const API = "https://lrclib.net/api";
const CLOSE_SECONDS = 4;

/** Titles as LRCLIB knows them, without "(Official Video)" and the like. */
export function cleanTitle(title) {
  return String(title || "")
    .replace(
      /\s*[([][^)\]]*\b(official|video|audio|lyrics?|visuali[sz]er|remaster(ed)?|hd|4k|from)\b[^)\]]*[)\]]/gi,
      ""
    )
    .replace(/\s*\|.*$/, "")
    .trim();
}

export function cleanArtist(artist) {
  return String(artist || "")
    .split(/,| & | feat\.? | ft\.? /i)[0]
    .replace(/ - Topic$/, "")
    .trim();
}

/** "[01:02.50] words" lines, in order: [{ at, text }]. */
export function parseLrc(lrc) {
  const lines = [];
  String(lrc || "")
    .split(/\r?\n/)
    .forEach((line) => {
      const stamps = line.match(/\[\d+:\d\d(\.\d+)?\]/g) || [];
      const text = line.replace(/\[[^\]]*\]/g, "").trim();
      stamps.forEach((stamp) => {
        const [minutes, seconds] = stamp.slice(1, -1).split(":").map(Number);
        lines.push({ at: minutes * 60 + seconds, text });
      });
    });
  return lines.sort((a, b) => a.at - b.at);
}

/** Which line is being sung: -1 before the first. */
export function lineAt(lines, seconds) {
  let found = -1;
  for (let i = 0; i < lines.length && lines[i].at <= seconds + 0.2; i += 1) found = i;
  return found;
}

/** The closest match in length: another edit of the song would drift. */
export function closestLyrics(hits, seconds) {
  const usable = (Array.isArray(hits) ? hits : []).filter((hit) => hit?.syncedLyrics);
  usable.sort((a, b) => Math.abs(a.duration - seconds) - Math.abs(b.duration - seconds));
  const best = usable[0];
  return best && Math.abs(best.duration - seconds) <= CLOSE_SECONDS ? best.syncedLyrics : "";
}

async function read(path, params) {
  const query = Object.keys(params)
    .map((name) => `${name}=${encodeURIComponent(params[name])}`)
    .join("&");
  const { status, body } = await askHelper(`${API}/${path}?${query}`);
  return status === 200 ? JSON.parse(body) : null;
}

/** Timed lines, or [] when nobody has added them. */
export async function timedLyrics(song, seconds) {
  const words = {
    track_name: cleanTitle(song.title),
    artist_name: cleanArtist(song.artist)
  };
  if (!words.track_name || !words.artist_name || !seconds) return [];
  const exact = await read("get", { ...words, duration: Math.round(seconds) }).catch(() => null);
  const lrc = exact?.syncedLyrics || closestLyrics(await read("search", words), seconds);
  return parseLrc(lrc);
}

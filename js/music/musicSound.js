// Music (fork): finds the sound-only playlist in the list YouTube gives for a video.

import { soundRank } from "../nutube/youtubePlaylist.js";

/** The best sound, or the smallest to save data. "" when there's only video with sound in it. */
export function soundOnlyPlaylist(master, smallest = false) {
  const found = [];
  const groups = {};
  String(master || "")
    .split(/\r?\n/)
    .forEach((line) => {
      const value = (name) =>
        (new RegExp(`[:,]${name}=(?:"([^"]*)"|([^,]*))`).exec(line) || []).slice(1).join("");
      if (line.startsWith("#EXT-X-MEDIA:") && value("TYPE") === "AUDIO" && value("URI"))
        found.push({
          url: value("URI"),
          group: value("GROUP-ID"),
          rank: soundRank(line)
        });
      // Which kind of sound a group has: mp4a.40.2 is the better one, 40.5 the small one.
      if (line.startsWith("#EXT-X-STREAM-INF:"))
        groups[value("AUDIO")] = /mp4a\.40\.2/.test(value("CODECS")) ? 2 : 1;
    });
  // Dubbed videos have a track for each language: only the song's own.
  const top = Math.min(...found.map((entry) => entry.rank));
  const usable = found.filter((entry) => entry.rank === top);
  usable.sort((a, b) => (groups[b.group] || 0) - (groups[a.group] || 0));
  const best = usable[smallest ? usable.length - 1 : 0];
  return best ? best.url : "";
}

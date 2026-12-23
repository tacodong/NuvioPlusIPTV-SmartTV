// Calendar (Nuvio + IPTV): which of your channels an episode is on, from the
// Live TV guide. Ported from the Android app (CalendarRepository.withGuide).
// Works through the channels a slice at a time so the remote keeps answering,
// and keeps one small record per match, never the channel or its programmes.

import { titleMarks } from "../data/titleMarks.js";
import { calendarItemKey } from "../../core/calendar/calendarDays.js";
import { localDateKey } from "../../core/util/episodeReleaseDate.js";

const MINUTE = 60000;
// Around the first airing; a later feed (West Coast) up to about 3 hours after.
const EARLY_MS = 75 * MINUTE;
const LATE_MS = 200 * MINUTE;
const SLICE = 400;

function words(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\uffff]+/g, "");
}

// A show's name without what guides add to it: the episode, the year, "New:".
export function cleanShowName(title) {
  const text = titleMarks(title)
    .title.replace(/\bS\d{1,2}\s*[ .-]?\s*E\d{1,3}\b.*$/i, "")
    .replace(/\b\d{1,2}x\d{1,3}\b.*$/i, "")
    .replace(
      /\s*[([]((19|20)\d{2}|new|hd|fhd|uhd|4k|live|premiere|finale|us|uk|ca|au|nz|ie)[)\]]/gi,
      ""
    )
    .replace(/^(new|premiere|season premiere|series premiere|new episode)\s*[:\-|]\s*/i, "")
    .replace(/\s*[-|]\s*(new|hd|premiere|new episode|season finale|series finale)\s*$/i, "")
    .split(": ")[0]
    .split(" - ")[0]
    .split(" | ")[0];
  return words(text).replace(/^the/, "");
}

// Episodes dated without a time come as midnight UTC: the hour means nothing.
export function hasAirTime(item) {
  if (item?.kind === "game") return item.hasTime !== false;
  return /[T ]\d{2}:\d{2}/.test(String(item?.released || "")) &&
    !/[T ]00:00(:00(\.0+)?)?(Z|\+00:?00)?$/.test(String(item.released))
    ? true
    : false;
}

// How well a programme fits an episode: a score, or null when it isn't it.
export function programmeFit(item, programme) {
  const episodeTitle = words(item.episodeTitle);
  const subtitle = words(programme.subtitle);
  const comparable = episodeTitle.length >= 4 && subtitle.length >= 4;
  const sameEpisode = comparable && subtitle.indexOf(episodeTitle) !== -1;
  // Another episode at that time is a rerun, not tonight's.
  if (comparable && !sameEpisode) return null;
  const isNew = titleMarks(programme.title).isNew;
  const bonus = (sameEpisode ? 200 : 0) + (isNew ? 50 : 0);
  const off = programme.start - item.releaseTimestamp;
  const near = off >= -EARLY_MS && off <= LATE_MS;
  const nearScore =
    bonus - (off > EARLY_MS ? 300 : 0) - Math.min(75, Math.round(Math.abs(off) / MINUTE));
  if (hasAirTime(item)) return near ? nearScore : null;
  // Midnight UTC is either only a date, or a real time (7 PM Eastern). Near it
  // or marked as the new one on that day will do.
  if (near && /T/.test(String(item.released))) return nearScore;
  if (!bonus || !item.date) return null;
  return localDateKey(new Date(programme.start)) === localDateKey(item.date) ? bonus : null;
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Map of calendar item key -> { channelId, name, logo, start, end }, best
 * channel for each. null when isCurrent() stopped being true on the way.
 */
export async function matchCalendarChannels({
  items,
  channels,
  programmesFor,
  isHidden = () => false,
  isFavorite = () => false,
  isCurrent = () => true
}) {
  const wanted = new Map();
  const hints = new Set();
  (items || []).forEach((item) => {
    if (item.kind === "game") return;
    const name = cleanShowName(item.name);
    if (name.length < 2) return;
    if (!wanted.has(name)) wanted.set(name, []);
    wanted.get(name).push(item);
    const longest = String(item.name)
      .toLowerCase()
      .split(/[^a-z0-9\u00c0-\uffff]+/)
      .sort((a, b) => b.length - a.length)[0];
    if (longest) hints.add(longest);
  });
  const found = new Map();
  if (!wanted.size || !hints.size) return found;
  // One quick look at each title first: working out a clean name is slow.
  const hint = new RegExp(Array.from(hints).join("|"), "i");
  for (let index = 0; index < channels.length; index += 1) {
    if (index && index % SLICE === 0) {
      await pause();
      if (!isCurrent()) return null;
    }
    const channel = channels[index];
    const programmes = programmesFor(channel);
    if (!programmes || !programmes.length) continue;
    for (const programme of programmes) {
      if (!hint.test(programme.title)) continue;
      const matches = wanted.get(cleanShowName(programme.title));
      if (!matches) continue;
      for (const item of matches) {
        const fit = programmeFit(item, programme);
        if (fit == null || isHidden(channel)) continue;
        const score =
          fit +
          (isFavorite(channel) ? 40 : 0) +
          (/\b(fhd|hd|1080|4k|uhd)\b/i.test(channel.name) ? 5 : 0);
        const key = calendarItemKey(item);
        if (found.has(key) && found.get(key).score >= score) continue;
        found.set(key, {
          score,
          channelId: channel.id,
          name: channel.name,
          logo: channel.logo || "",
          start: programme.start,
          end: programme.end
        });
      }
    }
  }
  return isCurrent() ? found : null;
}

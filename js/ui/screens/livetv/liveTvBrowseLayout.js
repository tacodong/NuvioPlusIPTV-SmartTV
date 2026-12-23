import { countryFlagArtwork, flagCodeFor } from "../../components/countryFlags.js";

export const MINUTE = 60000;
const HALF_HOUR = 30 * MINUTE;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function minuteScale(width, channelWidth) {
  return clamp((width - channelWidth) / 195, 3.4 * 1.416, 6.5 * 1.416);
}

export function initialGuideStart(now, start = now) {
  const snapped = Math.floor(Math.max(now - 120 * MINUTE, start) / HALF_HOUR) * HALF_HOUR;
  return Math.max(snapped, Math.ceil((now - 120 * MINUTE) / HALF_HOUR) * HALF_HOUR);
}

export function guideFlagArtwork(title) {
  if (/^\s*(?:\ud83c[\udde6-\uddff]){2}|^\s*\ud83c\udff4/.test(title)) return "";
  return countryFlagArtwork(flagCodeFor(title));
}

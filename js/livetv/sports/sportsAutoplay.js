// Sports (Nuvio + IPTV): Game Autoplay, OK on a live game goes straight to a
// channel (Android sports/SportsAutoplay.kt and SportsViewModel.autoplaySource).

import { ProbeStatus, sportsGameChannelRows } from "./sportsProbe.js";
import { isPicked } from "./sportsChannelSort.js";

export const AUTOPLAY_CHECK_MS = 7000;

export function autoplayWindow(count) {
  return Math.min(20000, AUTOPLAY_CHECK_MS * Math.max(1, Math.min(5, count)) + 1000);
}

function distinct(matches) {
  const seen = new Set();
  return (matches || []).filter((m) => {
    if (!m || !m.channel || seen.has(m.channel.id)) return false;
    seen.add(m.channel.id);
    return true;
  });
}

export function autoplayCandidates(matches, sort) {
  const list = distinct(matches);
  return sort && sort.enabled ? sort.ordered(list, () => 0) : list;
}

/** The best channel whose check worked; your own pick for the game wins. */
export function pickWorking(ranked, checks, sort, mayPlay) {
  const working = ranked.filter((m) => {
    const check = checks.get(m.channel.id);
    return Boolean(check && check.status === ProbeStatus.WORKING && !check.failedOver);
  });
  const own = working.find((m) => isPicked(m) && mayPlay(m.channel));
  if (own) return own;
  const rows = sportsGameChannelRows(
    working.map((m) => [m]),
    checks,
    true,
    true,
    sort
  );
  const row = rows.find((r) => mayPlay(r[0].channel));
  return row ? row[0] : null;
}

/**
 * The channel to start, or null to open the game page instead.
 * check(channels, windowMs) resolves to a Map of channel id -> check result.
 */
export async function autoplayChoice({
  matches,
  previousId = null,
  mode,
  limit,
  sort,
  check,
  mayPlay = () => true
}) {
  const ranked = autoplayCandidates(matches, sort);
  const previous = previousId
    ? ranked.find((m) => m.channel.id === previousId && mayPlay(m.channel))
    : null;
  const list = previous ? [previous].concat(ranked.filter((m) => m !== previous)) : ranked;
  if (!list.length) return null;
  if (mode !== "CHECK") return list.find((m) => mayPlay(m.channel)) || null;
  // Checking a channel that may not be played would open its stream for nothing.
  const wanted = list.filter((m) => mayPlay(m.channel)).slice(0, limit);
  if (!wanted.length) return null;
  const checks = await check(
    wanted.map((m) => m.channel),
    autoplayWindow(wanted.length)
  );
  if (previous && pickWorking([previous], checks, sort, mayPlay)) return previous;
  return pickWorking(wanted, checks, sort, mayPlay);
}

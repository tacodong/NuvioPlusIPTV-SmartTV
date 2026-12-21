import { norm, sportOf } from "./sportsCatalog.js";
import { GameState, parseIso } from "./sportsFeeds.js";
import { rows } from "./sportsOtherFeeds.js";
const MINUTE = 60000;
const clean = (s) =>
  norm(s || "")
    .replace(/\b(rugby|union|league|rfc|rfu|rlfc|xv|team)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
function sameTeam(a, b) {
  const x = clean(a),
    y = clean(b);
  return x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x));
}
export function rugbyLiveApplies(ev) {
  return (
    ev.state === GameState.LIVE &&
    ev.source === "ESPN" &&
    ev.home &&
    ev.away &&
    sportOf(ev.leagueId) === "RUGBY"
  );
}
export function parseRugbyLive(root) {
  return {
    atMs: Number(root?.at || 0) * 1000,
    games: rows(root?.games)
      .map((g) => ({ ...g, startMs: parseIso(g.start) }))
      .filter((g) => g.startMs != null)
  };
}
export function fixRugbyLive(ev, snap, now) {
  if (!rugbyLiveApplies(ev)) return ev;
  const elapsed = Math.floor((now - ev.startMs) / MINUTE);
  const espn = /^(\d{1,3})'/.exec(String(ev.status || "").trim());
  if (!espn || elapsed - Number(espn[1]) < 15) return ev;
  const hs = ev.home.score == null ? NaN : Number(ev.home.score),
    as = ev.away.score == null ? NaN : Number(ev.away.score);
  const g =
    snap &&
    now - snap.atMs < 25 * MINUTE &&
    snap.games.find((g) => {
      if (Math.abs(g.startMs - ev.startMs) > 180 * MINUTE) return false;
      const h = sameTeam(ev.home.team.name, g.home) || sameTeam(ev.home.team.name, g.away);
      const a = sameTeam(ev.away.team.name, g.away) || sameTeam(ev.away.team.name, g.home);
      const scores =
        g.hs != null &&
        g.as != null &&
        ((Number(g.hs) === hs && Number(g.as) === as) ||
          (Number(g.hs) === as && Number(g.as) === hs));
      return (h && a) || ((h || a) && scores);
    });
  if (g) {
    const status = `${g.status} ${g.progress}`;
    if (/\bht\b|half ?time|break/i.test(status))
      return { ...ev, status: "Half-time", progress: 0.5 };
    const m = /^(\d{1,3})/.exec(String(g.progress || "").trim());
    const base = m ? Number(m[1]) : 0;
    if (base >= 1 && base <= 120) {
      const cap = Math.max(base, base > 40 || /\b2h\b|2nd|second/i.test(status) ? 80 : 40);
      const since = Math.min(10, Math.max(0, Math.floor((now - snap.atMs) / MINUTE)));
      const minute = Math.min(cap, base + since);
      return { ...ev, status: `${minute}'`, progress: Math.max(0.02, Math.min(0.98, minute / 80)) };
    }
  }
  return { ...ev, status: elapsed < 42 ? "1st half" : elapsed < 54 ? "Half-time" : "2nd half" };
}

// TeamColors.kt: actual feed colours, then TSDB colours, then a stable stand-in.
import { norm, sportOf } from "./sportsCatalog.js";
const PALETTE = [
  "#b71c1c",
  "#0d47a1",
  "#1b5e20",
  "#4a148c",
  "#e65100",
  "#006064",
  "#880e4f",
  "#263238",
  "#33691e",
  "#1a237e",
  "#bf360c",
  "#3e2723"
];
export function javaHash(text) {
  let h = 0;
  for (let i = 0; i < text.length; i += 1) h = (31 * h + text.charCodeAt(i)) | 0;
  return h;
}
export function standIn(name) {
  const index = javaHash(String(name).toLowerCase()) % PALETTE.length;
  return PALETTE[(index + PALETTE.length) % PALETTE.length];
}
function hex(value) {
  const s = String(value || "")
    .trim()
    .replace(/^#/, "")
    .toLowerCase();
  return /^[0-9a-f]{6}$/.test(s) ? `#${s}` : null;
}
const real = (t) => t.altColor || (t.color && t.color !== standIn(t.fullName || t.name));
const names = (t) => [t.fullName, t.name].filter(Boolean).map(norm);
const sportName = (sport, name) => `${sport}|${name}`;
const keyOf = (t) =>
  `${/^(tsdb|soccer|rugby|lacrosse)\//.test(t.leagueId) ? t.leagueId.split("/")[0] : t.leagueId}|${t.id}`;
export function createTeamColors() {
  let ids = new Map(),
    fileNames = new Map();
  const learned = new Map(),
    learnedNames = new Map();
  const put = (map, k, v) => {
    if (!map.has(k)) map.set(k, v);
  };
  const learn = (team) => {
    if (!team?.id || !real(team)) return;
    const pick = { color: team.color, altColor: team.altColor };
    put(learned, keyOf(team), pick);
    names(team).forEach((n) => put(learnedNames, sportName(sportOf(team.leagueId), n), pick));
  };
  const paint = (side) => {
    const t = side?.team;
    if (!t || real(t)) return side;
    const sport = sportOf(t.leagueId);
    const byName = (map) =>
      names(t)
        .map((n) => map.get(sportName(sport, n)))
        .find(Boolean);
    const pick = learned.get(keyOf(t)) ||
      (t.leagueId.indexOf("tsdb/") === 0 && ids.get(t.id)) ||
      byName(learnedNames) ||
      byName(fileNames) || { color: standIn(t.fullName || t.name), altColor: null };
    return { ...side, team: { ...t, ...pick } };
  };
  return {
    load(root) {
      if (!root?.leagues) return false;
      const nextIds = new Map(),
        nextNames = new Map();
      Object.keys(root.leagues).forEach((lid) => {
        const l = root.leagues[lid];
        if (!l) return;
        const sport = l.sport || sportOf(`tsdb/${lid}`);
        (Array.isArray(l.teams) ? l.teams : []).forEach((t) => {
          const pick = { color: hex(t?.c), altColor: hex(t?.c2) };
          if (!pick.color && !pick.altColor) return;
          if (t.id != null) put(nextIds, String(t.id), pick);
          [t.name, t.short, ...(Array.isArray(t.alt) ? t.alt : [])]
            .filter((n) => typeof n === "string" && n.length >= 3)
            .forEach((n) => put(nextNames, sportName(sport, norm(n)), pick));
        });
      });
      if (!nextIds.size && !nextNames.size) return false;
      ids = nextIds;
      fileNames = nextNames;
      return true;
    },
    paint(events) {
      events.forEach((ev) => {
        learn(ev.away?.team);
        learn(ev.home?.team);
      });
      return events.map((ev) =>
        ev.away || ev.home ? { ...ev, away: paint(ev.away), home: paint(ev.home) } : ev
      );
    }
  };
}

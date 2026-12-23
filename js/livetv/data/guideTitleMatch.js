// MuiFixMatch: a local override for the artwork of a guide title.
import { TMDB_API_KEY } from "../../config.js";
import { LocalStore } from "../../core/storage/localStore.js";
import { fetchTmdbJson } from "../../core/tmdb/tmdbService.js";
import { titleMarks } from "./titleMarks.js";

const STORE = "nuvioIptv.guideTitleMatches.v1";
const key = (programme) => titleMarks(programme?.title).title.toLowerCase();
let matches;

export function guideTitleMatch(programme) {
  if (!programme) return null;
  if (!matches) matches = LocalStore.get(STORE, {});
  return Object.prototype.hasOwnProperty.call(matches, key(programme))
    ? matches[key(programme)]
    : null;
}

export function saveGuideTitleMatch(programme, choice) {
  const current = { ...(matches || LocalStore.get(STORE, {})), [key(programme)]: choice };
  if (!choice) delete current[key(programme)];
  LocalStore.set(STORE, current);
  matches = current;
}

export async function findGuideTitleMatches(title, type = "multi") {
  if (!TMDB_API_KEY || !title.trim()) return [];
  const query = `api_key=${encodeURIComponent(TMDB_API_KEY)}&query=${encodeURIComponent(title.trim())}`;
  const data = await fetchTmdbJson(`https://api.themoviedb.org/3/search/${type}?${query}`);
  return (data?.results || [])
    .filter((entry) => entry.id && /^(movie|tv)$/.test(entry.media_type || type))
    .slice(0, 16)
    .map((entry) => ({
      id: entry.id,
      type: entry.media_type || type,
      name: entry.title || entry.name || "",
      year: (entry.release_date || entry.first_air_date || "").slice(0, 4),
      poster: /^\/[a-z0-9_.-]+$/i.test(entry.poster_path || "")
        ? `https://image.tmdb.org/t/p/w342${entry.poster_path}`
        : ""
    }));
}

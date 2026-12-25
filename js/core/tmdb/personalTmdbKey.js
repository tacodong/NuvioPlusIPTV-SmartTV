// Live TV (fork): your own TMDB key, for builds that come without one.
//
// It stays on this TV: it isn't synced to the Nuvio account. config.js reads it
// at start-up, so a change takes effect once the app has reloaded.

const STORAGE_KEY = "nuvioIptv.tmdbKey.v1";
const CHECK_TIMEOUT_MS = 15000;

export function readPersonalTmdbKey() {
  try {
    return String(globalThis.localStorage?.getItem(STORAGE_KEY) || "").trim();
  } catch (_) {
    return "";
  }
}

// Returns whether the key was kept.
export function savePersonalTmdbKey(value) {
  const key = String(value || "").trim();
  try {
    if (key) globalThis.localStorage.setItem(STORAGE_KEY, key);
    else globalThis.localStorage.removeItem(STORAGE_KEY);
  } catch (_) {
    return false;
  }
  return readPersonalTmdbKey() === key;
}

// "ok", "format" (not a TMDB API key), "invalid" (TMDB refused it) or "network".
export async function checkTmdbKey(value) {
  const key = String(value || "").trim();
  if (!/^[a-f0-9]{32}$/i.test(key)) return "format";
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(`https://api.themoviedb.org/3/configuration?api_key=${key}`, {
      signal: controller?.signal,
      credentials: "omit"
    });
    if (response.ok) return "ok";
    return response.status === 401 ? "invalid" : "network";
  } catch (_) {
    return "network";
  } finally {
    clearTimeout(timer);
  }
}

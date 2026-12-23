// The order keys of Live TV and Sports rows on Home. On its own so the Home
// catalog code can recognise them without loading anything of Live TV.

const PREFIX = "livetv_";

export function homeLiveRowKey(id) {
  return `${PREFIX}${id}`;
}

export function isHomeLiveRowKey(key) {
  return String(key || "").indexOf(PREFIX) === 0;
}

// Keeps each playlist's channel list on the TV, so opening Live TV after a
// restart shows the saved channels at once instead of downloading the whole
// playlist again. As on Android, the saved list is refreshed in the background
// once it is older than a day (LiveTvRepository decides when).
//
// This is a cache: a missing or unreadable record only means a normal download.

const DATABASE_NAME = "nuvio_livetv_playlists";
const DATABASE_VERSION = 1;
const STORE_NAME = "playlists";
// Bump when the saved channel shape changes; older records are then ignored.
const RECORD_VERSION = 1;
const MAX_RECORDS = 3;

let databasePromise = null;

function openDatabase() {
  if (typeof globalThis.indexedDB === "undefined") return Promise.resolve(null);
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve) => {
    let request;
    try {
      request = globalThis.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    } catch (_) {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "sourceId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return databasePromise;
}

function run(mode, operation) {
  return openDatabase().then(
    (database) =>
      new Promise((resolve) => {
        if (!database) {
          resolve(null);
          return;
        }
        try {
          const tx = database.transaction(STORE_NAME, mode);
          let result = null;
          operation(tx.objectStore(STORE_NAME), (value) => {
            result = value;
          });
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        } catch (_) {
          resolve(null);
        }
      })
  );
}

// What makes a saved list belong to a playlist: editing the address or login
// gives a different signature, and the old list is not used.
export function playlistSignature(source = {}) {
  const parts = [
    source.type,
    source.url,
    source.server,
    source.username,
    source.password,
    source.userAgent,
    source.epgUrl
  ];
  // Keep old cache records readable when none of the new source options is set.
  if (source.sportsOnly === true || source.lineupM3uUrl || source.xtreamBackupHosts?.length) {
    parts.push(
      JSON.stringify([
        source.sportsOnly === true,
        source.lineupM3uUrl || "",
        source.xtreamBackupHosts || []
      ])
    );
  }
  const text = parts.map((part) => String(part || "")).join("\u0001");
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${text.length}:${hash.toString(16)}`;
}

export const LiveTvChannelCache = {
  // The saved list for this playlist, or null.
  async read(source) {
    if (!source?.id) return null;
    const record = await run("readonly", (store, done) => {
      const request = store.get(source.id);
      request.onsuccess = () => done(request.result || null);
    });
    if (
      !record ||
      record.version !== RECORD_VERSION ||
      record.signature !== playlistSignature(source) ||
      !Array.isArray(record.channels) ||
      !Array.isArray(record.groups)
    ) {
      return null;
    }
    return record;
  },

  async write(source, result) {
    if (!source?.id || !result) return false;
    const record = {
      sourceId: source.id,
      version: RECORD_VERSION,
      signature: playlistSignature(source),
      savedAt: Date.now(),
      channels: result.channels || [],
      groups: result.groups || [],
      account: result.account || null,
      epgUrl: result.epgUrl || ""
    };
    const saved = await run("readwrite", (store, done) => {
      store.put(record);
      // Keep only the most recent few playlists.
      const keys = store.getAllKeys ? store.getAllKeys() : null;
      if (!keys) {
        done(true);
        return;
      }
      keys.onsuccess = () => {
        const others = (keys.result || []).filter((key) => key !== source.id);
        if (others.length < MAX_RECORDS) {
          done(true);
          return;
        }
        let pending = others.length;
        const ages = [];
        others.forEach((key) => {
          const request = store.get(key);
          request.onsuccess = () => {
            ages.push([key, Number(request.result?.savedAt) || 0]);
            pending -= 1;
            if (pending === 0) {
              ages
                .sort((a, b) => a[1] - b[1])
                .slice(0, others.length - (MAX_RECORDS - 1))
                .forEach(([oldKey]) => store.delete(oldKey));
              done(true);
            }
          };
        });
      };
    });
    return saved === true;
  },

  async remove(sourceId) {
    if (!sourceId) return;
    await run("readwrite", (store, done) => {
      store.delete(sourceId);
      done(true);
    });
  }
};

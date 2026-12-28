// Live TV (fork): runs Setup Sync for this TV (see liveTvSetupSync.js).
//
// Off until it's turned on for the account on this TV: the server only takes
// invited accounts, so nobody's sign-in goes there unasked.
//
// Once on, it syncs when Live TV or Sports opens (at most every few minutes), shortly
// after a playlist is added or removed here, and every 15 minutes while the
// app is open. It needs a Nuvio sign-in on the official server: the service
// asks Nuvio whose token it is. The token is sent only to LIVETV_SYNC_URL.

import { LIVETV_SYNC_URL } from "../../config.js";
import { AuthManager } from "../../core/auth/authManager.js";
import { LocalStore } from "../../core/storage/localStore.js";
import { SessionStore } from "../../core/storage/sessionStore.js";
import { getSyncClientId } from "../../core/sync/syncClientIdentity.js";
import { ServerConfigurationStore } from "../../data/local/serverConfigurationStore.js";
import { Platform } from "../../platform/index.js";
import { LiveTvSources } from "../data/liveTvSources.js";
import { mergePlaylists, readCloudPlaylists, withCloudPlaylists } from "./liveTvSetupSync.js";

const BASE_KEY = "nuvioIptv.liveTvSync.base.v1.";
const OFF_KEY = "nuvioIptv.liveTvSync.off.v1.";
const REQUEST_TIMEOUT_MS = 20000;
const OPEN_INTERVAL_MS = 3 * 60 * 1000;
const PERIODIC_MS = 15 * 60 * 1000;
const CHANGE_DELAY_MS = 2000;

const listeners = new Set();
let status = { state: "idle", message: "", lastSyncAt: 0 };
let running = null;
let again = false;
let changeTimer = null;
let periodicTimer = null;
let started = false;

function publish(next) {
  status = { ...status, ...next };
  listeners.forEach((listener) => {
    try {
      listener(status);
    } catch (_) {
      // One screen's problem doesn't stop the others hearing.
    }
  });
}

function userId() {
  return AuthManager.isAuthenticated ? AuthManager.getUserId() : "";
}

function officialServer() {
  return ServerConfigurationStore.getActive()?.isCustom !== true;
}

function publishableKey() {
  return String(ServerConfigurationStore.getActive()?.publishableKey || "").trim();
}

class SyncFailure extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

// Samsung's older browsers (Tizen 5) ask the server's permission before a
// signed-in fetch, which this service doesn't answer, so the fetch never goes
// out. XHR in a packaged Tizen app skips that question.
function sendByXhr(url, { method, headers, body }) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.timeout = REQUEST_TIMEOUT_MS;
    Object.keys(headers).forEach((name) => xhr.setRequestHeader(name, headers[name]));
    xhr.onload = () => {
      let json = null;
      try {
        json = JSON.parse(xhr.responseText);
      } catch (_) {
        // Not JSON: the status says what happened.
      }
      resolve({ status: xhr.status, json });
    };
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(new Error("Request failed"));
    xhr.send(body);
  });
}

async function sendByFetch(url, options) {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      ...options,
      credentials: "omit",
      signal: controller?.signal
    });
    return { status: response.status, json: await response.json().catch(() => null) };
  } finally {
    clearTimeout(timer);
  }
}

async function request(method, body) {
  const headers = {
    Authorization: `Bearer ${SessionStore.accessToken || ""}`,
    apikey: publishableKey(),
    Accept: "application/json"
  };
  if (body) headers["Content-Type"] = "application/json; charset=utf-8";
  const send = Platform.isTizen() ? sendByXhr : sendByFetch;
  try {
    return await send(`${LIVETV_SYNC_URL}/v1/setup`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (_) {
    throw new SyncFailure("Couldn't reach Setup Sync.");
  }
}

// With one fresh sign-in retry, as the other apps do.
async function call(method, body) {
  await AuthManager.refreshSessionIfNeeded().catch(() => false);
  let reply = await request(method, body);
  if (reply.status === 401) {
    const refreshed = await AuthManager.refreshSessionIfNeeded({ force: true }).catch(() => false);
    if (refreshed) reply = await request(method, body);
  }
  return reply;
}

function failureText(code) {
  if (code === 401) return "Sign in to Nuvio again to sync.";
  if (code === 403) return "Setup Sync isn't turned on for this Nuvio account.";
  if (code === 413) return "This setup is too big to sync.";
  if (code === 429) return "Synced too often today. Try again tomorrow.";
  return `Setup Sync answered with an error (HTTP ${code}).`;
}

function readBase(uid) {
  const value = LocalStore.get(BASE_KEY + uid, null);
  // An empty agreement counts as none, so the first playlists on both sides
  // are still matched up by address instead of doubled.
  return value &&
    typeof value === "object" &&
    value.base &&
    typeof value.base === "object" &&
    Object.keys(value.base).length
    ? value
    : null;
}

function applyLocal(result) {
  if (!result.localChanged) return;
  const activeBefore = LiveTvSources.getActive()?.id || "";
  LiveTvSources.replaceAll(result.local, { fromSync: true });
  const active = result.renamed[activeBefore] || activeBefore;
  if (active && result.local.some((source) => source.id === active)) {
    LiveTvSources.setActive(active);
  } else {
    LiveTvSources.setActive(result.local[0]?.id || "");
  }
}

async function syncOnce(uid) {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const reply = await call("GET");
    if (userId() !== uid) throw new SyncFailure("The Nuvio account changed.");
    let revision = 0;
    let data = null;
    if (reply.status === 200 && reply.json?.data && typeof reply.json.data === "object") {
      revision = Number(reply.json.revision) || 0;
      data = reply.json.data;
    } else if (reply.status !== 404) {
      throw new SyncFailure(failureText(reply.status), reply.status);
    }
    const remote = readCloudPlaylists(data);
    if (!remote) throw new SyncFailure("Couldn't read the saved setup. Nothing was changed.");
    // No saved copy (never saved, or deleted from another device): start over.
    const saved = data ? readBase(uid) : null;
    const result = mergePlaylists({
      base: saved?.base || null,
      local: LiveTvSources.list(),
      remote
    });
    const needsSave = data ? result.remoteChanged : result.remote.length > 0;
    if (needsSave) {
      const put = await call("PUT", {
        baseRevision: revision,
        device: "Nuvio + IPTV TV",
        deviceId: getSyncClientId(),
        data: withCloudPlaylists(data, result.remote)
      });
      if (userId() !== uid) throw new SyncFailure("The Nuvio account changed.");
      if (put.status === 409) continue; // Someone saved meanwhile: combine again.
      if (put.status !== 200) throw new SyncFailure(failureText(put.status), put.status);
      revision = Number(put.json?.revision) || revision + 1;
    }
    applyLocal(result);
    LocalStore.set(BASE_KEY + uid, { base: result.base, revision });
    return result;
  }
  throw new SyncFailure("Another device kept saving. Try again in a moment.");
}

export const LiveTvSetupSync = {
  get status() {
    return status;
  },

  // Whether this build and sign-in can sync at all.
  available() {
    return Boolean(LIVETV_SYNC_URL) && Boolean(userId()) && officialServer();
  },

  enabled() {
    if (!this.available()) return false;
    const uid = userId();
    const off = LocalStore.get(OFF_KEY + uid, null);
    // Sync used to be on unless turned off: a TV it has worked on stays on.
    if (off === null) return LocalStore.get(BASE_KEY + uid, null) !== null;
    return off !== true;
  },

  setEnabled(on) {
    const uid = userId();
    if (!uid) return;
    LocalStore.set(OFF_KEY + uid, !on);
    if (on) void this.syncNow();
    else publish({ state: "off", message: "" });
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  // Starts listening for playlist changes and the 15-minute round. Idempotent.
  start() {
    if (started) return;
    started = true;
    LiveTvSources.onChange(({ fromSync } = {}) => {
      if (fromSync || !this.enabled()) return;
      clearTimeout(changeTimer);
      changeTimer = setTimeout(() => void this.syncNow(), CHANGE_DELAY_MS);
    });
    periodicTimer = setInterval(() => {
      if (this.enabled()) void this.syncNow();
    }, PERIODIC_MS);
  },

  // Live TV or Sports opened: sync unless that happened a moment ago.
  syncOnOpen() {
    this.start();
    if (!this.enabled() || running) return running;
    if (Date.now() - status.lastSyncAt < OPEN_INTERVAL_MS) return null;
    return this.syncNow();
  },

  syncNow() {
    this.start();
    if (!this.enabled()) {
      publish({ state: this.available() ? "off" : "unavailable", message: "" });
      return Promise.resolve(null);
    }
    if (running) {
      again = true;
      return running;
    }
    const uid = userId();
    publish({ state: "syncing", message: "" });
    running = syncOnce(uid)
      .then(
        (result) => {
          publish({
            state: "ok",
            message: "",
            lastSyncAt: Date.now(),
            changedHere: Boolean(result?.localChanged)
          });
          return result;
        },
        (error) => {
          publish({
            state: "error",
            message: String(error?.message || "Setup Sync didn't work."),
            lastSyncAt: Date.now()
          });
          return null;
        }
      )
      .finally(() => {
        running = null;
        if (again) {
          again = false;
          void this.syncNow();
        }
      });
    return running;
  },

  // For tests.
  _reset() {
    clearTimeout(changeTimer);
    clearInterval(periodicTimer);
    started = false;
    running = null;
    again = false;
    status = { state: "idle", message: "", lastSyncAt: 0 };
  }
};

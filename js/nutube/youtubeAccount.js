// NuTube (fork): signing in to YouTube the way a TV does, with a code entered on
// a phone. Android does the same through MediaServiceCore. YouTube only accepts
// this from its own TV app, so the app's id is read from youtube.com/tv each time
// instead of being kept in this code.
//
// Each Nuvio profile has its own sign-in. It stays on this TV: it isn't synced,
// backed up or logged.
import { ProfileManager } from "../core/profile/profileManager.js";
import { LocalStore } from "../core/storage/localStore.js";
import { askHelper, askYouTube } from "./youtubeClient.js";
import { findAll, textOf } from "./youtubeParse.js";

const KEY = "nutubeAccounts";
const SITE = "https://www.youtube.com";
const CODE_URL = `${SITE}/o/oauth2/device/code`;
const TOKEN_URL = `${SITE}/o/oauth2/token`;
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const SCOPES = "http://gdata.youtube.com https://www.googleapis.com/auth/youtube-paid-content";
const TV_USER_AGENT =
  "Mozilla/5.0 (ChromiumStylePlatform) Cobalt/25.lts.30.1034943-gold (unlike Gecko), " +
  "Unknown_TV_Unknown_0/Unknown (Unknown, Unknown)";
const TV = { clientName: "TVHTML5", clientVersion: "7.20261201.00.00", hl: "en", gl: "US" };
const EARLY_MS = 5 * 60 * 1000;

const renewing = new Map();
const listeners = new Set();

function profileNow() {
  return String(ProfileManager.getActiveProfileId());
}

function readAll() {
  const saved = LocalStore.get(KEY, null);
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
}

function save(profile, account) {
  const all = readAll();
  if (account) all[profile] = account;
  else delete all[profile];
  LocalStore.set(KEY, all);
}

function announce() {
  listeners.forEach((listener) => listener());
}

export function signInExpired() {
  const error = new Error("YouTube has signed you out. Sign in again to see your pages.");
  error.signedOut = true;
  return error;
}

/** The TV app's id and secret, out of the page YouTube gives a TV. */
export function findTvAppScript(page) {
  const text = String(page || "").replace(/\\\//g, "/");
  return (/\/s\/_\/kabuki\/_\/js\/[^"'\s<>\\]+\/m=base/.exec(text) || [])[0] || "";
}

export function findTvAppIds(script) {
  const match = /clientId:"([\w-]+\.apps\.googleusercontent\.com)",\w+:"([\w-]+)"/.exec(
    String(script || "")
  );
  return match ? { clientId: match[1], clientSecret: match[2] } : null;
}

async function readAsTv(url) {
  const { status, body } = await askHelper(url, {
    headers: { "User-Agent": TV_USER_AGENT, "Accept-Language": "en-US" }
  });
  if (status < 200 || status >= 300) throw new Error("YouTube's sign-in couldn't be reached.");
  return body;
}

async function tvAppIds() {
  const script = findTvAppScript(await readAsTv(`${SITE}/tv`));
  const ids = script ? findTvAppIds(await readAsTv(SITE + script)) : null;
  if (!ids) throw new Error("YouTube has changed its sign-in. NuTube needs an update for it.");
  return ids;
}

async function post(url, body) {
  const reply = await askHelper(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": TV_USER_AGENT },
    body: JSON.stringify(body)
  });
  let json = null;
  try {
    json = JSON.parse(reply.body);
  } catch (_) {
    // Not an answer: treated like a lost connection by the callers.
  }
  return { status: reply.status, json };
}

function deviceId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte) => `0${byte.toString(16)}`.slice(-2)).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20)
  ].join("-");
}

function withToken(account, reply) {
  return {
    ...account,
    accessToken: reply.access_token,
    expiresAt: Date.now() + (Number(reply.expires_in) || 3600) * 1000
  };
}

/** A new access token. Only YouTube refusing the sign-in ends it, never a lost connection. */
function renew(profile) {
  if (renewing.has(profile)) return renewing.get(profile);
  const work = (async () => {
    const account = readAll()[profile];
    if (!account) throw signInExpired();
    const { json } = await post(TOKEN_URL, {
      client_id: account.clientId,
      client_secret: account.clientSecret,
      refresh_token: account.refreshToken,
      grant_type: "refresh_token"
    });
    const current = readAll()[profile];
    if (current?.refreshToken !== account.refreshToken) throw signInExpired();
    if (json?.access_token) {
      const next = withToken(current, json);
      save(profile, next);
      return next.accessToken;
    }
    if (json?.error === "invalid_grant") {
      save(profile, null);
      announce();
      throw signInExpired();
    }
    throw new Error("YouTube couldn't be reached to renew your sign-in.");
  })().finally(() => renewing.delete(profile));
  renewing.set(profile, work);
  return work;
}

async function askWith(token, endpoint, body) {
  return askYouTube(endpoint, body, {
    id: "7",
    client: TV,
    apart: true,
    headers: { "User-Agent": TV_USER_AGENT, Authorization: `Bearer ${token}` }
  });
}

/** One of the account's own pages, asked as YouTube's TV app. */
export async function askAccount(endpoint, body) {
  const profile = profileNow();
  const account = readAll()[profile];
  if (!account) throw signInExpired();
  const token =
    account.expiresAt - EARLY_MS > Date.now() ? account.accessToken : await renew(profile);
  try {
    return await askWith(token, endpoint, body);
  } catch (error) {
    if (error?.status !== 401) throw error;
    return askWith(await renew(profile), endpoint, body);
  }
}

async function readName(profile) {
  const reply = await askWith(readAll()[profile].accessToken, "account/accounts_list", {
    accountReadMask: { returnOwner: true }
  });
  const items = findAll(reply, "accountItem");
  const item = items.find((entry) => entry?.isSelected) || items[0];
  const photos = item?.accountPhoto?.thumbnails || [];
  const account = readAll()[profile];
  if (!item || !account) return;
  save(profile, {
    ...account,
    name: textOf(item.accountName),
    image: String(photos[photos.length - 1]?.url || "")
  });
}

export const YouTubeAccount = {
  /** { name, image } of this profile's account, or null. */
  current() {
    const account = readAll()[profileNow()];
    return account?.refreshToken
      ? { name: String(account.name || ""), image: String(account.image || "") }
      : null;
  },

  /** Tells `listener` about sign-ins and sign-outs; returns what stops it. */
  onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /**
   * Starts a sign-in for the profile that's open now. onCode({ code, url, link })
   * comes first, then onDone() or onError(error). Returns what cancels it.
   */
  startSignIn({ onCode, onDone, onError }) {
    const profile = profileNow();
    let stopped = false;
    let timer = null;
    const pause = (seconds) =>
      new Promise((resolve) => {
        timer = setTimeout(resolve, seconds * 1000);
      });
    const run = async () => {
      const ids = await tvAppIds();
      if (stopped) return;
      const { json: code } = await post(CODE_URL, {
        client_id: ids.clientId,
        device_id: deviceId(),
        model_name: "ytlr::",
        scope: SCOPES
      });
      if (stopped) return;
      if (!code?.device_code || !code.user_code) throw new Error("YouTube didn't give a code.");
      const url = String(code.verification_url || "https://www.google.com/device");
      onCode({
        code: code.user_code,
        url: url.replace(/^https?:\/\/(www\.)?/, ""),
        link: `${url}?user_code=${encodeURIComponent(code.user_code)}`
      });
      const until = Date.now() + (Number(code.expires_in) || 1800) * 1000;
      let wait = Math.max(5, Number(code.interval) || 5);
      while (Date.now() < until) {
        await pause(wait);
        if (stopped) return;
        const reply = await post(TOKEN_URL, {
          client_id: ids.clientId,
          client_secret: ids.clientSecret,
          code: code.device_code,
          grant_type: "http://oauth.net/grant_type/device/1.0"
        }).catch(() => null);
        if (stopped) return;
        const json = reply?.json;
        if (json?.access_token && json.refresh_token) {
          save(profile, withToken({ ...ids, refreshToken: json.refresh_token }, json));
          await readName(profile).catch(() => {});
          announce();
          if (!stopped) onDone();
          return;
        }
        if (json?.error === "slow_down") wait += 5;
        else if (json?.error === "expired_token") break;
        else if (json?.error === "access_denied") throw new Error("The sign-in was refused.");
        else if (json?.error && json.error !== "authorization_pending")
          throw new Error("YouTube didn't accept the sign-in. Try again.");
      }
      throw new Error("The code ran out. Get a new one to try again.");
    };
    run().catch((error) => {
      if (!stopped) onError(error);
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  },

  /** Signs this profile out here, then tells Google. False when Google couldn't be told. */
  async signOut() {
    const profile = profileNow();
    const account = readAll()[profile];
    save(profile, null);
    announce();
    if (!account?.refreshToken) return true;
    try {
      const { status } = await askHelper(REVOKE_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: `token=${encodeURIComponent(account.refreshToken)}`
      });
      return status === 200 || status === 400; // 400: it had already ended
    } catch (_) {
      return false;
    }
  }
};

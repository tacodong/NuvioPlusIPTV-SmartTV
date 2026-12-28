// NuTube (fork): asks YouTube through the app's helper service, which can send
// the headers a web page can't. No account and no key: the same way as Android's
// InAppYouTubeExtractor.kt, whose "visionOS" client gets HLS for every video.
// Pages of a signed-in account come from youtubeAccount.js instead.
import { WebOsPluginService } from "../platform/webos/webosPluginService.js";
import { continuationOf, parseItems, parsePlayback, parseShelves } from "./youtubeParse.js";
import { parseCaptions } from "./youtubeCaptions.js";

const API = "https://www.youtube.com/youtubei/v1/";
const MAX_REPLY_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 20000;
const PAUSE_MS = 5 * 60 * 1000;
const PAGE_CACHE_MS = 10 * 60 * 1000;
const USER_AGENT =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 " +
  "(KHTML, like Gecko) Version/26.0 Safari/605.1.15";

const PAGES = {
  id: "1",
  client: { clientName: "WEB", clientVersion: "2.20261201.00.00", hl: "en", gl: "US" }
};
const PLAYER = {
  id: "101",
  client: {
    clientName: "VISIONOS",
    clientVersion: "1.02",
    deviceMake: "Apple",
    deviceModel: "RealityDevice17,1",
    osName: "visionOS",
    osVersion: "26.5.23O471",
    hl: "en",
    gl: "US"
  }
};

// YouTube's own topic pages.
export const TOPICS = [
  { id: "live", title: "Live", icon: "live_tv", page: "UC4R8DWoMoI7CAwX8_LjQHig" },
  { id: "music", title: "Music", icon: "music_note", page: "UC-9-kyTW8ZkZNDHQJ6FgpwQ" },
  {
    id: "gaming",
    title: "Gaming",
    icon: "sports_esports",
    page: "UCOpNcN46UbXVtpKMrmU4Abg",
    params: "Egh0cmVuZGluZw=="
  },
  { id: "news", title: "News", icon: "newspaper", page: "UCYfdidRxbB8Qhf0Nx7ioOYw" },
  { id: "sports", title: "Sports", icon: "sports_soccer", page: "UCEgdi0XIXXZ-qJOFPf4JSKw" }
];
export const SEARCH_FILTERS = [
  { id: "all", title: "All", params: "" },
  { id: "videos", title: "Videos", params: "EgIQAQ==" },
  { id: "channels", title: "Channels", params: "EgIQAg==" },
  { id: "live", title: "Live", params: "EgJAAQ==" }
];
const CHANNEL_VIDEOS = "EgZ2aWRlb3PyBgQKAjoA";

let visitor = "";
let pausedUntil = 0;
const pages = new Map();

function pause() {
  pausedUntil = Date.now() + PAUSE_MS;
  return new Error("YouTube is limiting requests from your network. Try again in a few minutes.");
}

/** { status, body } through the helper, whatever the status. */
export async function askHelper(url, options = {}) {
  const reply = await WebOsPluginService.fetch(
    {
      url,
      method: options.method || "GET",
      headers: { "User-Agent": USER_AGENT, ...(options.headers || {}) },
      ...(options.body ? { body: options.body } : {}),
      maxResponseBytes: MAX_REPLY_BYTES,
      timeoutMs: TIMEOUT_MS
    },
    { timeoutMs: TIMEOUT_MS + 2000 }
  );
  if (reply?.truncated) throw new Error("YouTube's answer was too big to read.");
  return { status: Number(reply?.status || 0), body: String(reply?.body || "") };
}

/** A page's text through the helper. */
export async function readThroughHelper(url, options = {}) {
  const { status, body } = await askHelper(url, options);
  if (status === 429) throw pause();
  if (status < 200 || status >= 300) {
    const error = new Error(`YouTube answered with error ${status}.`);
    error.status = status;
    throw error;
  }
  return body;
}

/**
 * One question to YouTube, as the `kind` of app given: { id, client, api, headers }.
 * `apart` keeps an account's questions off the visitor id everything else uses, so
 * YouTube can't tie what's watched here to the account by it.
 */
export async function askYouTube(endpoint, body, kind) {
  if (Date.now() < pausedUntil)
    throw new Error("YouTube is limiting requests from your network. Try again in a few minutes.");
  const id = kind.apart ? "" : visitor;
  const client = id ? { ...kind.client, visitorData: id } : kind.client;
  const text = await readThroughHelper(`${kind.api || API}${endpoint}?prettyPrint=false`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(kind.headers || {}),
      "X-YouTube-Client-Name": kind.id,
      "X-YouTube-Client-Version": kind.client.clientVersion,
      ...(id ? { "X-Goog-Visitor-Id": id } : {})
    },
    body: JSON.stringify({ ...body, context: { client } })
  });
  let reply;
  try {
    reply = JSON.parse(text);
  } catch (cause) {
    throw new Error("YouTube's answer couldn't be read.", { cause });
  }
  if (!visitor && !kind.apart) visitor = String(reply?.responseContext?.visitorData || "");
  return reply;
}

// The player refuses anyone without a visitor id, and any page hands one out.
async function ensureVisitor() {
  if (!visitor) await askYouTube("browse", { browseId: "FEwhat_to_watch" }, PAGES);
}

export const YouTube = {
  async topic(id) {
    const saved = pages.get(id);
    if (saved && Date.now() - saved.at < PAGE_CACHE_MS) return saved.shelves;
    const topic = TOPICS.find((entry) => entry.id === id);
    const body = topic.params
      ? { browseId: topic.page, params: topic.params }
      : { browseId: topic.page };
    const shelves = parseShelves(await askYouTube("browse", body, PAGES));
    if (shelves.length) pages.set(id, { at: Date.now(), shelves });
    return shelves;
  },

  /** { items, next }; `next` gets the following page. */
  async search(query, filterId) {
    const filter = SEARCH_FILTERS.find((entry) => entry.id === filterId) || SEARCH_FILTERS[0];
    const reply = await askYouTube(
      "search",
      filter.params ? { query, params: filter.params } : { query },
      PAGES
    );
    return { items: parseItems(reply?.contents), next: continuationOf(reply) };
  },

  async channel(channelId) {
    const reply = await askYouTube(
      "browse",
      { browseId: channelId, params: CHANNEL_VIDEOS },
      PAGES
    );
    return { items: parseItems(reply?.contents), next: continuationOf(reply) };
  },

  async more(endpoint, continuation) {
    const reply = await askYouTube(endpoint, { continuation }, PAGES);
    return { items: parseItems(reply), next: continuationOf(reply) };
  },

  async playback(videoId) {
    for (let attempt = 0; ; attempt += 1) {
      await ensureVisitor();
      try {
        return parsePlayback(
          await askYouTube("player", { videoId, contentCheckOk: true, racyCheckOk: true }, PLAYER)
        );
      } catch (error) {
        if (!error.botCheck) throw error;
        // An old visitor id asks for a sign-in too: try a new one before giving up.
        visitor = "";
        if (attempt) throw pause();
      }
    }
  },

  async captions(track) {
    const text = await readThroughHelper(`${track.url}&fmt=json3`);
    return text ? parseCaptions(JSON.parse(text)) : [];
  }
};

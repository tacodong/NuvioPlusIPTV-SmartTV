// NuTube (fork): the signed-in account's own pages. YouTube's TV app gets them as
// "tiles", unlike the web pages in youtubeParse.js.
import { I18n } from "../i18n/index.js";
import { askAccount } from "./youtubeAccount.js";
import { findAll, textOf, thumbnailUrl } from "./youtubeParse.js";

const LISTS = [
  "sectionListRenderer",
  "sectionListContinuation",
  "gridRenderer",
  "gridContinuation",
  "playlistVideoListRenderer",
  "playlistVideoListContinuation"
];

function imageOf(node) {
  const list = node?.thumbnail?.thumbnails || [];
  const found = list.find((entry) => Number(entry?.width) >= 320) || list[list.length - 1];
  const url = String(found?.url || "");
  return url.startsWith("//") ? `https:${url}` : url;
}

/** "4.6K" as "4.6K views". Small numbers and live streams use YouTube's own words. */
function viewsOf(count, text, live) {
  const said = String(text?.accessibility?.accessibilityData?.label || "").trim();
  if (said && (live || /^\d+$/.test(count))) return said;
  return live ? count : I18n.t("nutube_views", [count], { fallback: "%1$s views" });
}

/**
 * The words under a tile, cut where YouTube puts a dot or a blank text:
 * ["NASA", "2M views", "1 day ago"]. After a "play" picture comes a bare count of views.
 */
function wordsOf(details, live) {
  const parts = [];
  (details?.lines || []).forEach((line) => {
    let part = "";
    let isCount = false;
    (line?.lineRenderer?.items || []).forEach((item) => {
      const { text, icon } = item?.lineItemRenderer || {};
      if (!text) {
        if (/^PLAY_ARROW/.test(icon?.iconType)) isCount = true;
        return;
      }
      const said = textOf(text).trim();
      if (/^[•·]?$/.test(said)) {
        parts.push(part);
        part = "";
        return;
      }
      const word = isCount ? viewsOf(said, text, live) : said;
      isCount = false;
      part = part ? `${part} ${word}` : word;
    });
    parts.push(part);
  });
  return parts.filter(Boolean);
}

/** A video, playlist or channel; null for Shorts, menus and what hasn't started yet. */
export function parseTile(tile) {
  const details = tile?.metadata?.tileMetadataRenderer;
  const title = textOf(details?.title);
  const header = tile?.header?.tileHeaderRenderer;
  if (!title || !tile.contentId) return null;
  const status = findAll(header?.thumbnailOverlays, "thumbnailOverlayTimeStatusRenderer")[0];
  const style = String(status?.style || "");
  const live = /LIVE/.test(style);
  const words = wordsOf(details, live);
  const watch = tile.onSelectCommand?.watchEndpoint?.videoId;
  if (tile.contentType === "TILE_CONTENT_TYPE_VIDEO") {
    if (!watch || /SHORTS|UPCOMING/.test(style)) return null;
    const length = textOf(status?.text);
    return {
      kind: "video",
      id: watch,
      title,
      channel: words[0] || "",
      channelId: "",
      meta: words.slice(1).join(" · "),
      length: !live && /^[\d:.]+$/.test(length) ? length : "",
      live,
      watched: Number(findAll(header?.thumbnailOverlays, "percentDurationWatched")[0]) || 0,
      image: imageOf(header) || thumbnailUrl(watch)
    };
  }
  if (tile.contentType === "TILE_CONTENT_TYPE_PLAYLIST")
    return {
      kind: "playlist",
      id: String(tile.contentId).replace(/^VL/, ""),
      title,
      meta: words.join(" · "),
      length: textOf(status?.text),
      image: imageOf(header)
    };
  if (tile.contentType === "TILE_CONTENT_TYPE_CHANNEL" && /^UC/.test(tile.contentId))
    return {
      kind: "channel",
      id: tile.contentId,
      title,
      meta: words.join(" · "),
      image: imageOf(header)
    };
  return null;
}

export function parseTiles(node) {
  const seen = new Set();
  return findAll(node, "tileRenderer")
    .map(parseTile)
    .filter((item) => {
      if (!item || seen.has(item.kind + item.id)) return false;
      seen.add(item.kind + item.id);
      return true;
    });
}

function shelfTitle(shelf) {
  const lockup = shelf?.headerRenderer?.shelfHeaderRenderer?.avatarLockup?.avatarLockupRenderer;
  return textOf(lockup?.title) || textOf(shelf?.headerRenderer?.shelfHeaderRenderer?.title);
}

/** { shelves, items }: titled rows, and everything in untitled ones as one list. */
export function parseTvPage(reply) {
  const shelves = [];
  const loose = [];
  findAll(reply, "shelfRenderer").forEach((shelf) => {
    const items = parseTiles(shelf?.content);
    const title = shelfTitle(shelf);
    if (!items.length) return;
    if (title) shelves.push({ title, items });
    else loose.push(shelf.content);
  });
  return { shelves, items: parseTiles(loose) };
}

/** What asks for the page's next part, or "". A row's own "more" doesn't count. */
export function tvContinuationOf(reply) {
  for (let i = 0; i < LISTS.length; i += 1) {
    const list = findAll(reply, LISTS[i]).find((entry) => entry?.continuations);
    const next = list?.continuations?.[0]?.nextContinuationData?.continuation;
    if (next) return next;
  }
  return "";
}

/** The channel a tab opens. Every tab has the same address; the channel is packed into its params. */
function channelOf(tab) {
  const { browseId, params } = tab?.endpoint?.browseEndpoint || {};
  if (/^UC/.test(browseId)) return browseId;
  try {
    const packed = atob(decodeURIComponent(params).replace(/-/g, "+").replace(/_/g, "/"));
    return packed.match(/UC[\w-]{22}/)?.[0] || "";
  } catch (_) {
    return "";
  }
}

/**
 * The channels the account follows: the tabs down the side of YouTube's own page.
 * Its favourites come first, then everyone A–Z, so `top` is how many are repeated.
 */
export function parseFollowed(reply) {
  const tabs = findAll(reply, "tabRenderer")
    .map((tab) => ({
      kind: "channel",
      id: channelOf(tab),
      title: textOf(tab?.title),
      meta: "",
      image: imageOf(tab)
    }))
    .filter((channel) => channel.id && channel.title);
  const once = (list) => {
    const seen = new Set();
    return list.filter((channel) => !seen.has(channel.id) && seen.add(channel.id));
  };
  const count = once(tabs).length;
  const top = tabs.length - count;
  const all = once(tabs.slice(top));
  return all.length === count
    ? { channels: tabs.slice(0, top).concat(all), top }
    : { channels: once(tabs), top: 0 };
}

export const AccountPages = {
  async home() {
    const reply = await askAccount("browse", { browseId: "default" });
    const { shelves } = parseTvPage(reply);
    return { shelves, next: tvContinuationOf(reply) };
  },

  async subscriptions() {
    const reply = await askAccount("browse", { browseId: "FEsubscriptions" });
    const { shelves, items } = parseTvPage(reply);
    const { channels, top } = parseFollowed(reply);
    return {
      channels,
      top,
      shelves,
      items,
      itemsTitle: "Latest",
      next: tvContinuationOf(reply)
    };
  },

  async playlists() {
    const reply = await askAccount("browse", { browseId: "FEplaylist_aggregation" });
    const items = parseTiles(reply).filter((item) => item.kind === "playlist");
    if (!items.some((item) => item.id === "WL"))
      items.unshift({ kind: "playlist", id: "WL", title: "Watch Later", meta: "", image: "" });
    return { items, next: tvContinuationOf(reply) };
  },

  async history() {
    const reply = await askAccount("browse", { browseId: "FEhistory" });
    return { items: parseTiles(reply), next: tvContinuationOf(reply) };
  },

  async playlist(id) {
    const reply = await askAccount("browse", { browseId: `VL${id}` });
    return { items: parseTiles(reply), next: tvContinuationOf(reply) };
  },

  async more(next) {
    const reply = await askAccount("browse", { continuation: next });
    const page = parseTvPage(reply);
    const hasShelves = page.shelves.length || page.items.length;
    return {
      shelves: page.shelves,
      items: hasShelves ? page.items : parseTiles(reply),
      next: tvContinuationOf(reply)
    };
  }
};

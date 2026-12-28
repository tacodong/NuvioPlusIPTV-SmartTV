// NuTube (fork): the signed-in account's own pages. YouTube's TV app gets them as
// "tiles", unlike the web pages in youtubeParse.js.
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

/** The words under a tile, cut where YouTube puts its dots: ["NASA", "2M views", "1 day ago"]. */
function wordsOf(details) {
  const parts = [];
  (details?.lines || []).forEach((line) => {
    let part = "";
    (line?.lineRenderer?.items || []).forEach((item) => {
      const text = textOf(item?.lineItemRenderer?.text).trim();
      if (/^[•·]$/.test(text)) {
        parts.push(part);
        part = "";
      } else if (text) part = part ? `${part} ${text}` : text;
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
  const words = wordsOf(details);
  const status = findAll(header?.thumbnailOverlays, "thumbnailOverlayTimeStatusRenderer")[0];
  const style = String(status?.style || "");
  const watch = tile.onSelectCommand?.watchEndpoint?.videoId;
  if (tile.contentType === "TILE_CONTENT_TYPE_VIDEO") {
    if (!watch || /SHORTS|UPCOMING/.test(style)) return null;
    const live = /LIVE/.test(style);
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

/** The channels the account follows: the tabs down the side of YouTube's own page. */
export function parseFollowed(reply) {
  return findAll(reply, "tabRenderer")
    .map((tab) => ({
      kind: "channel",
      id: String(tab?.endpoint?.browseEndpoint?.browseId || ""),
      title: textOf(tab?.title),
      meta: "",
      image: imageOf(tab)
    }))
    .filter((channel) => /^UC/.test(channel.id) && channel.title);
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
    const channels = parseFollowed(reply);
    return {
      shelves: (channels.length ? [{ title: "Channels", items: channels }] : []).concat(shelves),
      items,
      itemsTitle: "Latest",
      next: tvContinuationOf(reply)
    };
  },

  async playlists() {
    const reply = await askAccount("browse", { browseId: "FEplaylist_aggregation" });
    return {
      items: parseTiles(reply).filter((item) => item.kind === "playlist"),
      next: tvContinuationOf(reply)
    };
  },

  async history() {
    const reply = await askAccount("browse", { browseId: "FEhistory" });
    return { items: parseTiles(reply), next: tvContinuationOf(reply) };
  },

  async playlist(id) {
    const reply = await askAccount("browse", { browseId: `VL${id}` });
    return { items: parseTiles(reply), next: tvContinuationOf(reply) };
  },

  /** History and Watch Later in rows, the playlists under them. */
  async library() {
    let failure = null;
    const [history, later, playlists] = await Promise.all(
      [this.history(), this.playlist("WL"), this.playlists()].map((page) =>
        page.catch((error) => {
          failure = error;
          return { items: [], next: "" };
        })
      )
    );
    const shelves = [];
    if (history.items.length)
      shelves.push({
        title: "History",
        items: history.items.concat({ kind: "page", id: "history", title: "All history" })
      });
    if (later.items.length)
      shelves.push({
        title: "Watch Later",
        items: later.items.concat({ kind: "playlist", id: "WL", title: "All of Watch Later" })
      });
    if (failure && !shelves.length && !playlists.items.length) throw failure;
    return {
      shelves,
      items: playlists.items,
      itemsTitle: "Playlists",
      next: playlists.next
    };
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

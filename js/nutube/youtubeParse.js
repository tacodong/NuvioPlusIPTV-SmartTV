// NuTube (fork): turns YouTube's replies into plain videos and channels.
// YouTube wraps them differently on each page, so these look for the pieces
// wherever they sit and skip whatever they don't recognise.

/** Every object stored under `key` in `node`, in page order. */
export function findAll(node, key, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((entry) => findAll(entry, key, out));
    return out;
  }
  Object.keys(node).forEach((name) => {
    if (name === key) out.push(node[name]);
    else findAll(node[name], key, out);
  });
  return out;
}

export function textOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value.runs)) return value.runs.map((run) => run?.text || "").join("");
  return String(value.simpleText || value.content || "");
}

export function thumbnailUrl(videoId) {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function picture(sources, minWidth) {
  const list = (Array.isArray(sources) ? sources : []).filter((entry) => entry?.url);
  const found = list.find((entry) => Number(entry.width) >= minWidth) || list[list.length - 1];
  const url = String(found?.url || "");
  return url.startsWith("//") ? `https:${url}` : url;
}

function joined(parts) {
  return parts.filter(Boolean).join(" · ");
}

function fromVideoRenderer(item) {
  if (!item?.videoId || item.upcomingEventData) return null;
  const owner = item.ownerText || item.longBylineText || item.shortBylineText;
  // Search marks live videos with a badge, topic pages on the picture.
  const live = findAll([item.badges, item.thumbnailOverlays], "style").some((style) =>
    /^LIVE$|LIVE_NOW/.test(String(style))
  );
  return {
    kind: "video",
    id: item.videoId,
    title: textOf(item.title),
    channel: textOf(owner),
    channelId: findAll(owner, "browseId")[0] || "",
    meta: joined([
      textOf(item.shortViewCountText || item.viewCountText),
      textOf(item.publishedTimeText)
    ]),
    length: live
      ? ""
      : textOf(item.lengthText) ||
        textOf(findAll(item.thumbnailOverlays, "thumbnailOverlayTimeStatusRenderer")[0]?.text),
    live,
    image: picture(item.thumbnail?.thumbnails, 480) || thumbnailUrl(item.videoId)
  };
}

function fromLockup(item) {
  if (!/_VIDEO$/.test(String(item?.contentType || "")) || !item.contentId) return null;
  const details = item.metadata?.lockupMetadataViewModel;
  const rows = findAll(details?.metadata, "metadataRows")[0] || [];
  const lines = rows.map((row) =>
    (row?.metadataParts || []).map((part) => textOf(part?.text)).filter(Boolean)
  );
  const badges = findAll(item.contentImage, "thumbnailBadgeViewModel");
  const live = badges.some((badge) => /LIVE/.test(String(badge?.badgeStyle || "")));
  if (badges.some((badge) => /^upcoming$/i.test(String(badge?.text || "")))) return null;
  // The first line is the channel, except on a channel's own page.
  const hasChannel = lines.length > 1;
  return {
    kind: "video",
    id: item.contentId,
    title: textOf(details?.title),
    channel: hasChannel ? lines[0].join(", ") : "",
    channelId: hasChannel ? findAll(details, "browseId").find((id) => /^UC/.test(id)) || "" : "",
    meta: joined(lines[hasChannel ? 1 : 0] || []),
    length: live
      ? ""
      : String(badges.find((badge) => /^[\d:]+$/.test(String(badge?.text || "")))?.text || ""),
    live,
    image:
      picture(item.contentImage?.thumbnailViewModel?.image?.sources, 480) ||
      thumbnailUrl(item.contentId)
  };
}

function fromChannelRenderer(item) {
  if (!item?.channelId) return null;
  return {
    kind: "channel",
    id: item.channelId,
    title: textOf(item.title),
    // YouTube puts the subscribers in the video count's place.
    meta: textOf(item.videoCountText),
    image: picture(item.thumbnail?.thumbnails, 160)
  };
}

const READERS = {
  videoRenderer: fromVideoRenderer,
  gridVideoRenderer: fromVideoRenderer,
  lockupViewModel: fromLockup,
  channelRenderer: fromChannelRenderer
};

/** Videos and channels in page order, each once. */
export function parseItems(node) {
  const items = [];
  const seen = new Set();
  const walk = (value) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    Object.keys(value).forEach((name) => {
      if (!READERS[name]) {
        walk(value[name]);
        return;
      }
      const item = READERS[name](value[name]);
      if (!item?.title || seen.has(item.kind + item.id)) return;
      seen.add(item.kind + item.id);
      items.push(item);
    });
  };
  walk(node);
  return items;
}

/** A topic page's titled rows. Rows without videos (posts, playlists) are left out. */
export function parseShelves(reply) {
  return findAll(reply, "richShelfRenderer")
    .concat(findAll(reply, "shelfRenderer"))
    .map((shelf) => ({
      title: textOf(shelf?.title),
      items: parseItems(shelf?.contents || shelf?.content).filter((item) => item.kind === "video")
    }))
    .filter((shelf) => shelf.title && shelf.items.length);
}

/** What asks for the next page of a search or a channel, or "". */
export function continuationOf(reply) {
  const direct = findAll(reply, "continuationItemRenderer").filter(
    (item) => item?.trigger === "CONTINUATION_TRIGGER_ON_ITEM_SHOWN"
  );
  return findAll(direct[0], "continuationCommand")[0]?.token || "";
}

/** What the player needs from a video's reply; throws with YouTube's reason when it can't play. */
export function parsePlayback(reply) {
  const status = reply?.playabilityStatus || {};
  const url = reply?.streamingData?.hlsManifestUrl;
  if (!url) {
    const reason = textOf(status.reason) || textOf(status.messages?.[0]);
    const error = new Error(reason || "This video can't be played here.");
    error.botCheck = status.status === "LOGIN_REQUIRED" && /\bbot\b/i.test(reason);
    throw error;
  }
  const details = reply.videoDetails || {};
  const tracks = reply.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  return {
    url,
    title: String(details.title || ""),
    channel: String(details.author || ""),
    channelId: String(details.channelId || ""),
    live: Boolean(details.isLive),
    captions: tracks
      .filter((track) => track?.baseUrl)
      .map((track) => ({
        url: track.baseUrl,
        language: String(track.languageCode || ""),
        automatic: track.kind === "asr",
        name: textOf(track.name) || String(track.languageCode || "")
      }))
  };
}

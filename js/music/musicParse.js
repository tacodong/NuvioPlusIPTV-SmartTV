// Music (fork): turns YouTube Music's replies into songs, albums, playlists and
// artists. Skips whatever it doesn't recognise.
import { findAll, textOf } from "../nutube/youtubeParse.js";

const LENGTH = /^\d+(:\d\d)+$/;

/** YouTube Music's pictures come in any size: ask for the one that's drawn. */
export function pictureOf(node) {
  const list = findAll(node, "thumbnails")[0] || [];
  const url = String(list[list.length - 1]?.url || "");
  return url.replace(/^\/\//, "https://");
}

function kindOf(browseId) {
  const id = String(browseId || "");
  if (/^MPREb_/.test(id)) return "album";
  if (/^VL/.test(id)) return "playlist";
  if (/^UC/.test(id)) return "artist";
  return "";
}

/** Sorts a line of links ("Daft Punk • Discovery • 3:47") into what each one is. */
function creditsOf(runs) {
  const artists = [];
  const found = { artistId: "", albumId: "", album: "", length: "" };
  (runs || []).forEach((run) => {
    const id = run?.navigationEndpoint?.browseEndpoint?.browseId || "";
    const kind = kindOf(id);
    if (kind === "artist") {
      artists.push(run.text);
      found.artistId = found.artistId || id;
    } else if (kind === "album") {
      found.album = run.text;
      found.albumId = id;
    } else if (LENGTH.test(String(run?.text || ""))) found.length = run.text;
  });
  return { ...found, artist: artists.join(", ") };
}

function plainArtist(text) {
  const parts = text.split(" • ").filter((part) => !/^(Song|Video|Episode)$/.test(part));
  return parts.find((part) => !LENGTH.test(part) && !/\b(views|plays)$/.test(part)) || "";
}

function fromListItem(item) {
  const columns = (item?.flexColumns || []).map(
    (column) => column?.musicResponsiveListItemFlexColumnRenderer?.text
  );
  const title = textOf(columns[0]);
  const second = textOf(columns[1]);
  const watch = findAll(item?.overlay, "watchEndpoint")[0]?.videoId;
  const id = item?.playlistItemData?.videoId || watch;
  if (id) {
    const credits = creditsOf(
      columns.slice(1).reduce((runs, text) => runs.concat(text?.runs || []), [])
    );
    const fixed = textOf(item.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text);
    return {
      kind: "song",
      id,
      title,
      ...credits,
      artist: credits.artist || plainArtist(second),
      length: credits.length || (LENGTH.test(fixed) ? fixed : ""),
      image: item.thumbnail ? pictureOf(item.thumbnail) : ""
    };
  }
  const browseId = item?.navigationEndpoint?.browseEndpoint?.browseId;
  const kind = kindOf(browseId);
  return kind
    ? { kind, id: browseId, title, artist: second, image: pictureOf(item.thumbnail) }
    : null;
}

function fromCard(item) {
  const title = textOf(item?.title);
  const image = pictureOf(item?.thumbnailRenderer);
  const watch = item?.navigationEndpoint?.watchEndpoint?.videoId;
  if (watch) {
    const credits = creditsOf(item.subtitle?.runs);
    return {
      kind: "song",
      id: watch,
      title,
      ...credits,
      artist: credits.artist || plainArtist(textOf(item.subtitle)),
      image
    };
  }
  const browseId = item?.navigationEndpoint?.browseEndpoint?.browseId;
  const kind = kindOf(browseId);
  return kind ? { kind, id: browseId, title, artist: textOf(item.subtitle), image } : null;
}

function fromMood(item) {
  const target = item?.clickCommand?.browseEndpoint;
  if (!target?.browseId) return null;
  const color = Number(item.solid?.leftStripeColor || 0) % 0x1000000;
  return {
    kind: "mood",
    id: `${target.browseId}:${target.params || ""}`,
    browseId: target.browseId,
    params: target.params || "",
    title: textOf(item.buttonText),
    color: `#${`00000${color.toString(16)}`.slice(-6)}`,
    image: ""
  };
}

function fromTopResult(card) {
  const run = card?.title?.runs?.[0];
  const watch = run?.navigationEndpoint?.watchEndpoint?.videoId;
  const browseId = run?.navigationEndpoint?.browseEndpoint?.browseId;
  const image = pictureOf(card?.thumbnail);
  if (watch) {
    const credits = creditsOf(card.subtitle?.runs);
    return {
      kind: "song",
      id: watch,
      title: run.text,
      ...credits,
      artist: credits.artist || plainArtist(textOf(card.subtitle)),
      image
    };
  }
  const kind = kindOf(browseId);
  return kind
    ? { kind, id: browseId, title: run.text, artist: textOf(card.subtitle), image }
    : null;
}

const READERS = {
  musicResponsiveListItemRenderer: fromListItem,
  musicTwoRowItemRenderer: fromCard,
  musicNavigationButtonRenderer: fromMood
};

/** Everything playable or openable in page order, each once. */
export function parseMusicItems(node) {
  const items = [];
  const seen = new Set();
  const add = (item) => {
    if (!item?.title || seen.has(item.kind + item.id)) return;
    seen.add(item.kind + item.id);
    items.push(item);
  };
  const walk = (value) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    Object.keys(value).forEach((name) => {
      if (READERS[name]) add(READERS[name](value[name]));
      else {
        const top = name === "musicCardShelfRenderer" ? fromTopResult(value[name]) : null;
        const from = items.length;
        add(top);
        walk(value[name]);
        // Songs under an artist at the top of a search don't say who they're by.
        if (top?.kind === "artist")
          items.slice(from).forEach((item) => {
            if (item.kind === "song" && !item.artist)
              Object.assign(item, { artist: top.title, artistId: top.id });
          });
      }
    });
  };
  walk(node);
  return items;
}

/** A page's titled rows. */
export function parseMusicShelves(reply) {
  const shelves = [];
  const walk = (value) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    Object.keys(value).forEach((name) => {
      const shelf = value[name];
      if (name === "musicCarouselShelfRenderer" || name === "musicShelfRenderer") {
        const header = shelf?.header?.musicCarouselShelfBasicHeaderRenderer;
        const title = textOf(header?.title || shelf?.title);
        const items = parseMusicItems(shelf?.contents);
        if (title && items.length) shelves.push({ title, items });
      } else if (name === "gridRenderer") {
        const title = textOf(shelf?.header?.gridHeaderRenderer?.title);
        const items = parseMusicItems(shelf?.items);
        if (title && items.length) shelves.push({ title, items });
      } else walk(shelf);
    });
  };
  walk(reply?.contents || reply);
  return shelves;
}

/** An album's or playlist's heading and songs. Album songs take what they lack from it. */
export function parseMusicList(reply) {
  const head =
    findAll(reply, "musicResponsiveHeaderRenderer")[0] ||
    findAll(reply, "musicDetailHeaderRenderer")[0];
  const by = head?.straplineTextOne || head?.subtitle;
  const header = {
    title: textOf(head?.title),
    artist: textOf(head?.straplineTextOne),
    line: [textOf(head?.subtitle), textOf(head?.secondSubtitle)].filter(Boolean).join(" • "),
    image: pictureOf(head?.thumbnail)
  };
  const lists = findAll(reply, "musicPlaylistShelfRenderer").concat(
    findAll(reply, "musicShelfRenderer")
  );
  const artistId = creditsOf(by?.runs).artistId;
  const items = parseMusicItems(lists[0]?.contents)
    .filter((item) => item.kind === "song")
    .map((item) => ({
      ...item,
      artist: item.artist || header.artist,
      artistId: item.artistId || artistId,
      album: item.album || "",
      image: item.image || header.image
    }));
  return { header, items, next: musicContinuationOf(lists[0]) };
}

export function musicContinuationOf(node) {
  const old = findAll(node, "nextContinuationData")[0]?.continuation;
  if (old) return old;
  return (
    findAll(node, "continuationItemRenderer")
      .map((item) => findAll(item, "continuationCommand")[0]?.token)
      .filter(Boolean)[0] || ""
  );
}

/** The songs YouTube would play after one: its radio. */
export function parseRadio(reply) {
  const seen = new Set();
  return findAll(reply, "playlistPanelVideoRenderer")
    .map((item) => {
      const credits = creditsOf(item?.longBylineText?.runs);
      return {
        kind: "song",
        id: String(item?.videoId || ""),
        title: textOf(item?.title),
        ...credits,
        artist: credits.artist || textOf(item?.shortBylineText),
        length: textOf(item?.lengthText),
        image: pictureOf(item?.thumbnail)
      };
    })
    .filter((song) => {
      if (!song.id || !song.title || seen.has(song.id)) return false;
      seen.add(song.id);
      return true;
    });
}

/** The page that has a song's words, or "". */
export function lyricsPageOf(reply) {
  return findAll(reply, "browseId").find((id) => typeof id === "string" && /^MPLYt/.test(id)) || "";
}

// Music (fork): YouTube Music's catalogue without an account, the same way as
// Android's Innertube.kt, and the signed-in account's Liked Music and playlists,
// which come from YouTube's TV app like the rest of the account (youtubeTvPages.js).
import { askYouTube } from "../nutube/youtubeClient.js";
import { AccountPages } from "../nutube/youtubeTvPages.js";
import { findAll, textOf } from "../nutube/youtubeParse.js";
import {
  lyricsPageOf,
  musicContinuationOf,
  parseMusicItems,
  parseMusicList,
  parseMusicShelves,
  parseRadio
} from "./musicParse.js";

const REMIX = {
  id: "67",
  api: "https://music.youtube.com/youtubei/v1/",
  headers: { Origin: "https://music.youtube.com" },
  client: { clientName: "WEB_REMIX", clientVersion: "1.20261201.01.00", hl: "en", gl: "US" }
};
const CACHE_MS = 30 * 60 * 1000;

const ANY = "AWoSEAUQAxAJEAQQChAOEBAQFRAR";
export const MUSIC_FILTERS = [
  { id: "all", title: "All", params: "" },
  { id: "songs", title: "Songs", params: `EgWKAQII${ANY}` },
  { id: "albums", title: "Albums", params: `EgWKAQIY${ANY}` },
  { id: "artists", title: "Artists", params: `EgWKAQIg${ANY}` },
  { id: "playlists", title: "Playlists", params: "EgeKAQQoADgBahIQBRADEAkQBBAKEA4QEBAVEBE%3D" }
];

const pages = new Map();

const ask = (endpoint, body) => askYouTube(endpoint, body, REMIX);

async function shelvesOf(browseId, params) {
  const key = `${browseId}:${params || ""}`;
  const saved = pages.get(key);
  if (saved && Date.now() - saved.at < CACHE_MS) return saved.shelves;
  const reply = await ask("browse", params ? { browseId, params } : { browseId });
  const shelves = parseMusicShelves(reply);
  if (shelves.length) pages.set(key, { at: Date.now(), shelves });
  return shelves;
}

/** Several pages as one. One that fails is left out unless they all do. */
async function together(requests) {
  let failure = null;
  const parts = await Promise.all(
    requests.map((request) =>
      request.catch((error) => {
        failure = error;
        return [];
      })
    )
  );
  const seen = new Set();
  const shelves = parts
    .reduce((all, part) => all.concat(part), [])
    .filter((shelf) => {
      // The same new releases come under slightly different names.
      const key = shelf.items[0].kind + shelf.items[0].id;
      if (/podcast|episode/i.test(shelf.title) || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  if (!shelves.length && failure) throw failure;
  return shelves;
}

/** A video from the account's pages, as a song. */
export function songOf(video) {
  return {
    kind: "song",
    id: video.id,
    title: video.title,
    artist: String(video.channel || "").replace(/ - Topic$/, ""),
    artistId: "",
    album: "",
    albumId: "",
    length: video.length || "",
    image: video.image
  };
}

const songsIn = (page) => ({
  items: page.items.filter((item) => item.kind === "video" && !item.live).map(songOf),
  next: page.next
});

const ownPlaylists = (items) =>
  items
    .filter((item) => item.kind === "playlist" && !/^(WL|LM)$/.test(item.id))
    .map((item) => ({ ...item, kind: "mine", artist: item.meta }));

export const Music = {
  home() {
    return together([
      shelvesOf("FEmusic_home"),
      shelvesOf("FEmusic_new_releases"),
      shelvesOf("FEmusic_charts")
    ]);
  },

  explore() {
    return together([
      shelvesOf("FEmusic_moods_and_genres"),
      shelvesOf("FEmusic_new_releases"),
      shelvesOf("FEmusic_charts")
    ]).then((shelves) =>
      shelves.map((shelf) => (shelf.items[0].kind === "mood" ? { ...shelf, across: 3 } : shelf))
    );
  },

  shelves: shelvesOf,

  /** Liked songs in a row, the account's playlists under them. */
  async library() {
    const [liked, playlists] = await Promise.all([
      this.liked().catch(() => ({ items: [] })),
      AccountPages.playlists()
    ]);
    const shelves = liked.items.length
      ? [
          {
            title: "Liked songs",
            items: [{ kind: "liked", id: "LM", title: "All liked songs", image: "" }].concat(
              liked.items
            )
          }
        ]
      : [];
    return {
      shelves,
      items: ownPlaylists(playlists.items),
      itemsTitle: "Your playlists",
      next: playlists.next
    };
  },

  async moreLibrary(next) {
    const page = await AccountPages.more(next);
    return { items: ownPlaylists(page.items), next: page.next };
  },

  async liked() {
    return songsIn(await AccountPages.playlist("LM"));
  },

  async mine(playlistId) {
    return songsIn(await AccountPages.playlist(playlistId));
  },

  async moreMine(next) {
    return songsIn(await AccountPages.more(next));
  },

  async search(query, filterId) {
    const filter = MUSIC_FILTERS.find((entry) => entry.id === filterId) || MUSIC_FILTERS[0];
    const reply = await ask(
      "search",
      filter.params ? { query, params: decodeURIComponent(filter.params) } : { query }
    );
    return {
      items: parseMusicItems(reply?.contents),
      next: filter.params ? musicContinuationOf(reply?.contents) : ""
    };
  },

  async list(browseId) {
    return parseMusicList(await ask("browse", { browseId }));
  },

  async artist(browseId) {
    const reply = await ask("browse", { browseId });
    const head = findAll(reply, "musicImmersiveHeaderRenderer")[0];
    const pictures = head?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
    return {
      title: textOf(head?.title),
      image: String(pictures[pictures.length - 1]?.url || ""),
      shelves: parseMusicShelves(reply).filter((shelf) => !/podcast|episode/i.test(shelf.title))
    };
  },

  async more(endpoint, continuation) {
    const reply = await ask(endpoint, { continuation });
    const items = parseMusicItems(reply);
    return { items, next: musicContinuationOf(reply) };
  },

  async radio(videoId) {
    const reply = await ask("next", {
      videoId,
      playlistId: `RDAMVM${videoId}`,
      isAudioOnly: true
    });
    return parseRadio(reply);
  },

  /** YouTube Music's own words for a song, without timing, or "". */
  async words(videoId) {
    const page = lyricsPageOf(await ask("next", { videoId, isAudioOnly: true }));
    if (!page) return "";
    const shelf = findAll(
      await ask("browse", { browseId: page }),
      "musicDescriptionShelfRenderer"
    )[0];
    return textOf(shelf?.description);
  }
};

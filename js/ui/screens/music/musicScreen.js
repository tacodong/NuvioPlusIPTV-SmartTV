// Music (fork): YouTube Music inside the app, after Android's MusicScreen.kt:
// Home, Explore, your Library once you sign in, search, albums, playlists, artists
// and Now Playing with timed words. Not here: downloads, your own files, Party Mode,
// Last.fm, the equalizer and likes.
import { MUSIC_FILTERS, Music } from "../../../music/musicClient.js";
import { MusicPlayer } from "../../../music/musicPlayer.js";
import { MusicSettings } from "../../../music/musicSettings.js";
import { YouTubeAccount } from "../../../nutube/youtubeAccount.js";
import { escapeHtml } from "../home/homeUtils.js";
import { mediaKey } from "../nutube/mediaKey.js";
import { MediaScreenBase } from "../nutube/mediaScreenBase.js";
import { MusicNowPlaying } from "./musicNowPlaying.js";
import { LINE, picture, tryPictureAgain } from "./musicPicture.js";

const TABS = [
  { id: "home", title: "Home" },
  { id: "explore", title: "Explore" },
  { id: "library", title: "Library" }
];
const NAMES = {
  song: "Song",
  album: "Album",
  playlist: "Playlist",
  artist: "Artist",
  mine: "Playlist"
};
const LIST_TYPES = ["list", "mine", "liked"];
const MOST_PAGES = 10;

const songsOf = (view) => (view.items || []).filter((item) => item.kind === "song");

export const MusicScreen = {
  ...MediaScreenBase,
  route: "music",
  logo: "Music",
  shellClass: "music-shell",
  columns: 6,
  rowsDrawn: 2,
  linesDrawn: 9,
  searchFilters: MUSIC_FILTERS,
  words: {
    search: "Search Music",
    searchHint: "Songs, albums and artists",
    settings: "Music settings",
    settingsNote:
      "Music keeps playing while you look around the app. A film, a channel or a trailer stops it. Songs come from YouTube without your account, so they aren't added to your history."
  },

  async mount() {
    MusicPlayer.useProfile();
    this.stopWatchingPlayer = MusicPlayer.onChange(() => this.refreshSong());
    this.stripTimer = setInterval(() => this.refreshTime(), 1000);
    await MediaScreenBase.mount.call(this);
    this.container.addEventListener("error", tryPictureAgain, true);
  },

  cleanup() {
    this.stopWatchingPlayer?.();
    clearInterval(this.stripTimer);
    this.container?.removeEventListener("error", tryPictureAgain, true);
    MediaScreenBase.cleanup.call(this);
  },

  tabs() {
    return TABS;
  },

  async readView(view) {
    if (view.type === "topic") {
      if (view.tab === "library") {
        if (!YouTubeAccount.current())
          throw Object.assign(new Error("Your liked songs and playlists will be here."), {
            signIn: true
          });
        view.account = true;
        Object.assign(view, await Music.library());
      } else view.shelves = await Music[view.tab]();
      return;
    }
    if (view.type === "search") {
      view.columns = 1;
      Object.assign(view, await Music.search(view.query, view.filter));
    } else if (view.type === "mood") {
      view.shelves = await Music.shelves(view.browseId, view.params);
    } else if (view.type === "artist") {
      const page = await Music.artist(view.browseId);
      view.title = page.title || view.title;
      view.shelves = page.shelves;
    } else {
      view.columns = 1;
      const page =
        view.type === "list"
          ? await Music.list(view.browseId)
          : view.type === "mine"
            ? await Music.mine(view.browseId)
            : await Music.liked();
      view.items = page.items;
      view.next = page.next;
      if (page.header)
        view.header = { ...page.header, image: page.header.image || view.header.image };
    }
  },

  readMore(view, next) {
    if (view.type === "mine" || view.type === "liked") return Music.moreMine(next);
    if (view.account) return Music.moreLibrary(next);
    return Music.more(view.type === "search" ? "search" : "browse", next);
  },

  // ---- playing ---------------------------------------------------------------

  openItem(item) {
    if (!item) return;
    const view = this.view();
    if (item.kind === "song") {
      if (LIST_TYPES.includes(view.type)) void this.playList(view, songsOf(view).indexOf(item));
      else void MusicPlayer.radio(item);
      this.openNowPlaying();
      return;
    }
    const header = { title: item.title, artist: item.artist, line: "", image: item.image };
    if (item.kind === "artist")
      this.openView({ type: "artist", browseId: item.id, title: item.title });
    else if (item.kind === "mood")
      this.openView({
        type: "mood",
        browseId: item.browseId,
        params: item.params,
        title: item.title
      });
    else if (item.kind === "liked")
      this.openView({ type: "liked", header: { ...header, title: "Liked songs" } });
    else
      this.openView({
        type: item.kind === "mine" ? "mine" : "list",
        browseId: item.id,
        header
      });
  },

  /** Starts at once, then adds the rest of a long playlist as it loads. */
  async playList(view, index, shuffle = false) {
    let queue = MusicPlayer.play(songsOf(view), index, { shuffle });
    for (let page = 0; queue && view.next && page < MOST_PAGES; page += 1) {
      const before = songsOf(view).length;
      await this.loadMore(view);
      const more = songsOf(view).slice(before);
      if (!more.length) return;
      queue = MusicPlayer.append(queue, more);
      if (queue !== MusicPlayer.state.queue) return;
    }
  },

  openNowPlaying() {
    this.closePlayer({ redraw: false });
    this.player = new MusicNowPlaying(this.container, {
      onClose: () => this.closePlayer(),
      onArtist: (song) => {
        this.closePlayer({ redraw: false });
        this.openView({ type: "artist", browseId: song.artistId, title: song.artist });
      }
    });
  },

  // ---- drawing ---------------------------------------------------------------

  pageButtons(view) {
    const buttons = [];
    if (LIST_TYPES.includes(view.type) && songsOf(view).length)
      buttons.push(
        {
          label: "Play",
          run: () => {
            void this.playList(view, 0);
            this.openNowPlaying();
          }
        },
        {
          label: "Shuffle",
          run: () => {
            void this.playList(view, -1, true);
            this.openNowPlaying();
          }
        }
      );
    if (MusicPlayer.song())
      buttons.push({ label: "Now playing", run: () => this.openNowPlaying() });
    return buttons;
  },

  card(item, row, col) {
    const focused = this.zone === "body" && this.view().row === row && this.column(row) === col;
    const name = `focusable${focused ? " focused" : ""}${
      item.kind === "song" && MusicPlayer.song()?.id === item.id ? " is-playing" : ""
    }`;
    const at = `data-row="${row}" data-col="${col}"`;
    if (this.view().columns === 1) {
      const kind = this.view().type === "search" && item.kind !== "song" ? NAMES[item.kind] : "";
      const by = String(item.artist || "");
      return `<button class="music-line ${name}${item.kind === "artist" ? " is-round" : ""}" ${at}>
        <span class="music-line-image">${picture(item.image, LINE)}</span>
        <span class="music-line-words"><span>${escapeHtml(item.title)}</span><i>${escapeHtml(
          kind && !by.startsWith(kind) ? [kind, by].filter(Boolean).join(" • ") : by
        )}</i></span>
        <span class="music-line-album">${escapeHtml(item.album || "")}</span>
        <span class="music-line-length">${escapeHtml(item.length || "")}</span>
      </button>`;
    }
    if (item.kind === "mood")
      return `<button class="music-card is-mood ${name}" ${at}><span class="music-mood" style="border-color:${item.color}">${escapeHtml(
        item.title
      )}</span></button>`;
    return `<button class="music-card ${name}${item.kind === "artist" ? " is-round" : ""}" ${at}>
      <span class="music-card-image">${picture(item.image) || '<b class="music-heart">♥</b>'}</span>
      <span class="music-card-title">${escapeHtml(item.title)}</span>
      <span class="nutube-card-line">${escapeHtml(item.artist || NAMES[item.kind] || "")}</span>
    </button>`;
  },

  wrapBody(view, page) {
    if (!view.header) return page;
    const { title, artist, line, image } = view.header;
    return `<div class="music-list"><aside>${
      picture(image) || '<b class="music-heart">♥</b>'
    }<h2>${escapeHtml(title)}</h2><p>${escapeHtml(artist || "")}</p><p>${escapeHtml(
      line || ""
    )}</p></aside><div>${page}</div></div>`;
  },

  renderFooter() {
    return `<div class="music-strip">${this.stripWords()}</div>`;
  },

  stripWords() {
    const song = MusicPlayer.song();
    if (!song) return "";
    const { status, message } = MusicPlayer.state;
    const second = status === "error" ? message : song.artist;
    return `<div class="music-strip-in">${picture(song.image, LINE)}
      <div><strong>${escapeHtml(song.title)}</strong><span>${escapeHtml(second)}</span></div>
      <em>${{ playing: "Playing", loading: "Loading", error: "Stopped" }[status] || "Paused"}</em>
      <i><i></i></i></div>`;
  },

  refreshSong() {
    if (this.destroyed || this.player) return;
    const strip = this.container?.querySelector(".music-strip");
    if (strip) strip.innerHTML = this.stripWords();
    this.refreshTime();
  },

  refreshTime() {
    const bar = this.container?.querySelector(".music-strip-in > i > i");
    if (!bar) return;
    const { now, length } = MusicPlayer.time();
    bar.style.width = `${length ? Math.min(100, (now / length) * 100) : 0}%`;
  },

  settingRows() {
    const settings = MusicSettings.get();
    return [
      {
        label: "Keep going with similar songs",
        value: settings.autoplay ? "On" : "Off",
        run: () => MusicSettings.set({ autoplay: !settings.autoplay })
      },
      {
        label: "Sound",
        value: settings.saveData ? "Save data" : "Best",
        run: () => MusicSettings.set({ saveData: !settings.saveData })
      }
    ];
  },

  onKeyDown(event) {
    if (!this.player && !this.dialog) {
      const key = mediaKey(event);
      if (key && MusicPlayer.song()) {
        event?.preventDefault?.();
        MusicNowPlaying.press(key);
        return;
      }
    }
    MediaScreenBase.onKeyDown.call(this, event);
  }
};

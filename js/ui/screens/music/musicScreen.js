// Music (fork): YouTube Music inside the app, after Android's MusicScreen.kt:
// Home, Explore, your Library once you sign in, search, albums, playlists, artists
// and Now Playing with timed words. Not here: Discover and the rows made from what
// you've played, downloads, your own files, Party Mode, Last.fm, the equalizer and
// likes.
import { MUSIC_FILTERS, Music } from "../../../music/musicClient.js";
import { MusicPlayer } from "../../../music/musicPlayer.js";
import { MusicSettings } from "../../../music/musicSettings.js";
import { YouTubeAccount } from "../../../nutube/youtubeAccount.js";
import { escapeAttribute, escapeHtml } from "../home/homeUtils.js";
import { mediaKey } from "../nutube/mediaKey.js";
import { MediaScreenBase } from "../nutube/mediaScreenBase.js";
import { icon } from "../nutube/mediaTopBar.js";
import { banner, cover, listHead, pageName } from "./musicHead.js";
import { moodCover, wantMoodCovers } from "./musicMoodCovers.js";
import { MusicNowPlaying } from "./musicNowPlaying.js";
import { LINE, tryPictureAgain } from "./musicPicture.js";

const TABS = [
  { id: "home", title: "Home", icon: "home" },
  { id: "explore", title: "Explore", icon: "grid_view" },
  { id: "library", title: "Library", icon: "library_music" },
  { id: "search", title: "Search", icon: "search" }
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
  shellClass: "music-shell",
  columns: 6,
  shelfFits: 6,
  words: {
    searchHint: "Search songs, albums, artists and playlists",
    settings: "Music settings",
    settingsNote:
      "Music keeps playing while you look around the app. A film, a channel or a trailer stops it. Songs come from YouTube without your account, so they aren't added to your history."
  },

  async mount() {
    MusicPlayer.useProfile();
    this.stopWatchingPlayer = MusicPlayer.onChange(() => this.refreshSong());
    await MediaScreenBase.mount.call(this);
    this.container.addEventListener("error", tryPictureAgain, true);
  },

  cleanup() {
    this.stopWatchingPlayer?.();
    wantMoodCovers([]);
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
            signIn: "Sign in to YouTube Music"
          });
        view.account = true;
        Object.assign(view, await Music.library());
      } else if (view.tab === "search") {
        view.columns = 1;
        Object.assign(
          view,
          view.query ? await Music.search(view.query, view.filter) : { items: [], next: "" }
        );
      } else view.shelves = await Music[view.tab]();
      return;
    }
    if (view.type === "mood") {
      view.shelves = await Music.shelves(view.browseId, view.params);
    } else if (view.type === "artist") {
      const page = await Music.artist(view.browseId);
      view.header = {
        title: page.title || view.title,
        artist: "",
        image: view.header?.image || page.image
      };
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
    return Music.more(view.tab === "search" ? "search" : "browse", next);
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
      this.openView({ type: "artist", browseId: item.id, title: item.title, header });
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
      },
      onAlbum: (song) => {
        this.closePlayer({ redraw: false });
        this.openView({
          type: "list",
          browseId: song.albumId,
          header: { title: song.album, artist: song.artist, line: "", image: song.image }
        });
      },
      onSettings: () => {
        this.closePlayer({ redraw: false });
        this.openSettings();
      }
    });
  },

  // ---- drawing ---------------------------------------------------------------

  /** The song that's on, between the tabs and your account. */
  middleButtons() {
    const song = MusicPlayer.song();
    if (!song) return [];
    const { status, message } = MusicPlayer.state;
    const second = status === "error" ? message : song.artist;
    const sign = { playing: "graphic_eq", loading: "more_horiz", error: "error_outline" }[status];
    return [
      {
        id: "now",
        label: "Now playing",
        html: `<span class="music-chip-cover">${cover(song.image, LINE)}</span><span class="music-chip-words"><b>${escapeHtml(
          song.title
        )}</b><i>${escapeHtml(second)}</i></span>${icon(sign || "pause")}`,
        run: () => this.openNowPlaying()
      }
    ];
  },

  /** An artist's top songs, or a list's own. */
  playable(view) {
    if (LIST_TYPES.includes(view.type)) return songsOf(view);
    return view.type === "artist"
      ? ((view.shelves || []).find((shelf) => shelf.items[0].kind === "song")?.items || []).filter(
          (item) => item.kind === "song"
        )
      : [];
  },

  playAll(view, shuffle) {
    if (LIST_TYPES.includes(view.type)) void this.playList(view, shuffle ? -1 : 0, shuffle);
    else MusicPlayer.play(this.playable(view), shuffle ? -1 : 0, { shuffle });
    this.openNowPlaying();
  },

  featured(view) {
    const shelf = view.tab === "home" && view.state === "ready" ? view.shelves?.[0] : null;
    return shelf ? { shelf, item: shelf.items[0] } : null;
  },

  bars(view) {
    if (view.tab === "search") {
      const filters = MUSIC_FILTERS.map((filter) => ({
        label: filter.title,
        compact: true,
        on: (view.filter || "all") === filter.id,
        run: () => {
          view.filter = filter.id;
          if (view.query) this.readAgain(view);
          else this.render();
        }
      }));
      const label = view.query || this.words.searchHint;
      return [[{ icon: "search", label, box: true, run: () => this.openSearch() }], filters];
    }
    const featured = this.featured(view);
    if (featured) {
      const { item } = featured;
      const song = item.kind === "song";
      const buttons = [
        {
          icon: "play_arrow",
          label: song ? "Play" : "Open",
          main: true,
          run: () => this.openItem(item)
        }
      ];
      if (song && item.albumId)
        buttons.push({
          icon: "chevron_right",
          label: "Details",
          run: () =>
            this.openView({
              type: "list",
              browseId: item.albumId,
              header: { title: item.album, artist: item.artist, line: "", image: item.image }
            })
        });
      return [buttons];
    }
    if (view.type === "topic") return [];
    const back = [
      { icon: "arrow_back", label: "Back", round: true, run: () => this.consumeBackRequest() }
    ];
    if (!this.playable(view).length) return [back];
    return [
      back,
      [
        { icon: "play_arrow", label: "Play", main: true, run: () => this.playAll(view, false) },
        { icon: "shuffle", label: "Shuffle", run: () => this.playAll(view, true) }
      ]
    ];
  },

  renderHead(view, bars) {
    if (view.tab === "search")
      return `<div class="music-search">${bars.join("")}${
        view.items?.length && view.state === "ready" ? "<h2>Results</h2>" : ""
      }</div>`;
    const featured = this.featured(view);
    if (featured) return banner(featured.shelf, featured.item, bars[0]);
    if (view.tab === "explore")
      return pageName("Explore", "Moods, moments and genres for every listening room.");
    if (view.tab === "library") return pageName("Library", "Your likes and playlists.");
    if (!view.header)
      return bars.length
        ? `<div class="music-detail-back">${bars[0]}<h1>${escapeHtml(view.title || "")}</h1></div>`
        : "";
    const album = view.type === "list" && /^MPRE/.test(view.browseId);
    const kind = view.type === "artist" ? "Artist" : album ? "Album" : "Playlist";
    return listHead(view.header, kind, songsOf(view).length, bars);
  },

  /** Search keeps its box; a list's cover scrolls away after two songs. */
  headShown(view) {
    if (view.tab === "search") return true;
    return this.zone !== "body" || view.row < (view.columns === 1 ? 2 : 1);
  },

  drawnRows(view, row) {
    if (view.tab === "search") return 5;
    if (view.columns === 1) return this.headShown(view) ? 3 : 7;
    return row.across === 3 ? 5 : 3;
  },

  land(view) {
    const last = this.bars(view).length - 1;
    this.zone = last > 0 ? "bar" : "body";
    this.barRow = Math.max(0, last);
  },

  emptyWords(view) {
    if (view.tab !== "search") return ["Nothing to play", "This page didn't list any tracks."];
    return view.query
      ? ["No results", `Nothing matched “${view.query}”.`]
      : ["Search music", "Find a song, an album, an artist or a playlist."];
  },

  submitSearch() {
    const query = this.typedSearch();
    this.dialog = null;
    if (query) this.readAgain(Object.assign(this.view(), { query }));
    else this.render();
  },

  readAgain(view) {
    Object.assign(view, { row: 0, cols: {}, items: [], next: "", moveIn: this.zone === "bar" });
    void this.load(view);
  },

  card(item, row, col) {
    const view = this.view();
    const focused = this.zone === "body" && view.row === row && this.column(row) === col;
    const current = item.kind === "song" && MusicPlayer.song()?.id === item.id;
    const name = `focusable${focused ? " focused" : ""}${current ? " is-playing" : ""}${
      item.kind === "artist" ? " is-round" : ""
    }`;
    const at = `data-row="${row}" data-col="${col}"`;
    if (view.columns === 1) {
      const kind = view.tab === "search" && item.kind !== "song" ? NAMES[item.kind] : "";
      const by = String(item.artist || "");
      const words = [kind && !by.startsWith(kind) ? kind : "", by, item.album];
      const number = view.header
        ? `<b class="music-line-number">${current ? icon("graphic_eq") : row + 1}</b>`
        : "";
      return `<button class="music-line ${name}" ${at}>${number}<span class="music-line-image">${cover(
        item.image,
        LINE
      )}</span><span class="music-line-words"><span>${escapeHtml(item.title)}</span><i>${escapeHtml(
        words.filter(Boolean).join(" · ")
      )}</i></span><span class="music-line-length">${escapeHtml(item.length || "")}</span></button>`;
    }
    if (item.kind === "mood")
      return `<button class="music-mood ${name}" ${at} data-mood="${escapeAttribute(
        item.id
      )}" style="background-color:${item.color}"><strong>${escapeHtml(
        item.title
      )}</strong><em>BROWSE</em><span>${cover(moodCover(item), 240)}</span></button>`;
    const picture =
      item.kind === "liked" ? `<b class="music-no-cover">${icon("favorite")}</b>` : "";
    return `<button class="music-card ${name}" ${at}>
      <span class="music-card-image">${picture || cover(item.image)}${
        focused ? `<b class="music-card-play">${icon("play_arrow")}</b>` : ""
      }</span>
      <span class="music-card-title">${escapeHtml(item.title)}</span>
      <span class="music-card-line">${escapeHtml(item.artist || NAMES[item.kind] || "")}&nbsp;</span>
    </button>`;
  },

  render() {
    MediaScreenBase.render.call(this);
    if (this.destroyed || this.player || !this.container) return;
    const shown = this.view().state === "ready" ? this.rows() : [];
    const moods = shown
      .slice(this.view().row, this.view().row + 5)
      .reduce((all, row) => all.concat(row.items), [])
      .filter((item) => item.kind === "mood");
    wantMoodCovers(moods, (mood) => this.showMoodCover(mood));
  },

  showMoodCover(mood) {
    if (this.destroyed || !this.container) return;
    const tile = Array.from(this.container.querySelectorAll("[data-mood]")).find(
      (node) => node.dataset.mood === mood.id
    );
    if (tile) tile.querySelector("span").innerHTML = cover(moodCover(mood), 240);
  },

  /** Another song, or it paused: only the button on top changes, unless it's new. */
  refreshSong() {
    if (this.destroyed || this.player || !this.container) return;
    const chip = this.container.querySelector(".nutube-top .is-wide");
    const [button] = this.middleButtons();
    if (chip && button) chip.innerHTML = button.html;
    else if (!this.dialog && this.zone !== "sidebar") this.render();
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

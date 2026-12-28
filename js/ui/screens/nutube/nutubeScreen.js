// NuTube (fork): YouTube inside the app, after Android's YouTubeScreen.kt: topic
// pages, search, channels and the player, plus your own Home, Subscriptions,
// History and Playlists once you sign in. Not here yet: Shorts, comments, likes and downloads.
import {
  NuTubeSettings,
  QUALITY_HEIGHTS,
  SPONSOR_CATEGORIES
} from "../../../nutube/nutubeSettings.js";
import { YouTubeAccount } from "../../../nutube/youtubeAccount.js";
import { SEARCH_FILTERS, TOPICS, YouTube } from "../../../nutube/youtubeClient.js";
import { AccountPages } from "../../../nutube/youtubeTvPages.js";
import { escapeAttribute, escapeHtml } from "../home/homeUtils.js";
import { MediaScreenBase, clamp } from "./mediaScreenBase.js";
import { icon } from "./mediaTopBar.js";
import { NuTubePlayer } from "./nutubePlayer.js";

const HOME_SHELVES_EACH = 2;
const TABS = [
  { id: "home", title: "Home", icon: "home" },
  { id: "subscriptions", title: "Subscriptions", icon: "subscriptions" },
  { id: "history", title: "History", icon: "history" },
  { id: "playlists", title: "Playlists", icon: "playlist_play" },
  ...TOPICS
];
const ACCOUNT_TABS = ["subscriptions", "history", "playlists"];
const ACCOUNT_CACHE_MS = 5 * 60 * 1000;

export const NuTubeScreen = {
  ...MediaScreenBase,
  route: "nutube",
  logo: '<img class="nutube-logo" src="assets/images/nutube_logo.png" alt="NuTube" />',
  searchInTop: true,
  shelfFits: 2,
  words: {
    search: "Search YouTube",
    searchHint: "Videos and channels",
    settings: "NuTube settings",
    settingsNote:
      "SponsorBlock skips the parts of videos that its community has marked. sponsor.ajay.app is asked about each video by a shortened code, not by name."
  },

  onNewOwner() {
    this.accountPages = new Map();
  },

  // The app's screen saver waits while a video plays (ambientPlaybackPolicy.js).
  isTrailerPlaying() {
    return Boolean(this.player);
  },

  getTrailerPlaybackSnapshot() {
    return this.player ? this.player.snapshot() : null;
  },

  async accountPage(id) {
    const saved = this.accountPages.get(id);
    if (saved && Date.now() - saved.at < ACCOUNT_CACHE_MS) return saved.page;
    const pages = this.accountPages;
    const page = await AccountPages[id]();
    pages.set(id, { at: Date.now(), page });
    return page;
  },

  async readView(view) {
    if (view.type === "topic") {
      const signedIn = Boolean(YouTubeAccount.current());
      const own = ACCOUNT_TABS.includes(view.tab);
      if (own && !signedIn)
        throw Object.assign(new Error("A code to enter on your phone will show here."), {
          signIn: `Sign in to see your ${TABS.find((tab) => tab.id === view.tab).title}`
        });
      view.account = own || (view.tab === "home" && signedIn);
      if (view.account) {
        const page = await this.accountPage(view.tab);
        Object.assign(view, page);
        if (page.channels?.length) {
          view.side = [{ title: "All" }].concat(page.channels);
          view.all = page;
          view.pick = 0;
          view.sideAt = 0;
        }
      } else
        view.shelves =
          view.tab === "home" ? await this.homeShelves() : await this.topicShelves(view.tab);
      return;
    }
    let page;
    if (view.type === "playlist") page = await AccountPages.playlist(view.playlistId);
    else if (view.type === "search") page = await YouTube.search(view.query, view.filter);
    else page = await YouTube.channel(view.channelId);
    view.items = page.items;
    view.next = page.next;
  },

  /** Subscriptions: everything newest first, or one channel's videos beside the list. */
  async pickSide(view, at) {
    view.pick = at;
    view.sideAt = at;
    view.row = 0;
    view.cols = {};
    let page = view.all;
    if (at) {
      view.paneLoading = true;
      this.zone = "side";
      this.render();
      page = await YouTube.channel(view.side[at].id).catch(() => ({ items: [], next: "" }));
      if (view.pick !== at) return;
      view.paneLoading = false;
    }
    view.account = !at;
    Object.assign(view, {
      shelves: page.shelves || [],
      items: page.items,
      itemsTitle: at ? "Latest videos" : page.itemsTitle,
      next: page.next
    });
    if (this.destroyed || this.view() !== view) return;
    if (this.zone === "side" && view.sideAt === at && this.hasRows(view)) this.zone = "body";
    if (!this.dialog && !this.player) this.render();
  },

  readMore(view, next) {
    return view.account
      ? AccountPages.more(next)
      : YouTube.more(view.type === "search" ? "search" : "browse", next);
  },

  /** A topic with a single row, like Gaming, shows all of it at once. */
  async topicShelves(id) {
    const shelves = await YouTube.topic(id);
    return shelves.length === 1 ? [{ ...shelves[0], across: this.columns }] : shelves;
  },

  /** A little of each topic. One that fails is left out unless they all do. */
  async homeShelves() {
    let failure = null;
    const pages = await Promise.all(
      TOPICS.map((topic) =>
        YouTube.topic(topic.id).then(
          (shelves) =>
            shelves.slice(0, HOME_SHELVES_EACH).map((shelf) => ({
              ...shelf,
              title: shelf.title.includes(topic.title)
                ? shelf.title
                : `${topic.title} · ${shelf.title}`
            })),
          (error) => {
            failure = error;
            return [];
          }
        )
      )
    );
    const shelves = [];
    for (let i = 0; i < HOME_SHELVES_EACH; i += 1)
      pages.forEach((page) => page[i] && shelves.push(page[i]));
    if (!shelves.length && failure) throw failure;
    return shelves;
  },

  openItem(item) {
    if (!item) return;
    if (item.kind === "channel") {
      this.openView({ type: "channel", channelId: item.id, title: item.title });
      return;
    }
    if (item.kind === "playlist") {
      this.openView({
        type: "playlist",
        account: true,
        playlistId: item.id,
        title: item.id === "WL" ? "Watch Later" : item.title
      });
      return;
    }
    this.closePlayer({ redraw: false });
    this.player = new NuTubePlayer(this.container, item, { onClose: () => this.closePlayer() });
  },

  tabs() {
    return TABS;
  },

  middleButtons() {
    return [{ id: "search", icon: "search", label: "Search", run: () => this.openSearch() }];
  },

  bars(view) {
    if (view.type !== "search") return [];
    return [
      SEARCH_FILTERS.map((filter) => ({
        label: filter.title,
        compact: true,
        on: view.filter === filter.id,
        run: () => {
          Object.assign(view, { filter: filter.id, row: 0, cols: {}, items: [], shelves: null });
          void this.load(view);
        }
      }))
    ];
  },

  card(item, row, col) {
    const focused = this.zone === "body" && this.view().row === row && this.column(row) === col;
    const kind = { channel: "Channel", playlist: "Playlist" }[item.kind];
    const badge = item.live ? "LIVE" : kind || item.length || "";
    const corner = badge
      ? `<b class="${item.live ? "nutube-live" : "nutube-card-length"}">${escapeHtml(badge)}</b>`
      : "";
    const video = item.kind === "video";
    const started = video && !item.live && item.watched > 0;
    const seen = started
      ? `${item.watched >= 5 && item.watched < 95 ? '<b class="nutube-card-resume">Resume</b>' : ""}<i class="nutube-card-watched"><i style="width:${
          item.watched >= 95 ? 100 : clamp(item.watched, 0, 100)
        }%"></i></i>`
      : "";
    const picture = item.image ? `<img src="${escapeAttribute(item.image)}" alt="" />` : "";
    return `<button class="nutube-card focusable${focused ? " focused" : ""}" data-row="${row}" data-col="${col}">
      <span class="nutube-card-image">${picture}${seen}${corner}${
        focused && video ? `<b class="nutube-card-play">${icon("play_arrow")}</b>` : ""
      }</span>
      <span class="nutube-card-title">${escapeHtml(item.title)}</span>
      <span class="nutube-card-line"><b>${escapeHtml(item.channel || "")}</b>${escapeHtml(
        (item.channel && item.meta ? " · " : "") + (item.meta || "")
      )}&nbsp;</span>
    </button>`;
  },

  settingRows() {
    const settings = NuTubeSettings.get();
    const rows = [
      {
        label: "Quality",
        value: settings.quality ? `${settings.quality}p` : "Auto",
        run: () =>
          NuTubeSettings.set({
            quality:
              QUALITY_HEIGHTS[
                (QUALITY_HEIGHTS.indexOf(settings.quality) + 1) % QUALITY_HEIGHTS.length
              ]
          })
      },
      {
        label: "SponsorBlock",
        value: settings.sponsorBlock ? "On" : "Off",
        run: () => NuTubeSettings.set({ sponsorBlock: !settings.sponsorBlock })
      }
    ];
    if (settings.sponsorBlock)
      SPONSOR_CATEGORIES.forEach(([id, name]) => {
        const on = settings.sponsorCategories.includes(id);
        rows.push({
          label: `Skip: ${name}`,
          value: on ? "On" : "Off",
          run: () =>
            NuTubeSettings.set({
              sponsorCategories: on
                ? settings.sponsorCategories.filter((entry) => entry !== id)
                : settings.sponsorCategories.concat(id)
            })
        });
      });
    return rows;
  }
};

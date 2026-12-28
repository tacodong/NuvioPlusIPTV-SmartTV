// NuTube (fork): YouTube inside the app, after Android's YouTubeScreen.kt: topic
// pages, search, channels and the player, plus your own Home, Subscriptions and
// Library once you sign in. Not here yet: Shorts, comments, likes and downloads.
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
import { NuTubePlayer } from "./nutubePlayer.js";

const HOME_SHELVES_EACH = 2;
const TABS = [{ id: "home", title: "Home" }, ...TOPICS];
const ACCOUNT_TABS = [
  { id: "home", title: "Home" },
  { id: "subscriptions", title: "Subscriptions" },
  { id: "library", title: "Library" },
  ...TOPICS
];
const ACCOUNT_CACHE_MS = 5 * 60 * 1000;

export const NuTubeScreen = {
  ...MediaScreenBase,
  route: "nutube",
  logo: "Nu<b>Tube</b>",
  searchFilters: SEARCH_FILTERS,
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
      view.account =
        view.tab === "subscriptions" ||
        view.tab === "library" ||
        (view.tab === "home" && Boolean(YouTubeAccount.current()));
      if (view.account) Object.assign(view, await this.accountPage(view.tab));
      else
        view.shelves =
          view.tab === "home" ? await this.homeShelves() : await YouTube.topic(view.tab);
      return;
    }
    let page;
    if (view.type === "playlist") page = await AccountPages.playlist(view.playlistId);
    else if (view.type === "history") page = await AccountPages.history();
    else if (view.type === "search") page = await YouTube.search(view.query, view.filter);
    else page = await YouTube.channel(view.channelId);
    view.items = page.items;
    view.next = page.next;
  },

  readMore(view, next) {
    return view.account
      ? AccountPages.more(next)
      : YouTube.more(view.type === "search" ? "search" : "browse", next);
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
    if (item.kind === "page") {
      this.openView({ type: "history", account: true, title: "History" });
      return;
    }
    this.closePlayer({ redraw: false });
    this.player = new NuTubePlayer(this.container, item, { onClose: () => this.closePlayer() });
  },

  tabs() {
    return YouTubeAccount.current() ? ACCOUNT_TABS : TABS;
  },

  card(item, row, col) {
    const focused = this.zone === "body" && this.view().row === row && this.column(row) === col;
    const corner = item.live
      ? '<b class="nutube-live">LIVE</b>'
      : item.length
        ? `<b class="nutube-card-length">${escapeHtml(item.length)}</b>`
        : "";
    const seen = item.watched
      ? `<i class="nutube-card-watched"><i style="width:${clamp(item.watched, 0, 100)}%"></i></i>`
      : "";
    const second = { channel: "Channel", playlist: "Playlist" }[item.kind] || item.channel || "";
    const picture = item.image ? `<img src="${escapeAttribute(item.image)}" alt="" />` : "";
    return `<button class="nutube-card focusable${item.kind === "channel" ? " is-channel" : ""}${
      focused ? " focused" : ""
    }" data-row="${row}" data-col="${col}">
      <span class="nutube-card-image">${picture}${corner}${seen}</span>
      <span class="nutube-card-title">${escapeHtml(item.title)}</span>
      <span class="nutube-card-line">${escapeHtml(second)}</span>
      <span class="nutube-card-line">${escapeHtml(item.meta || "")}</span>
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

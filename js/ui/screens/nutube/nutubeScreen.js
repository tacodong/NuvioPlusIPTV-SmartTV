// NuTube (fork): YouTube inside the app, after Android's YouTubeScreen.kt. This
// first version has YouTube's topic pages, search, channels and the player. Not
// here yet: signing in, subscriptions, playlists, Shorts, comments and downloads.
//
// Keys: Back goes from the videos to the top buttons, then the side menu.
import { LayoutPreferences } from "../../../data/local/layoutPreferences.js";
import {
  NuTubeSettings,
  QUALITY_HEIGHTS,
  SPONSOR_CATEGORIES
} from "../../../nutube/nutubeSettings.js";
import { SEARCH_FILTERS, TOPICS, YouTube } from "../../../nutube/youtubeClient.js";
import {
  activateLegacySidebarAction,
  bindRootSidebarEvents,
  getRootSidebarNodes,
  getRootSidebarSelectedNode,
  getSidebarProfileState,
  isRootSidebarNode,
  isSelectedSidebarAction,
  renderRootSidebar,
  setLegacySidebarExpanded,
  setModernSidebarExpanded
} from "../../components/sidebarNavigation.js";
import { allowDpadRepeat, resetDpadRepeat } from "../../navigation/dpadRepeatThrottle.js";
import { focusWithoutScroll } from "../../navigation/focusWithoutScroll.js";
import { Router } from "../../navigation/routerState.js";
import { ScreenUtils } from "../../navigation/screen.js";
import { escapeAttribute, escapeHtml } from "../home/homeUtils.js";
import { NuTubePlayer } from "./nutubePlayer.js";

const ROUTE = "nutube";
const COLUMNS = 4;
const ROWS_DRAWN = 3;
const HOME_SHELVES_EACH = 2;
const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const TABS = [{ id: "home", title: "Home" }, ...TOPICS];

const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

export function mediaKey(event) {
  const key = String(event?.key || "");
  const code = Number(event?.originalKeyCode || event?.keyCode || 0);
  if (key === "MediaPlayPause" || code === 179 || code === 10252) return "toggle";
  if (key === "MediaPlay" || code === 415) return "play";
  if (key === "MediaPause" || code === 19) return "pause";
  if (key === "MediaFastForward" || code === 417) return "forward";
  if (key === "MediaRewind" || code === 412) return "rewind";
  return "";
}

/** The page's rows of cards: a shelf is one row, a plain list goes four across. */
export function rowsOf(view) {
  if (view.shelves) return view.shelves.map(({ title, items }) => ({ title, items }));
  const rows = [];
  for (let i = 0; i < (view.items || []).length; i += COLUMNS)
    rows.push({ title: "", items: view.items.slice(i, i + COLUMNS) });
  return rows;
}

function topicView(tab) {
  return { type: "topic", tab, state: "loading", row: 0, cols: {} };
}

export const NuTubeScreen = {
  container: null,

  async mount() {
    this.container = document.getElementById("nutube");
    ScreenUtils.show(this.container);
    this.destroyed = false;
    this.layoutPrefs = LayoutPreferences.get();
    this.sidebarExpanded = false;
    this.player = null;
    this.dialog = null;
    this.zone = "top";
    this.topIndex = 0;
    // The page you were on, if you've been here since the app started.
    this.views = this.views?.length ? this.views : [topicView("home")];
    getSidebarProfileState({ cacheOnly: true })
      .then((profile) => {
        if (!profile || this.destroyed) return;
        this.sidebarProfile = profile;
        this.render();
      })
      .catch(() => {});
    this.clickBound = (event) => this.handleClick(event);
    this.container.addEventListener("click", this.clickBound);
    this.topIndex = this.tabPosition();
    if (this.view().state === "ready") this.zone = "body";
    else void this.load(this.view());
    this.render();
  },

  cleanup() {
    this.destroyed = true;
    this.closePlayer({ redraw: false });
    resetDpadRepeat(this);
    if (this.clickBound) this.container?.removeEventListener("click", this.clickBound);
    this.clickBound = null;
    if (this.container) this.container.innerHTML = "";
    ScreenUtils.hide(this.container);
  },

  // The app's screen saver waits while a video plays (ambientPlaybackPolicy.js).
  isTrailerPlaying() {
    return Boolean(this.player);
  },

  getTrailerPlaybackSnapshot() {
    return this.player ? this.player.snapshot() : null;
  },

  // ---- pages ---------------------------------------------------------------

  view() {
    return this.views[this.views.length - 1];
  },

  async load(view) {
    view.state = "loading";
    this.render();
    try {
      if (view.type === "topic") {
        view.shelves =
          view.tab === "home" ? await this.homeShelves() : await YouTube.topic(view.tab);
      } else {
        const page =
          view.type === "search"
            ? await YouTube.search(view.query, view.filter)
            : await YouTube.channel(view.channelId);
        view.items = page.items;
        view.next = page.next;
      }
      view.state = "ready";
    } catch (error) {
      view.state = "error";
      view.message = String(error?.message || error?.errorText || "YouTube couldn't be reached.");
    }
    if (this.destroyed || this.view() !== view) return;
    if (view.state === "ready" && view.moveIn && this.zone === "top" && rowsOf(view).length)
      this.zone = "body";
    view.moveIn = false;
    this.render();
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

  async loadMore(view) {
    if (!view.next || view.loadingMore) return;
    view.loadingMore = true;
    const next = view.next;
    try {
      const page = await YouTube.more(view.type === "search" ? "search" : "browse", next);
      const known = new Set(view.items.map((item) => item.kind + item.id));
      view.items = view.items.concat(page.items.filter((item) => !known.has(item.kind + item.id)));
      view.next = page.next === next ? "" : page.next;
    } catch (_) {
      view.next = "";
    }
    view.loadingMore = false;
    if (!this.destroyed && this.view() === view && !this.dialog) this.render();
  },

  openTab(id) {
    if (this.view().type === "topic" && this.view().tab === id && this.view().state === "ready") {
      this.zone = rowsOf(this.view()).length ? "body" : "top";
      this.render();
      return;
    }
    this.views = [topicView(id)];
    void this.load(this.view());
  },

  openView(view) {
    this.views.push({ row: 0, cols: {}, moveIn: true, ...view });
    this.zone = "top";
    this.topIndex = 0;
    void this.load(this.view());
  },

  openItem(item) {
    if (!item) return;
    if (item.kind === "channel") {
      this.openView({ type: "channel", channelId: item.id, title: item.title });
      return;
    }
    this.closePlayer({ redraw: false });
    this.player = new NuTubePlayer(this.container, item, { onClose: () => this.closePlayer() });
  },

  closePlayer({ redraw = true } = {}) {
    if (!this.player) return;
    this.player.destroy();
    this.player = null;
    if (redraw) this.render();
  },

  // ---- drawing -------------------------------------------------------------

  tabPosition() {
    return this.view().type === "topic"
      ? Math.max(
          0,
          TABS.findIndex((tab) => tab.id === this.view().tab)
        )
      : 0;
  },

  topButtons() {
    const view = this.view();
    const buttons = [];
    if (view.type === "topic")
      TABS.forEach((tab) =>
        buttons.push({
          label: tab.title,
          on: view.tab === tab.id,
          run: () => this.openTab(tab.id)
        })
      );
    if (view.type === "search")
      SEARCH_FILTERS.forEach((filter) =>
        buttons.push({
          label: filter.title,
          on: view.filter === filter.id,
          run: () => {
            view.filter = filter.id;
            view.row = 0;
            view.cols = {};
            view.items = [];
            void this.load(view);
          }
        })
      );
    buttons.push({ label: "Search", run: () => this.openSearch() });
    buttons.push({ label: "Settings", run: () => this.openSettings() });
    return buttons;
  },

  card(item, row, col) {
    const focused = this.zone === "body" && this.view().row === row && this.column(row) === col;
    const corner = item.live
      ? '<b class="nutube-live">LIVE</b>'
      : item.length
        ? `<b class="nutube-card-length">${escapeHtml(item.length)}</b>`
        : "";
    const second = item.kind === "channel" ? "Channel" : item.channel || "";
    return `<button class="nutube-card focusable${item.kind === "channel" ? " is-channel" : ""}${
      focused ? " focused" : ""
    }" data-row="${row}" data-col="${col}">
      <span class="nutube-card-image"><img src="${escapeAttribute(item.image)}" alt="" />${corner}</span>
      <span class="nutube-card-title">${escapeHtml(item.title)}</span>
      <span class="nutube-card-line">${escapeHtml(second)}</span>
      <span class="nutube-card-line">${escapeHtml(item.meta || "")}</span>
    </button>`;
  },

  column(row) {
    const items = rowsOf(this.view())[row]?.items || [];
    return clamp(this.view().cols[row] || 0, 0, Math.max(0, items.length - 1));
  },

  renderBody() {
    const view = this.view();
    if (view.state === "loading") return '<div class="nutube-spinner"></div>';
    if (view.state === "error")
      return `<div class="nutube-message"><strong>YouTube didn't load</strong><span>${escapeHtml(
        view.message
      )}</span><button class="nutube-pill focusable${
        this.zone === "body" ? " focused" : ""
      }" data-retry="1">Try again</button></div>`;
    const rows = rowsOf(view);
    if (!rows.length) return '<div class="nutube-message"><strong>Nothing found</strong></div>';
    view.row = clamp(view.row, 0, rows.length - 1);
    return rows
      .slice(view.row, view.row + ROWS_DRAWN)
      .map((entry, i) => {
        const row = view.row + i;
        const first = Math.max(0, this.column(row) - (COLUMNS - 1));
        return `<section class="nutube-row">${
          entry.title ? `<h2>${escapeHtml(entry.title)}</h2>` : ""
        }<div class="nutube-cards">${entry.items
          .slice(first, first + COLUMNS)
          .map((item, n) => this.card(item, row, first + n))
          .join("")}</div></section>`;
      })
      .join("");
  },

  render() {
    if (this.destroyed || this.player || !this.container) return;
    const view = this.view();
    const buttons = this.topButtons();
    this.topIndex = clamp(this.topIndex, 0, buttons.length - 1);
    const title =
      view.type === "search" ? `“${view.query}”` : view.type === "channel" ? view.title : "";
    this.container.innerHTML = `
      <div class="home-shell home-screen-shell nutube-shell mui-screen">
        ${renderRootSidebar({
          selectedRoute: ROUTE,
          profile: this.sidebarProfile,
          layout: this.layoutPrefs,
          expanded: Boolean(this.sidebarExpanded)
        })}
        <main class="home-main nutube-main">
          <div class="nutube-top">
            <span class="nutube-logo">Nu<b>Tube</b></span>
            ${title ? `<span class="nutube-page-title">${escapeHtml(title)}</span>` : ""}
            ${buttons
              .map(
                (button, i) =>
                  `<button class="nutube-pill focusable${button.on ? " is-on" : ""}${
                    this.zone === "top" && i === this.topIndex ? " focused" : ""
                  }" data-top="${i}">${escapeHtml(button.label)}</button>`
              )
              .join("")}
          </div>
          <div class="nutube-body">${this.renderBody()}</div>
        </main>
        ${this.renderDialog()}
      </div>`;
    ScreenUtils.indexFocusables(this.container);
    bindRootSidebarEvents(this.container, {
      currentRoute: ROUTE,
      onSelectedAction: () => this.focusMain(),
      onExpandSidebar: () => this.focusSidebar()
    });
    if (this.zone === "sidebar") this.focusSidebar();
    else if (this.dialog?.type !== "search") {
      const target = this.container.querySelector(
        this.dialog ? ".nutube-dialog .focused" : ".nutube-main .focused"
      );
      if (target) focusWithoutScroll(target);
    }
  },

  // ---- search and settings ---------------------------------------------------

  openSearch() {
    this.dialog = { type: "search" };
    this.render();
    this.container.querySelector(".nutube-dialog input")?.focus();
  },

  submitSearch() {
    const query = String(this.container.querySelector(".nutube-dialog input")?.value || "").trim();
    this.dialog = null;
    if (!query) {
      this.render();
      return;
    }
    // A new search takes the last one's place.
    if (this.view().type === "search") this.views.pop();
    this.openView({ type: "search", query, filter: "all" });
  },

  openSettings() {
    this.dialog = { type: "settings", index: 0 };
    this.render();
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
  },

  renderDialog() {
    if (!this.dialog) return "";
    if (this.dialog.type === "search")
      return `<div class="nutube-dialog"><div class="nutube-dialog-box"><h2>Search YouTube</h2>
        <input class="nutube-input" type="text" autocomplete="off" placeholder="Videos and channels" /></div></div>`;
    return `<div class="nutube-dialog"><div class="nutube-dialog-box"><h2>NuTube settings</h2>${this.settingRows()
      .map(
        (row, i) =>
          `<button class="nutube-sheet-row focusable${
            i === this.dialog.index ? " focused" : ""
          }" data-setting="${i}"><span>${escapeHtml(row.label)}</span><b>${escapeHtml(row.value)}</b></button>`
      )
      .join(
        ""
      )}<p>SponsorBlock skips the parts of videos that its community has marked. sponsor.ajay.app is asked about each video by a shortened code, not by name.</p></div></div>`;
  },

  // ---- focus and keys --------------------------------------------------------

  focusSidebar() {
    this.zone = "sidebar";
    if (this.layoutPrefs?.modernSidebar && !this.sidebarExpanded) {
      this.sidebarExpanded = true;
      setModernSidebarExpanded(this.container, true);
    }
    const target =
      getRootSidebarSelectedNode(this.container, this.layoutPrefs) ||
      getRootSidebarNodes(this.container, this.layoutPrefs)[0];
    if (!target) return;
    this.container
      .querySelectorAll(".focusable.focused")
      .forEach((node) => node.classList.remove("focused"));
    target.classList.add("focused");
    focusWithoutScroll(target);
    if (!this.layoutPrefs?.modernSidebar) setLegacySidebarExpanded(this.container, true);
  },

  focusMain() {
    if (this.layoutPrefs?.modernSidebar && this.sidebarExpanded) {
      this.sidebarExpanded = false;
      setModernSidebarExpanded(this.container, false);
    }
    this.zone = this.hasBody() ? "body" : "top";
    this.render();
  },

  onSidebarReselect() {
    this.focusMain();
  },

  hasBody() {
    const view = this.view();
    return view.state === "error" || (view.state === "ready" && rowsOf(view).length > 0);
  },

  consumeBackRequest() {
    if (this.player) {
      if (!this.player.onBack()) this.closePlayer();
      return true;
    }
    if (this.dialog) {
      this.dialog = null;
      this.render();
      return true;
    }
    if (this.zone === "sidebar") {
      Router.navigate("home");
      return true;
    }
    if (this.views.length > 1) {
      this.views.pop();
      this.topIndex = this.tabPosition();
      this.zone = this.hasBody() ? "body" : "top";
      if (this.view().state === "loading") void this.load(this.view());
      else this.render();
      return true;
    }
    if (this.zone === "body") {
      this.view().row = 0;
      this.zone = "top";
      this.topIndex = this.tabPosition();
      this.render();
      return true;
    }
    this.focusSidebar();
    return true;
  },

  onSidebarKey(code) {
    const focused = this.container.querySelector(".focusable.focused");
    if (code === KEY.UP || code === KEY.DOWN) {
      const nodes = getRootSidebarNodes(this.container, this.layoutPrefs).filter(
        (node) => node.isConnected
      );
      const next =
        nodes[clamp(nodes.indexOf(focused) + (code === KEY.UP ? -1 : 1), 0, nodes.length - 1)];
      if (!next) return;
      focused?.classList.remove("focused");
      next.classList.add("focused");
      focusWithoutScroll(next);
    } else if (code === KEY.RIGHT) this.focusMain();
    else if (code === KEY.ENTER && focused && isRootSidebarNode(focused)) {
      const action = String(focused.dataset.action || "");
      activateLegacySidebarAction(action, ROUTE);
      if (isSelectedSidebarAction(action, ROUTE)) this.focusMain();
    }
  },

  onBodyKey(code, event) {
    const view = this.view();
    if (view.state === "error") {
      if (code === KEY.ENTER && !event.repeat) void this.load(view);
      else if (code === KEY.UP) this.zone = "top";
      else if (code === KEY.LEFT) {
        this.focusSidebar();
        return;
      }
      this.render();
      return;
    }
    const rows = rowsOf(view);
    const col = this.column(view.row);
    if (code === KEY.ENTER) {
      if (!event.repeat) this.openItem(rows[view.row]?.items[col]);
      return;
    }
    if (code === KEY.LEFT && col === 0) {
      this.focusSidebar();
      return;
    }
    if (code === KEY.LEFT) view.cols[view.row] = col - 1;
    else if (code === KEY.RIGHT)
      view.cols[view.row] = Math.min(col + 1, rows[view.row].items.length - 1);
    else if (code === KEY.UP && view.row === 0) {
      this.zone = "top";
      this.topIndex = this.tabPosition();
    } else {
      const next = clamp(view.row + (code === KEY.UP ? -1 : 1), 0, rows.length - 1);
      // In a plain list the highlight goes straight up and down.
      if (!view.shelves) view.cols[next] = col;
      view.row = next;
    }
    this.render();
    if (!view.shelves && view.row >= rows.length - 2) void this.loadMore(view);
  },

  onKeyDown(event) {
    if (!this.container) return;
    const code = Number(event?.keyCode || 0);
    if (this.player) {
      event?.preventDefault?.();
      this.player.onKeyDown(event, mediaKey(event));
      return;
    }
    if (this.dialog?.type === "search") {
      if (code === KEY.ENTER) {
        event?.preventDefault?.();
        // The OK that opened the box is still held.
        if (!event.repeat) this.submitSearch();
      }
      return; // the box gets every other key
    }
    if (![KEY.LEFT, KEY.UP, KEY.RIGHT, KEY.DOWN, KEY.ENTER].includes(code)) return;
    event?.preventDefault?.();
    if (code !== KEY.ENTER && !allowDpadRepeat(this, event, { horizontalMs: 120, verticalMs: 120 }))
      return;
    if (this.dialog) {
      const rows = this.settingRows();
      if (code === KEY.UP || code === KEY.DOWN)
        this.dialog.index = clamp(
          this.dialog.index + (code === KEY.UP ? -1 : 1),
          0,
          rows.length - 1
        );
      else if (code === KEY.ENTER && !event.repeat) rows[this.dialog.index]?.run();
      this.render();
      return;
    }
    if (this.zone === "sidebar") {
      this.onSidebarKey(code);
      return;
    }
    if (this.zone === "body") {
      this.onBodyKey(code, event);
      return;
    }
    const buttons = this.topButtons();
    if (code === KEY.ENTER) {
      if (!event.repeat) buttons[this.topIndex]?.run();
      return;
    }
    if (code === KEY.LEFT && this.topIndex === 0) {
      this.focusSidebar();
      return;
    }
    if (code === KEY.LEFT || code === KEY.RIGHT) this.topIndex += code === KEY.LEFT ? -1 : 1;
    else if (code === KEY.DOWN && this.hasBody()) this.zone = "body";
    this.render();
  },

  onKeyUp(event) {
    if (Number(event?.keyCode || 0) !== KEY.ENTER) resetDpadRepeat(this);
  },

  handleClick(event) {
    const target = event.target;
    if (this.player) {
      this.player.onClick(target);
      return;
    }
    const setting = target.closest?.("[data-setting]");
    const top = target.closest?.("[data-top]");
    const card = target.closest?.("[data-row]");
    if (setting) {
      this.dialog.index = Number(setting.dataset.setting);
      this.settingRows()[this.dialog.index]?.run();
      this.render();
    } else if (this.dialog) {
      if (target.classList?.contains("nutube-dialog")) this.consumeBackRequest();
    } else if (target.closest?.("[data-retry]")) void this.load(this.view());
    else if (top) {
      this.zone = "top";
      this.topIndex = Number(top.dataset.top);
      this.topButtons()[this.topIndex]?.run();
    } else if (card) {
      const view = this.view();
      const row = Number(card.dataset.row);
      this.zone = "body";
      view.cols[row] = Number(card.dataset.col);
      view.row = row;
      this.openItem(rowsOf(view)[row]?.items[view.cols[row]]);
    }
  }
};

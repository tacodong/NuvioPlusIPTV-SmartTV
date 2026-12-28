// NuTube and Music (fork): what the two sections share: the menu, the buttons on
// top, rows of cards, search, settings, signing in to YouTube, and the remote.
// Each section adds its own pages, cards and player.
//
// The remote is in one zone at a time: "top" (the round buttons), "bar" (buttons in
// the page: Play, search filters), "side" (a list down the left), "body" (the
// cards) or "sidebar" (the app's menu). Back goes from the page to the top buttons,
// then the menu.
import { ProfileManager } from "../../../core/profile/profileManager.js";
import { QrCodeGenerator } from "../../../core/qr/qrCodeGenerator.js";
import { LayoutPreferences } from "../../../data/local/layoutPreferences.js";
import { YouTubeAccount } from "../../../nutube/youtubeAccount.js";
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
import { mediaKey } from "./mediaKey.js";
import { clockText, icon, pageButton, topButton } from "./mediaTopBar.js";

const SIDE_DRAWN = 13;
const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/**
 * The page's rows of cards: a shelf is one row, or several with `across` cards
 * each. A plain list under them goes `columns` across.
 */
export function rowsOf(view, columns = 5) {
  const rows = [];
  const split = (items, across, title) => {
    for (let i = 0; i < items.length; i += across)
      rows.push({
        title: i ? "" : title || "",
        items: items.slice(i, i + across),
        across,
        list: true
      });
  };
  (view.shelves || []).forEach(({ title, items, across }) => {
    if (across || view.side) split(items, across || columns, title);
    else rows.push({ title, items });
  });
  split(view.items || [], view.columns || columns, view.itemsTitle);
  return rows;
}

export function topicView(tab) {
  return { type: "topic", tab, state: "loading", row: 0, cols: {} };
}

/** A section fills in: route, logo, words, tabs(), readView(), readMore(), card(), openItem(), settingRows(). */
export const MediaScreenBase = {
  shellClass: "",
  logo: "",
  columns: 5,
  shelfFits: 5, // whole cards of a row on screen

  onNewOwner() {},

  /** Buttons between the tabs and the account: the song that's on. */
  middleButtons() {
    return [];
  },

  /** Rows of buttons in the page itself, above the cards. */
  bars() {
    return [];
  },

  /** What goes above the cards, around those buttons. */
  renderHead(_view, bars) {
    return bars.join("");
  },

  /** Whether the head is still on screen, or scrolled away. */
  headShown(view) {
    return this.zone !== "body" || view.row === 0;
  },

  /** Puts the remote in a page you've just opened. */
  land() {
    this.zone = "body";
  },

  columnsFor(view) {
    // The list beside the videos takes the place of one.
    return view.side && this.zone !== "body" ? this.columns - 1 : this.columns;
  },

  rows(view = this.view()) {
    return rowsOf(view, this.columnsFor(view));
  },

  hasRows(view = this.view()) {
    return rowsOf(view, this.columns).length > 0;
  },

  container: null,

  async mount() {
    this.container = document.getElementById(this.route);
    ScreenUtils.show(this.container);
    this.destroyed = false;
    this.layoutPrefs = LayoutPreferences.get();
    this.sidebarExpanded = false;
    this.player = null;
    this.dialog = null;
    this.zone = "top";
    this.topIndex = 0;
    // The page you were on, if you've been here since the app started. Another
    // profile starts over: it has its own account.
    const owner = this.ownerNow();
    if (this.viewsOwner !== owner || !this.views?.length) {
      this.views = [topicView("home")];
      this.onNewOwner();
      this.viewsOwner = owner;
    }
    this.stopWatchingAccount = YouTubeAccount.onChange(() => this.onAccountChange());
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
    this.barRow = 0;
    this.barCol = 0;
    this.clockTimer = setInterval(() => {
      const clock = this.container?.querySelector(".mui-topbar-clock");
      if (clock) clock.textContent = clockText();
    }, 10000);
    if (this.view().state === "ready") this.zone = this.hasRows() ? "body" : "top";
    else void this.load(this.view());
    this.render();
  },

  cleanup() {
    this.destroyed = true;
    this.closeDialog();
    this.stopWatchingAccount?.();
    clearInterval(this.clockTimer);
    this.closePlayer({ redraw: false });
    resetDpadRepeat(this);
    if (this.clickBound) this.container?.removeEventListener("click", this.clickBound);
    this.clickBound = null;
    if (this.container) this.container.innerHTML = "";
    ScreenUtils.hide(this.container);
  },

  // ---- pages ---------------------------------------------------------

  view() {
    return this.views[this.views.length - 1];
  },

  ownerNow() {
    return `${ProfileManager.getActiveProfileId()}:${YouTubeAccount.current() ? "in" : "out"}`;
  },

  /** Signed in or out, here or because YouTube ended it: every page may be different now. */
  onAccountChange() {
    const signedIn = Boolean(YouTubeAccount.current());
    this.viewsOwner = this.ownerNow();
    this.onNewOwner();
    this.views = [topicView("home")];
    this.zone = "top";
    this.topIndex = 0;
    if (!signedIn && !this.signingOut) this.dialog = { type: "signedOut", index: 0 };
    void this.load(this.view());
  },

  async load(view) {
    view.state = "loading";
    this.render();
    try {
      await this.readView(view);
      view.state = "ready";
    } catch (error) {
      view.state = "error";
      view.signIn = error?.signIn || "";
      view.message = String(error?.message || error?.errorText || "YouTube couldn't be reached.");
    }
    if (this.destroyed || this.view() !== view) return;
    if (view.state === "ready" && view.moveIn && this.zone !== "sidebar" && this.hasRows(view)) {
      this.barRow = 0;
      this.barCol = 0;
      this.land(view);
    }
    view.moveIn = false;
    this.render();
  },

  retry(view) {
    if (view.signIn) this.openSignIn();
    else void this.load(view);
  },

  async loadMore(view) {
    if (!view.next || view.loadingMore) return;
    view.loadingMore = true;
    const next = view.next;
    try {
      const page = await this.readMore(view, next);
      const known = new Set((view.items || []).map((item) => item.kind + item.id));
      // Rows can't go in above a list you're already in, so they only join pages of rows.
      if (page.shelves?.length && !view.items?.length)
        view.shelves = view.shelves.concat(page.shelves);
      else
        view.items = (view.items || []).concat(
          page.items.filter((item) => !known.has(item.kind + item.id))
        );
      view.next = page.next === next ? "" : page.next;
    } catch (_) {
      view.next = "";
    }
    view.loadingMore = false;
    if (!this.destroyed && this.view() === view && !this.dialog) this.render();
  },

  openTab(id) {
    if (this.view().type === "topic" && this.view().tab === id && this.view().state === "ready") {
      this.enterPage();
      this.render();
      return;
    }
    this.views = [topicView(id)];
    void this.load(this.view());
  },

  openView(view) {
    this.views.push({ row: 0, cols: {}, moveIn: true, ...view });
    this.zone = "top";
    this.topIndex = this.tabPosition();
    void this.load(this.view());
  },

  closePlayer({ redraw = true } = {}) {
    if (!this.player) return;
    this.player.destroy();
    this.player = null;
    if (redraw) this.render();
  },

  // ---- drawing -------------------------------------------------------

  tabPosition() {
    return Math.max(
      0,
      this.tabs().findIndex((tab) => tab.id === this.views[0].tab)
    );
  },

  /** Always the same ones: a page you open puts its name after the tabs. */
  topButtons() {
    const view = this.view();
    const account = YouTubeAccount.current();
    const name = account ? account.name || "YouTube account" : "Sign in";
    return this.tabs()
      .map((tab) => ({
        id: tab.id,
        icon: tab.icon,
        label: tab.title,
        on: view.tab === tab.id,
        run: () => this.openTab(tab.id)
      }))
      .concat(this.middleButtons(view), [
        {
          id: "account",
          icon: "account_circle",
          label: name,
          on: Boolean(account),
          run: () => {
            if (!account) {
              this.openSignIn();
              return;
            }
            this.dialog = { type: "signOut", index: 1 };
            this.render();
          }
        },
        { id: "settings", icon: "settings", label: "Settings", run: () => this.openSettings() }
      ]);
  },

  renderTop() {
    const view = this.view();
    const buttons = this.topButtons();
    this.topIndex = clamp(this.topIndex, 0, buttons.length - 1);
    const tabs = this.tabs().length;
    const draw = (button) => {
      const at = buttons.indexOf(button);
      return topButton(button, at, this.zone === "top" && !this.dialog && at === this.topIndex);
    };
    const title = view.type === "search" ? `“${view.query}”` : view.title;
    const typing = this.dialog?.type === "search" && this.searchInTop;
    const left = typing
      ? this.logo
      : `${this.logo}${buttons.slice(0, tabs).map(draw).join("")}${
          title && !view.tab && !view.header
            ? `<strong class="nutube-page-title">${escapeHtml(title)}</strong>`
            : ""
        }`;
    const right = buttons.slice(tabs).filter((button) => !typing || button.id !== "search");
    return `<header class="mui-topbar nutube-top">${left}<span class="nutube-top-gap"></span>${
      typing ? this.searchInput() : ""
    }${right.map(draw).join("")}<span class="mui-topbar-clock">${escapeHtml(
      clockText()
    )}</span></header>`;
  },

  searchInput() {
    return `<input class="nutube-input" type="text" autocomplete="off" placeholder="${escapeAttribute(
      this.words.searchHint
    )}" value="${escapeAttribute(this.dialog.query || "")}" />`;
  },

  renderBars(view) {
    const focused = (row, col) =>
      this.zone === "bar" && this.barRow === row && this.barCol === col && !this.dialog;
    const typing = this.dialog?.type === "search";
    const bars = this.bars(view).map(
      (row, r) =>
        `<div class="media-bar">${row
          .map((button, c) =>
            button.box && typing ? this.searchInput() : pageButton(button, r, c, focused(r, c))
          )
          .join("")}</div>`
    );
    return this.renderHead(view, bars);
  },

  /** The channels down the left of Subscriptions; only their pictures while you're in the videos. */
  renderSide(view) {
    if (!view.side || view.state !== "ready") return "";
    const small = this.zone === "body";
    const top = clamp(view.sideAt - 5, 0, Math.max(0, view.side.length - SIDE_DRAWN));
    return `<nav class="media-side${small ? " is-small" : ""}">${view.side
      .slice(top, top + SIDE_DRAWN)
      .map((entry, i) => {
        const at = top + i;
        const heading = at === 1 + (view.top || 0) && !small ? "<em>A–Z</em>" : "";
        const picture = entry.image
          ? `<img src="${escapeAttribute(entry.image)}" alt="" />`
          : `<b>${icon(at ? "account_circle" : "grid_view")}</b>`;
        return `${heading}<button class="media-side-line focusable${
          at === view.pick ? " is-on" : ""
        }${this.zone === "side" && at === view.sideAt ? " focused" : ""}" data-side="${at}">${picture}<span>${escapeHtml(
          entry.title
        )}</span></button>`;
      })
      .join("")}</nav>`;
  },

  column(row) {
    const items = this.rows()[row]?.items || [];
    return clamp(this.view().cols[row] || 0, 0, Math.max(0, items.length - 1));
  },

  renderBody() {
    const view = this.view();
    if (view.state === "loading" || view.paneLoading) return '<div class="nutube-spinner"></div>';
    if (view.state === "error")
      return `<div class="nutube-message"><strong>${escapeHtml(
        view.signIn || "YouTube didn't load"
      )}</strong><span>${escapeHtml(view.message)}</span><button class="media-pill is-main focusable${
        this.zone === "body" ? " focused" : ""
      }" data-retry="1"><span>${view.signIn ? "Sign in" : "Try again"}</span></button></div>`;
    const rows = this.rows(view);
    if (!rows.length) {
      const [title, line] = this.emptyWords(view);
      return `<div class="nutube-message"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(
        line
      )}</span></div>`;
    }
    view.row = clamp(view.row, 0, rows.length - 1);
    // Rows of cards start at the one you're on; a list of songs keeps you in view.
    const single = view.columns === 1;
    const drawn = this.drawnRows(view, rows[view.row]);
    const above = this.headShown(view) ? 2 : 3;
    const top = single ? clamp(view.row - above, 0, Math.max(0, rows.length - drawn)) : view.row;
    return rows
      .slice(top, top + drawn)
      .map((entry, i) => {
        const row = top + i;
        const across = entry.across || this.shelfFits;
        const first = Math.max(0, this.column(row) - (across - 1));
        // In a row that goes on sideways, the next card peeks in.
        const cards = entry.items.slice(first, first + across + (entry.across ? 0 : 1));
        return `<section class="nutube-row${entry.across ? ` is-${across}` : ""}">${
          entry.title ? `<h2>${escapeHtml(entry.title)}</h2>` : ""
        }<div class="nutube-cards">${cards
          .map((item, n) => this.card(item, row, first + n))
          .join("")}</div></section>`;
      })
      .join("");
  },

  /** How many rows fill the screen from this one on. */
  drawnRows(_view, row) {
    return row.across ? 4 : 2;
  },

  /** [title, line] for a page without anything on it. */
  emptyWords() {
    return ["Nothing here yet", "YouTube didn't send this page. It can be busy for a moment."];
  },

  render() {
    if (this.destroyed || this.player || !this.container) return;
    const view = this.view();
    this.container.innerHTML = `
      <div class="home-shell home-screen-shell nutube-shell ${this.shellClass} mui-screen">
        ${renderRootSidebar({
          selectedRoute: this.route,
          profile: this.sidebarProfile,
          layout: this.layoutPrefs,
          expanded: Boolean(this.sidebarExpanded)
        })}
        <main class="home-main nutube-main">
          ${this.renderTop()}
          <div class="media-page">
            ${this.renderSide(view)}
            <div class="nutube-body${view.columns === 1 ? " is-lines" : ""}">
              ${this.headShown(view) ? this.renderBars(view) : ""}${this.renderBody()}
            </div>
          </div>
        </main>
        ${this.renderDialog()}
      </div>`;
    ScreenUtils.indexFocusables(this.container);
    bindRootSidebarEvents(this.container, {
      currentRoute: this.route,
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

  // ---- search, settings and signing in -------------------------------

  openSearch() {
    this.dialog = { type: "search", query: this.view().query };
    this.render();
    this.container.querySelector(".nutube-input")?.focus();
  },

  typedSearch() {
    return String(this.container.querySelector(".nutube-input")?.value || "").trim();
  },

  submitSearch() {
    const query = this.typedSearch();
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

  /** Every box closes through here, so a sign-in that's waiting for its code stops with it. */
  closeDialog() {
    this.dialog?.cancel?.();
    this.dialog = null;
  },

  openSignIn() {
    this.closeDialog();
    const dialog = { type: "signIn", index: 0, state: "loading" };
    const show = () => {
      if (this.dialog === dialog && !this.destroyed) this.render();
    };
    this.dialog = dialog;
    dialog.cancel = YouTubeAccount.startSignIn({
      onCode: ({ code, url, link }) => {
        Object.assign(dialog, { state: "code", code, url });
        const canvas = document.createElement("canvas");
        QrCodeGenerator.generate(canvas, link, 360).then(() => {
          if (canvas.width === 360) dialog.qr = canvas.toDataURL();
          show();
        });
        show();
      },
      onDone: () => {
        if (this.dialog !== dialog) return;
        this.dialog = null;
        this.render();
      },
      onError: (error) => {
        Object.assign(dialog, {
          state: "error",
          message: String(error?.message || error?.errorText || "YouTube couldn't be reached.")
        });
        show();
      }
    });
    this.render();
  },

  async signOut() {
    this.closeDialog();
    this.signingOut = true;
    const told = YouTubeAccount.signOut();
    this.signingOut = false;
    if (!(await told) && !this.destroyed && !this.dialog && !this.player) {
      this.dialog = { type: "notTold", index: 0 };
      this.render();
    }
  },

  /** The choices in the box that's open: { label, value, run }. */
  dialogRows() {
    const close = (label) => ({ label, value: "", run: () => this.closeDialog() });
    const signIn = (label) => ({ label, value: "", run: () => this.openSignIn() });
    if (this.dialog.type === "settings") return this.settingRows().concat(this.accountRow());
    if (this.dialog.type === "signOut")
      return [{ label: "Sign out", value: "", run: () => void this.signOut() }, close("Cancel")];
    if (this.dialog.type === "signedOut") return [signIn("Sign in"), close("Not now")];
    if (this.dialog.type === "notTold") return [close("OK")];
    if (this.dialog.state === "error") return [signIn("Get a new code"), close("Close")];
    return [close("Cancel")];
  },

  accountRow() {
    const account = YouTubeAccount.current();
    return account
      ? {
          label: "YouTube account",
          value: `${account.name || "Signed in"} · Sign out`,
          run: () => {
            this.dialog = { type: "signOut", index: 1 };
          }
        }
      : { label: "YouTube account", value: "Sign in", run: () => this.openSignIn() };
  },

  renderDialog() {
    if (!this.dialog) return "";
    if (this.dialog.type === "search") return ""; // drawn in the page
    const rows = this.dialogRows()
      .map(
        (row, i) =>
          `<button class="nutube-sheet-row focusable${
            i === this.dialog.index ? " focused" : ""
          }" data-setting="${i}"><span>${escapeHtml(row.label)}</span><b>${escapeHtml(row.value)}</b></button>`
      )
      .join("");
    const [title, before, after] = this.dialogWords();
    return `<div class="nutube-dialog"><div class="nutube-dialog-box"><h2>${title}</h2>${before}${rows}${after}</div></div>`;
  },

  /** [title, what goes above the choices, what goes under them]. */
  dialogWords() {
    const dialog = this.dialog;
    if (dialog.type === "settings")
      return [this.words.settings, "", `<p>${this.words.settingsNote}</p>`];
    if (dialog.type === "signOut")
      return ["Sign out of YouTube?", "<p>Only this profile on this TV is signed out.</p>", ""];
    if (dialog.type === "signedOut")
      return [
        "You're signed out of YouTube",
        "<p>YouTube ended the sign-in. Sign in again to see your pages.</p>",
        ""
      ];
    if (dialog.type === "notTold")
      return [
        "Signed out on this TV",
        "<p>Google couldn't be told. To end it there too, open your Google Account, then Security, and remove YouTube on TV.</p>",
        ""
      ];
    const note =
      "<p>Your phone will say YouTube on TV. Google hasn't approved this kind of sign-in, so a spare account is safer. It stays on this TV, for this profile only.</p>";
    if (dialog.state === "error")
      return ["Couldn't sign in", `<p>${escapeHtml(dialog.message)}</p>`, ""];
    if (dialog.state === "loading")
      return [
        "Sign in to YouTube",
        '<div class="nutube-code"><div class="nutube-spinner"></div></div>',
        note
      ];
    return [
      "Sign in to YouTube",
      `<div class="nutube-code">${
        dialog.qr ? `<img src="${dialog.qr}" alt="" />` : '<span class="nutube-code-qr"></span>'
      }<div><span>Scan this with your phone, or go to</span><strong>${escapeHtml(
        dialog.url
      )}</strong><span>and enter</span><b>${escapeHtml(dialog.code)}</b></div></div>`,
      note
    ];
  },

  // ---- focus and keys ------------------------------------------------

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
    this.enterPage();
    this.render();
  },

  /** Down from the top buttons, or right from the menu. */
  enterPage() {
    const view = this.view();
    if (this.bars(view).length && this.headShown({ ...view, row: 0 })) {
      this.zone = "bar";
      this.barRow = 0;
      this.barCol = 0;
    } else if (view.side && view.state === "ready") {
      this.zone = "side";
      view.sideAt = view.pick;
    } else this.zone = this.hasBody() ? "body" : "top";
  },

  /** Up from the first row of cards. */
  leaveBody() {
    const view = this.view();
    const bars = this.bars(view);
    if (view.side) {
      this.zone = "side";
      view.sideAt = view.pick;
    } else if (bars.length) {
      this.zone = "bar";
      this.barRow = bars.length - 1;
      this.barCol = 0;
    } else {
      this.zone = "top";
      this.topIndex = this.tabPosition();
    }
  },

  onBarKey(code, event) {
    const bars = this.bars(this.view());
    this.barRow = clamp(this.barRow, 0, Math.max(0, bars.length - 1));
    const row = bars[this.barRow] || [];
    this.barCol = clamp(this.barCol, 0, Math.max(0, row.length - 1));
    if (code === KEY.ENTER) {
      if (!event.repeat) row[this.barCol]?.run();
      return;
    }
    if (code === KEY.LEFT && this.barCol === 0) {
      this.focusSidebar();
      return;
    }
    if (code === KEY.LEFT) this.barCol -= 1;
    else if (code === KEY.RIGHT) this.barCol = Math.min(this.barCol + 1, row.length - 1);
    else if (code === KEY.UP) {
      if (this.barRow) this.barRow -= 1;
      else {
        this.zone = "top";
        this.topIndex = this.tabPosition();
      }
      this.barCol = 0;
    } else if (this.barRow < bars.length - 1) {
      this.barRow += 1;
      this.barCol = 0;
    } else if (this.hasBody()) {
      this.zone = "body";
      this.view().row = 0;
    }
    this.render();
  },

  onSideKey(code, event) {
    const view = this.view();
    if (code === KEY.ENTER) {
      if (!event.repeat) void this.pickSide(view, view.sideAt);
      return;
    }
    if (code === KEY.LEFT) {
      this.focusSidebar();
      return;
    }
    if (code === KEY.RIGHT) {
      if (this.hasRows(view)) {
        this.zone = "body";
        view.row = 0;
        view.cols = {};
      }
    } else if (code === KEY.UP && view.sideAt === 0) {
      this.zone = "top";
      this.topIndex = this.tabPosition();
    } else view.sideAt = clamp(view.sideAt + (code === KEY.UP ? -1 : 1), 0, view.side.length - 1);
    this.render();
  },

  onSidebarReselect() {
    this.focusMain();
  },

  hasBody() {
    const view = this.view();
    return (
      view.state === "error" || (view.state === "ready" && !view.paneLoading && this.hasRows(view))
    );
  },

  consumeBackRequest() {
    if (this.player) {
      if (!this.player.onBack()) this.closePlayer();
      return true;
    }
    if (this.dialog) {
      this.closeDialog();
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
      if (this.hasBody()) this.zone = "body";
      else this.enterPage();
      if (this.view().state === "loading") void this.load(this.view());
      else this.render();
      return true;
    }
    if (this.zone === "body" && this.view().side) {
      this.leaveBody();
      this.view().row = 0;
      this.render();
      return true;
    }
    if (this.zone !== "top") {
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
      activateLegacySidebarAction(action, this.route);
      if (isSelectedSidebarAction(action, this.route)) this.focusMain();
    }
  },

  onBodyKey(code, event) {
    const view = this.view();
    if (view.state === "error") {
      if (code === KEY.ENTER && !event.repeat) {
        this.retry(view);
        return;
      }
      if (code === KEY.DOWN || code === KEY.RIGHT) return;
      if (code === KEY.UP) this.leaveBody();
      else if (code === KEY.LEFT) {
        this.focusSidebar();
        return;
      }
      this.render();
      return;
    }
    const rows = this.rows(view);
    const col = this.column(view.row);
    if (code === KEY.ENTER) {
      if (!event.repeat) this.openItem(rows[view.row]?.items[col]);
      return;
    }
    if (code === KEY.LEFT && col === 0) {
      if (view.side) {
        this.leaveBody();
        view.row = 0;
        this.render();
      } else this.focusSidebar();
      return;
    }
    if (code === KEY.LEFT) view.cols[view.row] = col - 1;
    else if (code === KEY.RIGHT)
      view.cols[view.row] = Math.min(col + 1, rows[view.row].items.length - 1);
    else if (code === KEY.UP && view.row === 0) {
      if (view.side) {
        this.zone = "top";
        this.topIndex = this.tabPosition();
      } else this.leaveBody();
    } else {
      const next = clamp(view.row + (code === KEY.UP ? -1 : 1), 0, rows.length - 1);
      // In a plain list the highlight goes straight up and down.
      if (rows[next].list && rows[view.row].list) view.cols[next] = col;
      view.row = next;
    }
    this.render();
    if (view.row >= rows.length - 2) void this.loadMore(view);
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
      const rows = this.dialogRows();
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
    if (this.zone === "bar") {
      this.onBarKey(code, event);
      return;
    }
    if (this.zone === "side") {
      this.onSideKey(code, event);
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
    else if (code === KEY.DOWN) this.enterPage();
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
    const bar = target.closest?.("[data-bar]");
    const side = target.closest?.("[data-side]");
    const card = target.closest?.("[data-row]");
    if (setting) {
      this.dialog.index = Number(setting.dataset.setting);
      this.dialogRows()[this.dialog.index]?.run();
      this.render();
    } else if (this.dialog) {
      if (target.classList?.contains("nutube-dialog")) this.consumeBackRequest();
      else if (this.dialog.type === "search" && !target.closest?.(".nutube-input"))
        this.consumeBackRequest();
    } else if (target.closest?.("[data-retry]")) this.retry(this.view());
    else if (top) {
      this.zone = "top";
      this.topIndex = Number(top.dataset.top);
      this.topButtons()[this.topIndex]?.run();
    } else if (bar) {
      this.zone = "bar";
      this.barRow = Number(bar.dataset.bar);
      this.barCol = Number(bar.dataset.barCol);
      this.bars(this.view())[this.barRow]?.[this.barCol]?.run();
    } else if (side) void this.pickSide(this.view(), Number(side.dataset.side));
    else if (card) {
      const view = this.view();
      const row = Number(card.dataset.row);
      this.zone = "body";
      view.cols[row] = Number(card.dataset.col);
      view.row = row;
      this.openItem(this.rows(view)[row]?.items[view.cols[row]]);
    }
  }
};

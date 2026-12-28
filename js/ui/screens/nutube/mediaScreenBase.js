// NuTube and Music (fork): what the two sections share: the menu, the buttons on
// top, rows of cards, search, settings, signing in to YouTube, and the remote.
// Each section adds its own pages, cards and player.
//
// Keys: Back goes from the cards to the top buttons, then the side menu.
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
import { escapeHtml } from "../home/homeUtils.js";
import { mediaKey } from "./mediaKey.js";

const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };

export const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/**
 * The page's rows of cards: a shelf is one row, a plain list under them goes
 * `columns` across, or view.columns when the page has its own idea.
 */
export function rowsOf(view, columns = 4) {
  const across = view.columns || columns;
  const rows = (view.shelves || []).map(({ title, items }) => ({ title, items }));
  for (let i = 0; i < (view.items || []).length; i += across)
    rows.push({
      title: i ? "" : view.itemsTitle || "",
      items: view.items.slice(i, i + across),
      list: true
    });
  return rows;
}

export function topicView(tab) {
  return { type: "topic", tab, state: "loading", row: 0, cols: {} };
}

/** A section fills in: route, logo, words, searchFilters, tabs(), readView(), readMore(), card(), openItem(), settingRows(). */
export const MediaScreenBase = {
  shellClass: "",
  columns: 4,
  rowsDrawn: 3,
  linesDrawn: 8,

  onNewOwner() {},

  pageButtons() {
    return [];
  },

  wrapBody(_view, page) {
    return page;
  },

  renderFooter() {
    return "";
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
    if (this.view().state === "ready") this.zone = "body";
    else void this.load(this.view());
    this.render();
  },

  cleanup() {
    this.destroyed = true;
    this.closeDialog();
    this.stopWatchingAccount?.();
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
      view.signIn = Boolean(error?.signIn);
      view.message = String(error?.message || error?.errorText || "YouTube couldn't be reached.");
    }
    if (this.destroyed || this.view() !== view) return;
    if (
      view.state === "ready" &&
      view.moveIn &&
      this.zone === "top" &&
      rowsOf(view, this.columns).length
    )
      this.zone = "body";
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
      this.zone = rowsOf(this.view(), this.columns).length ? "body" : "top";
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

  closePlayer({ redraw = true } = {}) {
    if (!this.player) return;
    this.player.destroy();
    this.player = null;
    if (redraw) this.render();
  },

  // ---- drawing -------------------------------------------------------

  tabPosition() {
    return this.view().type === "topic"
      ? Math.max(
          0,
          this.tabs().findIndex((tab) => tab.id === this.view().tab)
        )
      : 0;
  },

  topButtons() {
    const view = this.view();
    const buttons = [];
    if (view.type === "topic")
      this.tabs().forEach((tab) =>
        buttons.push({
          label: tab.title,
          on: view.tab === tab.id,
          run: () => this.openTab(tab.id)
        })
      );
    if (view.type === "search")
      this.searchFilters.forEach((filter) =>
        buttons.push({
          label: filter.title,
          on: view.filter === filter.id,
          run: () => {
            view.filter = filter.id;
            view.row = 0;
            view.cols = {};
            view.items = [];
            view.shelves = null;
            void this.load(view);
          }
        })
      );
    this.pageButtons(view).forEach((button) => buttons.push(button));
    buttons.push({ label: "Search", run: () => this.openSearch() });
    buttons.push({ label: "Settings", run: () => this.openSettings() });
    if (view.type === "topic" && !YouTubeAccount.current())
      buttons.push({ label: "Sign in", run: () => this.openSignIn() });
    return buttons;
  },

  column(row) {
    const items = rowsOf(this.view(), this.columns)[row]?.items || [];
    return clamp(this.view().cols[row] || 0, 0, Math.max(0, items.length - 1));
  },

  renderBody() {
    const view = this.view();
    if (view.state === "loading") return '<div class="nutube-spinner"></div>';
    if (view.state === "error")
      return `<div class="nutube-message"><strong>${
        view.signIn ? "Sign in to YouTube" : "YouTube didn't load"
      }</strong><span>${escapeHtml(view.message)}</span><button class="nutube-pill focusable${
        this.zone === "body" ? " focused" : ""
      }" data-retry="1">${view.signIn ? "Sign in" : "Try again"}</button></div>`;
    const rows = rowsOf(view, this.columns);
    if (!rows.length) return '<div class="nutube-message"><strong>Nothing found</strong></div>';
    view.row = clamp(view.row, 0, rows.length - 1);
    // Rows of cards start at the one you're on; a list of songs keeps you in view.
    const single = view.columns === 1;
    const drawn = single ? this.linesDrawn : this.rowsDrawn;
    const top = single ? clamp(view.row - 3, 0, Math.max(0, rows.length - drawn)) : view.row;
    const page = rows
      .slice(top, top + drawn)
      .map((entry, i) => {
        const row = top + i;
        const across = (entry.list && view.columns) || this.columns;
        const first = Math.max(0, this.column(row) - (across - 1));
        return `<section class="nutube-row">${
          entry.title ? `<h2>${escapeHtml(entry.title)}</h2>` : ""
        }<div class="nutube-cards">${entry.items
          .slice(first, first + across)
          .map((item, n) => this.card(item, row, first + n))
          .join("")}</div></section>`;
      })
      .join("");
    return this.wrapBody(view, page);
  },

  render() {
    if (this.destroyed || this.player || !this.container) return;
    const view = this.view();
    const buttons = this.topButtons();
    this.topIndex = clamp(this.topIndex, 0, buttons.length - 1);
    const title = view.type === "search" ? `“${view.query}”` : view.title || "";
    this.container.innerHTML = `
      <div class="home-shell home-screen-shell nutube-shell ${this.shellClass} mui-screen">
        ${renderRootSidebar({
          selectedRoute: this.route,
          profile: this.sidebarProfile,
          layout: this.layoutPrefs,
          expanded: Boolean(this.sidebarExpanded)
        })}
        <main class="home-main nutube-main">
          <div class="nutube-top">
            <span class="nutube-logo">${this.logo}</span>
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
          <div class="nutube-body${view.columns === 1 ? " is-lines" : ""}">${this.renderBody()}</div>
          ${this.renderFooter()}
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
    if (this.dialog.type === "search")
      return `<div class="nutube-dialog"><div class="nutube-dialog-box"><h2>${this.words.search}</h2>
        <input class="nutube-input" type="text" autocomplete="off" placeholder="${this.words.searchHint}" /></div></div>`;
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
    this.zone = this.hasBody() ? "body" : "top";
    this.render();
  },

  onSidebarReselect() {
    this.focusMain();
  },

  hasBody() {
    const view = this.view();
    return (
      view.state === "error" || (view.state === "ready" && rowsOf(view, this.columns).length > 0)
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
      if (code === KEY.UP) this.zone = "top";
      else if (code === KEY.LEFT) {
        this.focusSidebar();
        return;
      }
      this.render();
      return;
    }
    const rows = rowsOf(view, this.columns);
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
      this.dialogRows()[this.dialog.index]?.run();
      this.render();
    } else if (this.dialog) {
      if (target.classList?.contains("nutube-dialog")) this.consumeBackRequest();
    } else if (target.closest?.("[data-retry]")) this.retry(this.view());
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
      this.openItem(rowsOf(view, this.columns)[row]?.items[view.cols[row]]);
    }
  }
};

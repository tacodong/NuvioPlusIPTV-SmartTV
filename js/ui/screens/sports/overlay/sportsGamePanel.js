// Sports (Nuvio + IPTV): the game panel over full-screen video (Android
// LiveGamePanel in SportsGamePanel.kt). It slides over the right of the
// picture while the game keeps playing: the header (teams, score, clock),
// tabs, and "Open full game page".
//
// The tabs are the game page's: this panel shows the built-in Overview and
// every "gameTabs" feature registered for the Sports game page (see
// sportsExtensions.js), so the Stats / Events / Line-ups tabs another
// feature adds to the game page show here too, drawn by the same render().
// Android's "Live table" tab and the goal pop-up's table line need league
// standings, which aren't on the web yet; a gameTabs feature with id
// "table" would appear here without changes.
//
// Remote (Android): Left/Right between the tabs, Down/Up through the tab
// and down to "Open full game page", OK on that button, Back closes.

import { escapeHtml } from "../../home/homeUtils.js";
import { SportsExtensions, ask } from "../sportsExtensions.js";
import { scoreboard } from "../sportsParts.js";
import { panelHeader } from "./sportsOverlayParts.js";

const SCROLL_STEP = 360;

/** A stand-in for the Sports screen's host, for gameTabs drawn over the video. */
export function panelHost(base) {
  return {
    repo: base.repo,
    now: () => Date.now(),
    settings: () => base.repo.settings(),
    events: () => base.repo.events(),
    matches: () => base.matches(),
    channelGroups: (ev) => (base.matches().get(ev.id) || []).map((m) => [m]),
    day: () => 0,
    render: () => base.render(),
    scheduleRender: () => base.render(),
    mark: () => {},
    openGame: (ev) => base.openGamePage(ev),
    play: () => {},
    watchGame: () => {},
    openPage: () => {},
    toTopBar: () => true,
    openDialog: () => {},
    closeDialog: () => {},
    notice: (text) => base.notice(text),
    gameEvent: () => base.event(),
    isLeaving: () => !base.isOpen()
  };
}

export function panelTabs(ev, host) {
  const tabs = [{ id: "overview", label: "Overview", builtin: true }];
  SportsExtensions.gameTabs.forEach((def) => {
    if (
      !["overview", "form", "table", "info", "leaders", "chance"].includes(def.id) ||
      !ask(() => def.available(ev, host), false)
    )
      return;
    const tab = { id: def.id, label: ask(() => def.label(ev, host), def.id), def };
    if (def.id === "overview") tabs[0] = tab;
    else tabs.push(tab);
  });
  return tabs;
}

function overview(ev, settings, watching) {
  const broadcasts = (ev.broadcasts || []).slice(0, 4).join(" · ");
  const lines = [
    ev.state === "LIVE" && !settings.hideScores && ev.situation ? ev.situation : "",
    ev.note || "",
    broadcasts ? `On TV: ${broadcasts}` : "",
    watching ? `Watching on ${watching}` : ""
  ].filter(Boolean);
  return `
    <div class="sports-ov-panel-board">${scoreboard(ev, settings.hideScores, Date.now(), false)}</div>
    ${lines.map((line) => `<div class="sports-ov-panel-line">${escapeHtml(line)}</div>`).join("")}`;
}

export class GamePanel {
  constructor(base) {
    this.base = base;
    this.host = panelHost(base);
    this.tabIndex = 0;
    this.zone = 0; // 0 tabs, 1 the tab's contents, 2 the button
    this.states = {};
  }

  open(tab) {
    this.tabIndex = 0;
    this.zone = 0;
    this.wantTab = tab || null;
  }

  render(ev, settings, watching) {
    const tabs = panelTabs(ev, this.host);
    if (this.wantTab) {
      const at = tabs.findIndex((t) => t.id === this.wantTab);
      if (at >= 0) this.tabIndex = at;
      this.wantTab = null;
    }
    this.tabs = tabs;
    this.tabIndex = Math.max(0, Math.min(tabs.length - 1, this.tabIndex));
    const tab = tabs[this.tabIndex];
    if (!this.states[tab.id]) this.states[tab.id] = {};
    const body = tab.def
      ? ask(() => tab.def.render(ev, this.host, this.states[tab.id]), "")
      : overview(ev, settings, watching);
    return `
      <div class="sports-ov-panel-veil"></div>
      ${watching ? `<div class="sports-ov-panel-playing">${escapeHtml(`${watching} · video keeps playing`)}</div>` : ""}
      <div class="sports-ov-panel">
        ${panelHeader(ev, settings.hideScores)}
        <div class="sports-ov-panel-tabs">${tabs
          .slice(Math.max(0, this.tabIndex - 3), this.tabIndex + 3)
          .map(
            (t, i) =>
              `<span class="sports-ov-chip${i + Math.max(0, this.tabIndex - 3) === this.tabIndex ? " is-selected" : ""}${i + Math.max(0, this.tabIndex - 3) === this.tabIndex && this.zone === 0 ? " focused" : ""}">${escapeHtml(t.label)}</span>`
          )
          .join("")}</div>
        <div class="sports-ov-panel-body${this.zone === 1 ? " focused" : ""}"><div class="sports-ov-panel-scroll sports-game">${body}</div></div>
        <div class="sports-ov-panel-foot">
          <span class="sports-ov-chip is-strong${this.zone === 2 ? " focused" : ""}">Open full game page</span>
          <span class="sports-ov-flex"></span>
          <span class="sports-ov-dim">Left or Right: tabs · Back: close</span>
        </div>
      </div>`;
  }

  scrolls(root) {
    const body = root?.querySelector(".sports-ov-panel-body");
    return body ? body.scrollHeight > body.clientHeight + 2 : false;
  }

  /** Keys while the panel is open; true when used. */
  onKey(code, root) {
    const body = root?.querySelector(".sports-ov-panel-body");
    const canDown = body && body.scrollTop + body.clientHeight < body.scrollHeight - 2;
    const canUp = body && body.scrollTop > 0;
    if (code === 37 || code === 39) {
      if (this.zone === 2) return true;
      const next = Math.max(
        0,
        Math.min((this.tabs?.length || 1) - 1, this.tabIndex + (code === 37 ? -1 : 1))
      );
      if (next !== this.tabIndex) {
        this.tabIndex = next;
        if (body) body.scrollTop = 0;
      }
      return "render";
    }
    if (code === 40) {
      if (this.zone === 0) this.zone = this.scrolls(root) ? 1 : 2;
      else if (this.zone === 1) {
        if (canDown) {
          body.scrollTop += SCROLL_STEP;
          return true;
        } else this.zone = 2;
      }
      return "render";
    }
    if (code === 38) {
      if (this.zone === 2) this.zone = this.scrolls(root) ? 1 : 0;
      else if (this.zone === 1) {
        if (canUp) {
          body.scrollTop -= SCROLL_STEP;
          return true;
        } else this.zone = 0;
      }
      return "render";
    }
    if (code === 13) {
      if (this.zone === 2) this.base.openGamePage(this.base.event());
      return true;
    }
    return false;
  }
}

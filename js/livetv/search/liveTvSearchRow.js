// The Live TV row in Nuvio's search screen (Nuvio + IPTV fork).
// The search screen calls these through small optional hooks (marked
// "Live TV (fork)") so upstream NuvioTVSmart merges stay easy. With no
// playlist saved nothing here changes Nuvio's search.

import { isLocked } from "../data/liveTvLock.js";
import { requestUnlock } from "../../ui/screens/livetv/liveTvPinPrompt.js";
import { Router } from "../../ui/navigation/routerState.js";
import { titleMarks } from "../data/titleMarks.js";
import { LiveTvRepository } from "../data/liveTvRepository.js";
import { LiveTvSources } from "../data/liveTvSources.js";
import { LiveTvGuide } from "../data/liveTvGuide.js";
import {
  MIN_QUERY_LENGTH,
  channelInitials,
  searchLiveTvChannels,
  startsInLabel
} from "./liveTvSearch.js";

export const LIVE_TV_SEARCH_ROW_KEY = "livetv:search";
/** Search opened from the Live TV guide: only Live TV results. */
export const LIVE_TV_SCOPE_GUIDE = "guide";

const GUIDE_REFRESH_MS = 500;
const XTREAM_GUIDE_REQUEST = 12;

const USE_12_HOUR = (() => {
  try {
    return /am|pm/i.test(new Date(2020, 0, 1, 13, 0).toLocaleTimeString());
  } catch (_) {
    return false;
  }
})();

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatClock(ms) {
  const date = new Date(ms);
  const minutes = date.getMinutes() < 10 ? `0${date.getMinutes()}` : String(date.getMinutes());
  const hours = date.getHours();
  if (!USE_12_HOUR) return `${hours < 10 ? `0${hours}` : hours}:${minutes}`;
  return `${hours % 12 || 12}:${minutes} ${hours < 12 ? "AM" : "PM"}`;
}

function scopeOf(params) {
  return params && params.liveTvScope === LIVE_TV_SCOPE_GUIDE ? LIVE_TV_SCOPE_GUIDE : "";
}

/** Opens Search for Live TV only (the guide's Search). */
export function openLiveTvSearch(params = {}) {
  return Router.navigate("search", { ...params, liveTvScope: LIVE_TV_SCOPE_GUIDE });
}

/** The card's second line and tag for a hit, at [now]. */
export function liveTvHitLabel(hit, now = Date.now()) {
  const programme = hit?.programme || null;
  if (programme && now >= programme.start && now < programme.end) {
    return { line: `Now: ${titleMarks(programme.title).title}`, tag: "LIVE" };
  }
  if (programme && programme.start > now) {
    return {
      line: `${titleMarks(programme.title).title} · ${formatClock(programme.start)} (${startsInLabel(programme.start - now)})`,
      tag: "UPCOMING"
    };
  }
  return { line: hit?.channel?.group || "", tag: "" };
}

function renderCard(hit, rowKey, now) {
  const channel = hit.channel || {};
  const name = String(channel.name || "");
  const { line, tag } = liveTvHitLabel(hit, now);
  const logo = channel.logo
    ? `<img class="livetv-search-logo" src="${escapeHtml(channel.logo)}" alt="" onerror="this.parentNode.className+=' is-broken'" />`
    : "";
  return `
    <article class="search-result-card livetv-search-card focusable"
             data-action="playLiveTvChannel"
             data-channel-id="${escapeHtml(channel.id || "")}"
             data-row-key="${escapeHtml(rowKey)}">
      <div class="search-result-poster-wrap livetv-search-tile${logo ? "" : " is-broken"}">
        ${logo}
        <span class="livetv-search-initials">${escapeHtml(channelInitials(name))}</span>
        <span class="livetv-search-tag${tag ? ` is-${tag.toLowerCase()}` : " is-empty"}">${escapeHtml(tag)}</span>
      </div>
      <div class="search-result-name">${escapeHtml(name)}</div>
      <div class="search-result-date livetv-search-line">${escapeHtml(line)}</div>
    </article>`;
}

function sameChannels(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].channel !== b[i].channel) return false;
  }
  return true;
}

/** Methods mixed into SearchScreen. Each is called through an optional hook. */
export function createLiveTvSearchMethods() {
  return {
    // A different scope (guide vs everywhere else) starts a fresh search.
    liveTvScopeChanged(params = {}) {
      return scopeOf(params) !== (this.liveTvScope || "");
    },

    liveTvScopeFrom(params = {}) {
      return scopeOf(params);
    },

    isLiveTvOnlySearch() {
      return this.liveTvScope === LIVE_TV_SCOPE_GUIDE;
    },

    /**
     * Starts the Live TV search for [query]. Resolves once its hits are known.
     * Outside the guide scope the row is added to the screen on its own; in
     * the guide scope the caller puts it in place (it is the only row).
     */
    startLiveTvSearch(query, token = this.loadToken) {
      const state = this.liveTvSearchState || (this.liveTvSearchState = { run: 0 });
      state.run += 1;
      const run = state.run;
      const q = String(query || "").trim();
      if (state.row && state.row.query !== q) state.row = null;
      const source = LiveTvSources.getActive();
      if (!source || q.length < MIN_QUERY_LENGTH) {
        state.row = null;
        state.pending = null;
        this.stopLiveTvGuideWatch();
        return Promise.resolve();
      }
      const current = () => run === state.run && token === this.loadToken;
      state.pending = (async () => {
        let data = LiveTvRepository.getLoaded(source.id);
        if (!data) {
          try {
            data = await LiveTvRepository.load(source);
          } catch (error) {
            console.warn("Live TV search: couldn't load the playlist", error);
            if (current() && this.isLiveTvOnlySearch()) {
              this.showSearchToast?.("Couldn't load your Live TV playlist.");
            }
            return;
          }
          if (!data) return;
          LiveTvGuide.attach(source, data);
        }
        if (!current()) return;
        state.sourceId = source.id;
        const hits = this.computeLiveTvHits(data, q);
        state.row = hits.length ? this.buildLiveTvRow(q, hits) : null;
        this.watchLiveTvGuide();
        if (!this.isLiveTvOnlySearch()) this.applyLiveTvRow(q);
      })();
      return state.pending;
    },

    /** Search opened from the guide: no addon rows, just wait for Live TV's. */
    liveTvOnlyRows() {
      if (!this.isLiveTvOnlySearch()) return null;
      return Promise.resolve(this.liveTvSearchState?.pending).then(() => []);
    },

    computeLiveTvHits(data, q) {
      const hits = searchLiveTvChannels({
        channels: (data?.channels || []).filter((channel) => !LiveTvRepository.isHidden(channel)),
        query: q,
        programmesFor: (channel) =>
          isLocked(channel.sourceId, channel) ? [] : LiveTvGuide.programmesFor(channel),
        now: Date.now()
      });
      // Xtream guides come per channel: ask for the first cards' listings
      // (a no-op for XMLTV guides, which are already loaded).
      LiveTvGuide.request(hits.slice(0, XTREAM_GUIDE_REQUEST).map((hit) => hit.channel));
      return hits;
    },

    buildLiveTvRow(q, hits) {
      return {
        liveTv: true,
        stateKey: LIVE_TV_SEARCH_ROW_KEY,
        title: "Live TV",
        query: q,
        items: [],
        hits
      };
    },

    /** [rows] with the Live TV row for the current query first, if it has hits. */
    withLiveTvRow(rows) {
      const base = (Array.isArray(rows) ? rows : []).filter((row) => !row?.liveTv);
      const row = this.liveTvSearchState?.row || null;
      if (!row || row.query !== String(this.query || "").trim()) return base;
      return [row, ...base];
    },

    /** Puts the current Live TV row on screen (or takes it off). */
    applyLiveTvRow(q) {
      if (String(this.query || "").trim() !== q || this.mode !== "search") return;
      const row = this.liveTvSearchState?.row || null;
      if (this.resultsQuery !== q) {
        // Addon rows for this query aren't in yet: what's on screen is from an
        // older query, so the Live TV row replaces it (as a first publish would).
        if (!row) return;
        this.rows = [row];
        this.resultsQuery = q;
      } else {
        this.rows = this.withLiveTvRow(this.rows);
      }
      this.container?.querySelector?.(".livetv-search-row")?.remove?.();
      this.updateResultsView();
    },

    // Guide updates (an XMLTV guide finishing, Xtream listings arriving):
    // search again, and refresh the row without taking focus away.
    watchLiveTvGuide() {
      const state = this.liveTvSearchState;
      if (!state || state.unsubscribe) return;
      state.unsubscribe = LiveTvGuide.subscribe(() => {
        if (state.timer) return;
        state.timer = setTimeout(() => {
          state.timer = null;
          this.refreshLiveTvRowFromGuide();
        }, GUIDE_REFRESH_MS);
      });
    },

    stopLiveTvGuideWatch() {
      const state = this.liveTvSearchState;
      if (!state) return;
      if (state.timer) clearTimeout(state.timer);
      state.timer = null;
      if (state.unsubscribe) state.unsubscribe();
      state.unsubscribe = null;
    },

    refreshLiveTvRowFromGuide() {
      const state = this.liveTvSearchState;
      const q = String(this.query || "").trim();
      if (!state || !this.container || Router.getCurrent() !== "search") return;
      if (this.mode !== "search" || q.length < MIN_QUERY_LENGTH) return;
      const data = LiveTvRepository.getLoaded(state.sourceId);
      if (!data) return;
      const hits = this.computeLiveTvHits(data, q);
      const old = state.row && state.row.query === q ? state.row.hits : [];
      const node = this.container.querySelector?.(".livetv-search-row") || null;
      if (sameChannels(old, hits)) {
        if (!hits.length) return;
        state.row = this.buildLiveTvRow(q, hits);
        this.rows = this.withLiveTvRow(this.rows);
        this.patchLiveTvLines(node, hits);
        return;
      }
      // Different channels: redraw the row, unless you're moving along it.
      if (node && node.querySelector(".focusable.focused")) return;
      state.row = hits.length ? this.buildLiveTvRow(q, hits) : null;
      if (this.isLiveTvOnlySearch() || this.resultsQuery === q) {
        this.rows = this.withLiveTvRow(this.resultsQuery === q ? this.rows : []);
        this.resultsQuery = q;
        node?.remove?.();
        this.updateResultsView();
      } else {
        this.applyLiveTvRow(q);
      }
    },

    patchLiveTvLines(node, hits) {
      if (!node) return;
      const now = Date.now();
      const cards = node.querySelectorAll(".livetv-search-card");
      for (let i = 0; i < cards.length && i < hits.length; i += 1) {
        const { line, tag } = liveTvHitLabel(hits[i], now);
        const lineNode = cards[i].querySelector(".livetv-search-line");
        if (lineNode && lineNode.textContent !== line) lineNode.textContent = line;
        const tagNode = cards[i].querySelector(".livetv-search-tag");
        if (tagNode && tagNode.textContent !== tag) {
          tagNode.textContent = tag;
          tagNode.className = `livetv-search-tag${tag ? ` is-${tag.toLowerCase()}` : " is-empty"}`;
        }
      }
    },

    stopLiveTvSearch() {
      this.stopLiveTvGuideWatch();
      if (this.liveTvSearchState) this.liveTvSearchState.run += 1;
    },

    renderLiveTvRow(row = {}) {
      const rowKey = row.stateKey || LIVE_TV_SEARCH_ROW_KEY;
      const now = Date.now();
      const hits = Array.isArray(row.hits) ? row.hits : [];
      return `
        <section class="search-results-row livetv-search-row" data-row-key="${escapeHtml(rowKey)}" data-results-query="${escapeHtml(this.resultsQuery || "")}">
          <h3 class="search-results-title">${escapeHtml(row.title || "Live TV")}</h3>
          <div class="search-results-track">
            ${hits.map((hit) => renderCard(hit, rowKey, now)).join("")}
          </div>
        </section>`;
    },

    async playLiveTvChannelFromNode(node) {
      const id = String(node?.dataset?.channelId || "");
      const source = LiveTvSources.getActive();
      if (!id || !source) return;
      const row = (this.rows || []).find((entry) => entry?.liveTv) || this.liveTvSearchState?.row;
      const hit = (row?.hits || []).find((entry) => String(entry?.channel?.id) === id);
      const channel =
        hit?.channel ||
        (LiveTvRepository.getLoaded(source.id)?.channels || []).find((entry) => entry.id === id);
      if (isLocked(source.id, channel) && !(await requestUnlock(source.id, channel))) return;
      const params = LiveTvRepository.playbackParams(source, channel, {
        returnRoute: "search",
        returnRouteParams: this.liveTvScope ? { liveTvScope: this.liveTvScope } : {}
      });
      if (!params) return;
      Router.navigate("player", params);
    }
  };
}

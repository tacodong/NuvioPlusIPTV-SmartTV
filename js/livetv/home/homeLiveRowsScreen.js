// Live TV on Home: what Home itself needs to show the Live TV and Sports rows.
// Mixed into HomeScreen like Home's own methods; upstream files only call
// these through small hooks marked "Live TV (fork)".

import { Router } from "../../ui/navigation/routerState.js";
import { registerHomeDomNodes } from "../../ui/screens/home/homeDomUpdate.js";
import { requestUnlock } from "../../ui/screens/livetv/liveTvPinPrompt.js";
import { LiveTvRepository } from "../data/liveTvRepository.js";
import { isLocked } from "../data/liveTvLock.js";
import {
  OPEN_CHANNEL,
  OPEN_GAME,
  homeLiveCardMarkup,
  isHomeLiveRow,
  patchChannelCard,
  placeSpacer
} from "./homeLiveRowsCards.js";
import { HomeLiveRows } from "./homeLiveRowsController.js";

const CARDS = ".home-live-card";
let opening = false;

function rowKeyOf(card) {
  return String(card?.closest?.("[data-row-key]")?.dataset?.rowKey || "");
}

export function createHomeLiveRowsMethods() {
  return {
    /** Home drew: start filling the rows (nothing happens without any). */
    startHomeLiveRows() {
      this.homeLiveStartedAt = Date.now();
      this.homeLiveRowsMoved = false;
      const focusedCard = () => {
        const node = this.getCurrentFocusedNode?.();
        return node?.classList?.contains("home-live-card") ? node : null;
      };
      HomeLiveRows.start({
        isBusy: () => Boolean(this.isInitialHomeLoading) || !this.homeStableGateReleased,
        focusedKey: () => rowKeyOf(focusedCard()),
        focusedId: () => String(focusedCard()?.dataset?.itemId || ""),
        // How far apart two cards are.
        stride: () => {
          const cards = this.container?.querySelectorAll(`.home-track ${CARDS}`) || [];
          return cards.length > 1 ? Math.abs(cards[1].offsetLeft - cards[0].offsetLeft) : 0;
        },
        onChange: (kind) => {
          if (Router.getCurrent() !== "home" || !this.container) return;
          if (kind === "text") {
            this.patchHomeLiveCards();
            return;
          }
          this.homeLiveRowsMoved = true;
          this.rows = this.sortAndFilterRows(this.rows, this.collections);
          this.requestBackgroundRender();
        }
      });
    },

    /**
     * Home drew again because these rows arrived, which can push the
     * highlighted card down. Untouched since it opened, Home starts on its
     * first row, live or not; otherwise the highlight stays on its card, in view.
     */
    settleHomeLiveFocus() {
      if (!this.homeLiveRowsMoved) return;
      this.homeLiveRowsMoved = false;
      const node = this.getCurrentFocusedNode();
      if (!node || !this.isMainNode(node) || this.homeHoldFocusLocked) return;
      const rows = this.navModel?.rows || [];
      const row = Number(node.dataset.navRow || 0);
      const first = rows[0]?.[0];
      const untouched = Number(this.lastHomeInputAt || 0) < this.homeLiveStartedAt;
      const onlyLiveAbove =
        row > 0 &&
        Number(node.dataset.navCol || 0) === 0 &&
        rows.slice(0, row).every((cards) => cards[0]?.classList.contains("home-live-card"));
      if (untouched && onlyLiveAbove && !this.isRestoringFocusFromBack) {
        this.cancelFocusedPosterFlow();
        this.setFocusedNode(first);
        this.lastMainFocus = first;
        this.rememberMainRowFocus(first);
        this.ensureMainVerticalVisibility(first);
        this.scheduleModernHeroUpdate(first);
        this.scheduleFocusedPosterFlow(first);
        return;
      }
      if (node.closest("[data-row-key]")) this.ensureMainVerticalVisibility(node);
    },

    stopHomeLiveRows({ forget = false } = {}) {
      if (forget) HomeLiveRows.clear();
      else HomeLiveRows.stop();
    },

    homeLiveRows() {
      return HomeLiveRows.rows();
    },

    patchHomeLiveCards() {
      const tracks = this.container.querySelectorAll("[data-row-key]");
      for (let i = 0; i < tracks.length; i += 1) {
        const items = HomeLiveRows.items(tracks[i].dataset.rowKey);
        if (!items.length) continue;
        const byId = new Map(items.map((item) => [item.id, item]));
        const cards = tracks[i].querySelectorAll(CARDS);
        for (let j = 0; j < cards.length; j += 1) {
          const item = byId.get(cards[j].dataset.itemId);
          if (item && item.type !== "livegame") patchChannelCard(cards[j], item);
        }
      }
      // The highlighted channel's listing has come in, or its next show began.
      const focused = this.getCurrentFocusedNode();
      if (focused?.classList?.contains("home-live-card")) this.scheduleModernHeroUpdate(focused);
    },

    /**
     * Before a move along a row: puts the next few cards in on the side you
     * are heading for and takes as many out on the other, so a row of any
     * length has the same few cards in the page.
     */
    followHomeLiveRow(card) {
      if (!card?.classList?.contains("home-live-card")) return;
      const track = card.closest(".home-track");
      if (!track) return;
      const key = rowKeyOf(card);
      const change = HomeLiveRows.follow(key, Number(card.dataset.liveIndex));
      if (!change) return;
      const spacer = track.querySelector(".home-live-spacer");
      const { live, start } = change;
      const cards = Array.from(track.querySelectorAll(CARDS));
      const at = cards.indexOf(card);
      const beside = cards[at + 1] || cards[at - 1];
      if (beside)
        live.stride =
          Math.abs(beside.offsetLeft - card.offsetLeft) || live.stride || card.offsetWidth;
      const place = card.offsetLeft;
      const navRow = Number(card.dataset.navRow || 0);
      const rowIndex = Number(card.dataset.rowIndex || 0);

      const make = (items) => {
        if (!items.length) return null;
        const markup = items.map((item) => homeLiveCardMarkup(item, rowIndex, 0, key)).join("");
        const fragment = document.createRange().createContextualFragment(markup);
        registerHomeDomNodes(Array.from(fragment.querySelectorAll(CARDS)));
        return fragment;
      };
      const before = make(change.before);
      const after = make(change.after);
      const end = start + HomeLiveRows.items(key).length;
      cards.forEach((node) => {
        const index = Number(node.dataset.liveIndex);
        if (index < start || index >= end) node.remove();
      });
      if (before) track.insertBefore(before, track.querySelector(CARDS));
      if (after) track.appendChild(after);

      // The highlighted card stays exactly where it was.
      live.spacer = start * live.stride;
      placeSpacer(spacer, live);
      if (start > 0) {
        const moved = card.offsetLeft - place;
        const rtl = globalThis.getComputedStyle?.(track)?.direction === "rtl";
        live.spacer -= rtl ? -moved : moved;
        live.offset = live.spacer - start * live.stride;
        placeSpacer(spacer, live);
      }

      const nodes = Array.from(track.querySelectorAll(CARDS));
      nodes.forEach((node, col) => {
        node.dataset.navRow = String(navRow);
        node.dataset.navCol = String(col);
      });
      if (this.navModel?.rows?.[navRow]) {
        this.navModel.rows[navRow] = nodes;
        this.navModel.rowNodesByRowKey?.set?.(key, nodes);
      }
      this.scheduleHomeLazyImageHydration(null, { refreshIndex: true });
    },

    /** The hero for a highlighted live card. */
    homeLiveHero(row, node) {
      const item = row.result.data.items.find((entry) => entry.id === node.dataset.itemId);
      return row.live.heroFor(item);
    },

    isHomeLiveAction(action) {
      return action === OPEN_CHANNEL || action === OPEN_GAME;
    },

    async openHomeLiveCard(node) {
      if (opening) return;
      const target = HomeLiveRows.open(rowKeyOf(node), String(node.dataset.itemId || ""));
      if (!target) return;
      opening = true;
      try {
        if (target.eventId) {
          this.rememberReturnFocusForNode(node);
          Router.navigate("sports", { openEventId: target.eventId });
          return;
        }
        const { source, channel } = target;
        if (isLocked(source.id, channel) && !(await requestUnlock(source.id, channel))) return;
        if (Router.getCurrent() !== "home") return;
        // Going back to a card that is still in the page: the one that was opened.
        this.rememberReturnFocusForNode(node);
        const params = LiveTvRepository.playbackParams(source, channel, { returnRoute: "home" });
        if (params) Router.navigate("player", params);
      } finally {
        opening = false;
      }
    },

    /** Rows the rest of Home may use for its hero, watched marks and snapshot. */
    withoutHomeLiveRows(rows) {
      return (rows || []).filter((row) => !isHomeLiveRow(row));
    }
  };
}

// Calendar (Nuvio + IPTV): the Modern look of the Android app's Calendar, put
// over the app's own Calendar screen. The episodes, refreshing and the side
// menu stay the original's; this adds the picture views (Agenda, Week, Month),
// the channel each episode is on, and the games of the teams you follow.
//
// Memory: only the cards near the one you're on are on the page, pictures are
// asked for at the size they're shown, and matches are small records.

import { LocalStore } from "../../core/storage/localStore.js";
import { Router } from "../../ui/navigation/routerState.js";
import { ScreenUtils } from "../../ui/navigation/screen.js";
import { focusWithoutScroll } from "../../ui/navigation/focusWithoutScroll.js";
import { allowDpadRepeat } from "../../ui/navigation/dpadRepeatThrottle.js";
import {
  bindRootSidebarEvents,
  setLegacySidebarExpanded
} from "../../ui/components/sidebarNavigation.js";
import { renderLoadingIndicator } from "../../ui/components/loadingIndicator.js";
import { LayoutPreferences } from "../../data/local/layoutPreferences.js";
import { CalendarRepository } from "../../data/repository/calendarRepository.js";
import { I18n } from "../../i18n/index.js";
import {
  calendarItemKey,
  calendarWatchedKeys,
  monthStartDate
} from "../../core/calendar/calendarDays.js";
import {
  addLocalDays,
  localDateFromKey,
  localDateKey
} from "../../core/util/episodeReleaseDate.js";
import { escapeHtml } from "../../ui/screens/home/homeUtils.js";
import {
  formatMonthTitle,
  formatPanelDate,
  formatWeekdayLabels
} from "../../ui/screens/calendar/calendarPresentation.js";
import { LiveTvChannelPrefs } from "../data/liveTvChannelPrefs.js";
import { LiveTvGuide } from "../data/liveTvGuide.js";
import { LiveTvRepository } from "../data/liveTvRepository.js";
import { LiveTvSources } from "../data/liveTvSources.js";
import { SportsFollows } from "../sports/sportsFollows.js";
import { SportsMyFeed } from "../sports/sportsTeams.js";
import { calendarGames, followedEventLeagues } from "./calendarGames.js";
import { hasAirTime, matchCalendarChannels } from "./calendarGuide.js";
import {
  CALENDAR_VIEWS,
  agendaRails,
  cardWindow,
  comingUpAfter,
  isOnNow,
  mergeCalendarDays,
  monthsWithGames,
  monthCells,
  weekColumns,
  weekStart
} from "./calendarViews.js";
import * as Markup from "./calendarMarkup.js";

const VIEW_KEY = "nuvioIptv.calendarView.v1";
const HOUR = 3600000;
// The guide reaches a day ahead: only those episodes can be matched.
const GUIDE_AHEAD_MS = 25 * HOUR;
const GUIDE_BACK_MS = 3 * HOUR;
const EXTRAS_DELAY_MS = 1200;
const GUIDE_SETTLE_MS = 1500;
// One card and its gap: css/livetv-calendar.css.
const RAIL_STEP = 363;
const RAIL_ROOM = 1732;
const WEEK_STEP = 214;

const { tr } = Markup;

function savedView(fallback) {
  const saved = LocalStore.get(VIEW_KEY, "");
  return CALENDAR_VIEWS.indexOf(saved) !== -1 ? saved : fallback;
}

export function createModernCalendar(base) {
  return {
    computeCalendarModel() {
      if (this.modernToken !== this.calendarMountToken) this.startModern();
      const month = this.selectedMonth;
      base.computeCalendarModel.call(this);
      this.episodeMonths = [this.firstMonth, this.lastMonth];
      const watched = CalendarRepository.getWatchedEpisodeMap();
      this.watchedKeys = Object.keys(watched).length
        ? calendarWatchedKeys(this.allDays, watched, CalendarRepository.getSiblings())
        : new Set();
      this.episodeDays = this.allDays;
      this.mergeModernDays();
      // It only knows the episodes' months: a later month of games stays open.
      if (month > this.selectedMonth && month <= this.lastMonth) this.selectedMonth = month;
      if (month && month < this.selectedMonth && month >= this.firstMonth)
        this.selectedMonth = month;
      this.loadGuide();
    },

    // The parts of the page that are only this one's, once per opening.
    startModern() {
      this.modernToken = this.calendarMountToken;
      this.stopModern();
      this.viewMode = savedView(this.viewMode);
      this.calendarFilter = "";
      this.calendarHits = new Map();
      this.calendarGameItems = [];
      this.railIndex = {};
      this.railRow = 0;
      this.weekIndex = [];
      this.calendarMenu = null;
      this.modernStops = [];
      this.guideLive = null;
      this.guideStarted = false;
      const token = this.modernToken;
      const live = () => token === this.modernToken && this.isCalendarMounted();
      this.refreshGames();
      this.modernStops.push(
        SportsMyFeed.subscribe(() => {
          if (live()) this.modernChanged(() => this.refreshGames());
        }),
        LiveTvGuide.subscribe(() => {
          if (live()) this.queueChannelMatch(GUIDE_SETTLE_MS);
        })
      );
      const clock = setInterval(() => {
        if (live()) this.updateClock();
      }, 15000);
      this.modernStops.push(() => clearInterval(clock));
      const extras = setTimeout(() => {
        if (live()) this.loadExtras(live);
      }, EXTRAS_DELAY_MS);
      this.modernStops.push(() => clearTimeout(extras));
    },

    stopModern() {
      (this.modernStops || []).forEach((stop) => stop());
      this.modernStops = [];
      clearTimeout(this.matchTimer);
      this.matchTimer = null;
      this.matchJob = null;
    },

    cleanup() {
      this.stopModern();
      this.modernToken = null;
      this.calendarHits = new Map();
      this.calendarGameItems = [];
      this.episodeDays = [];
      this.rails = [];
      this.allDays = [];
      this.calendarItemsByKey = {};
      this.calendarMenu = null;
      base.cleanup.call(this);
    },

    loadExtras(live) {
      const follows = SportsFollows.get();
      const pins = followedEventLeagues(follows);
      if (follows.teams.length || pins.length)
        void SportsMyFeed.load({ teams: follows.teams, pins }).catch(() => {});
      this.guideLive = live;
      this.loadGuide();
    },

    // Your playlist is only read when something airing soon could be on it. The
    // episodes can come in after the page opened, so every change asks again.
    async loadGuide() {
      const live = this.guideLive;
      if (!live || !live() || !this.guideItems().length) return;
      if (this.guideStarted) {
        this.queueChannelMatch(GUIDE_SETTLE_MS);
        return;
      }
      const source = LiveTvSources.getActive();
      if (!source) return;
      this.guideStarted = true;
      const data = await LiveTvRepository.load(source).catch(() => null);
      if (!live()) return;
      if (!data) {
        this.guideStarted = false;
        return;
      }
      LiveTvGuide.attach(source, data);
      this.queueChannelMatch(0);
    },

    refreshGames() {
      this.calendarGameItems = calendarGames(SportsMyFeed.events(), SportsFollows.get());
    },

    guideItems() {
      const now = Date.now();
      return (this.episodeDays || []).reduce((out, day) => {
        day.items.forEach((item) => {
          const ms = hasAirTime(item) ? item.releaseTimestamp : item.date.getTime() + 12 * HOUR;
          const slack = hasAirTime(item) ? 0 : 12 * HOUR;
          if (ms > now - GUIDE_BACK_MS - slack && ms < now + GUIDE_AHEAD_MS + slack) out.push(item);
        });
        return out;
      }, []);
    },

    queueChannelMatch(delay) {
      if (this.matchTimer) return;
      this.matchTimer = setTimeout(() => {
        this.matchTimer = null;
        void this.matchChannels();
      }, delay);
    },

    async matchChannels() {
      const source = LiveTvSources.getActive();
      const data = source && LiveTvRepository.getLoaded(source.id);
      if (!data) return;
      const job = {};
      this.matchJob = job;
      const isCurrent = () => this.matchJob === job && !this.destroyed;
      const hits = await matchCalendarChannels({
        items: this.guideItems(),
        channels: data.channels,
        programmesFor: (channel) => LiveTvGuide.programmesFor(channel),
        isHidden: (channel) => LiveTvRepository.isHidden(channel),
        isFavorite: (channel) => LiveTvChannelPrefs.isFavorite(source.id, channel),
        isCurrent
      });
      if (!hits || !isCurrent()) return;
      const sign = (map) =>
        JSON.stringify(Array.from(map, ([key, hit]) => [key, hit.channelId, hit.start]).sort());
      if (sign(hits) === sign(this.calendarHits)) return;
      this.modernChanged(() => {
        this.calendarHits = hits;
      });
    },

    // Something besides the episodes changed: same entry, new surroundings.
    modernChanged(change) {
      const focus = this.captureFocusDescriptor();
      change();
      this.mergeModernDays();
      if (!this.autoFocusPending) this.pendingFocus = focus;
      this.render();
    },

    mergeModernDays() {
      this.calendarHits = this.calendarHits || new Map();
      this.allDays = mergeCalendarDays(
        this.episodeDays,
        this.calendarGameItems,
        this.calendarFilter,
        this.calendarHits
      );
      this.daysByDate = new Map(this.allDays.map((day) => [localDateKey(day.date), day]));
      [this.firstMonth, this.lastMonth] = monthsWithGames(
        this.episodeMonths,
        this.calendarGameItems
      );
      this.rails = agendaRails(this.allDays, this.today, Date.now(), this.calendarHits);
      this.calendarItemsByKey = {};
      this.allDays.forEach((day) =>
        day.items.forEach((item) => {
          this.calendarItemsByKey[calendarItemKey(item)] = item;
        })
      );
    },

    modernContext() {
      return {
        today: this.today,
        locale: this.locale(),
        rtl: I18n.isRtl(),
        hits: this.calendarHits,
        watched: this.watchedKeys,
        onNow: (item) => isOnNow(item, this.calendarHits.get(calendarItemKey(item)), Date.now()),
        spoiler: (item, key) => this.shouldBlurCalendarThumbnail(item, key)
      };
    },

    // ---- drawing ------------------------------------------------------------

    render() {
      if (!this.container || this.destroyed) return;
      this.ctx = this.modernContext();
      const body = !this.allDays.length
        ? this.renderModernEmpty()
        : this.viewMode === "month"
          ? this.renderModernMonth()
          : `<div class="mcal-banner" id="mcalBanner"></div>${this.viewMode === "week" ? this.renderModernWeek() : this.renderModernAgenda()}`;
      this.container.innerHTML = `<div class="home-shell home-screen-shell mcal-shell mui-screen${this.ctx.rtl ? " is-rtl" : ""}">${this.renderSidebar()}<main class="home-main mcal-main">${this.renderModernTop()}<div class="mcal-body">${body}</div></main></div>`;
      this.paintCards();
      ScreenUtils.indexFocusables(this.container);
      bindRootSidebarEvents(this.container, {
        currentRoute: "calendar",
        onSelectedAction: () => this.focusMainNode(),
        onExpandSidebar: () => this.focusSidebarNode()
      });
      this.applyCalendarFocus();
      this.updateBanner();
      if (this.calendarMenu) this.drawMenu();
    },

    renderModernTop() {
      const views = [
        ["agenda", tr("calendar_view_agenda", {}, "Agenda")],
        ["week", tr("calendar_view_week", {}, "Week")],
        ["month", tr("calendar_view_month", {}, "Month")]
      ].map(([view, label], index) =>
        Markup.pill("top", "view", view, label, view, { selected: this.viewMode === view, index })
      );
      const filters = [["shows", tr("calendar_filter_shows", {}, "Shows")]];
      if (LiveTvSources.getActive())
        filters.push(["tv", tr("calendar_filter_on_tv", {}, "On my TV")]);
      if (this.calendarGameItems.length || this.calendarFilter === "games")
        filters.push(["games", tr("calendar_filter_games", {}, "Games")]);
      const filterPills =
        filters.length > 1
          ? filters.map(([filter, label], index) =>
              Markup.pill("top", "filter", filter, label, filter, {
                selected: this.calendarFilter === filter,
                index: index + views.length
              })
            )
          : [];
      return `<header class="mui-topbar mcal-top">${views.join("")}<span class="mcal-top-gap"></span>${filterPills.join("")}<span class="mcal-updating" id="mcalUpdating">${escapeHtml(tr("calendar_updating", {}, "Updating…"))}</span><span class="mui-topbar-clock" id="mcalClock">${escapeHtml(Markup.timeText(Date.now(), this.locale()))}</span></header>`;
    },

    updateClock() {
      const clock = this.container?.querySelector("#mcalClock");
      if (clock) clock.textContent = Markup.timeText(Date.now(), this.locale());
    },

    updateCalendarUpdatingLabel() {
      const label = this.container?.querySelector("#mcalUpdating");
      if (label)
        label.style.visibility = this.isRefreshing && this.allDays.length ? "visible" : "hidden";
    },

    renderModernEmpty() {
      if (!this.hasRefreshed && this.isRefreshing)
        return `<section class="mcal-empty">${renderLoadingIndicator({ className: "calendar-loading-spinner" })}</section>`;
      const filtered = Boolean(this.calendarFilter);
      return `<section class="mcal-empty"><div class="mcal-empty-title mui-strong">${escapeHtml(filtered ? tr("calendar_filter_empty", {}, "Nothing here with this filter") : tr("calendar_empty_title", {}, "No upcoming episodes"))}</div>${filtered ? "" : `<div class="mcal-empty-text">${escapeHtml(tr("calendar_empty_subtitle", {}, "New episodes of series in your library and the shows you are watching appear here"))}</div>`}</section>`;
    },

    renderModernAgenda() {
      const names = {
        soon: tr("calendar_coming_up", {}, "Coming up"),
        later: tr("calendar_later", {}, "Later"),
        past: tr("calendar_recently_aired", {}, "Recently aired")
      };
      return `<div class="mcal-rails"><div class="mcal-rails-inner" id="mcalRails">${this.rails
        .map(
          (rail, index) =>
            `<section class="mcal-rail"><div class="mcal-rail-title mui-strong">${escapeHtml(names[rail.key])}</div><div class="mcal-rail-cards" data-cards="${index}"></div></section>`
        )
        .join("")}</div></div>`;
    },

    weekModel() {
      const start = weekStart(this.selectedDate, this.firstDayOfWeek);
      return { start, columns: weekColumns(start, this.today, this.daysByDate) };
    },

    canStep(delta) {
      const month = this.viewMode === "month";
      const from = month
        ? monthStartDate(this.selectedMonth)
        : weekStart(this.selectedDate, this.firstDayOfWeek);
      const to = month
        ? new Date(from.getFullYear(), from.getMonth() + delta, 1)
        : addLocalDays(from, 7 * delta);
      const first = monthStartDate(this.firstMonth);
      const last = monthStartDate(this.lastMonth);
      const end = new Date(last.getFullYear(), last.getMonth() + 1, 0);
      return (month ? to : addLocalDays(to, 6)) >= first && to <= end;
    },

    renderModernNav(title, away, homeLabel) {
      return `<div class="mcal-nav">${Markup.arrow("left", tr("calendar_previous", {}, "Previous"), 0, !this.canStep(-1))}<span class="mcal-nav-title mui-strong">${escapeHtml(title)}</span>${Markup.arrow("right", tr("calendar_next", {}, "Next"), 1, !this.canStep(1))}${away ? Markup.pill("nav", "today", "", homeLabel, "", { index: 2, always: true }) : ""}</div>`;
    },

    renderModernWeek() {
      const { start, columns } = this.weekModel();
      this.weekColumns = columns;
      const thisWeek = columns.some((column) => column.isToday);
      const names = formatWeekdayLabels(this.firstDayOfWeek, this.locale());
      const next = comingUpAfter(this.allDays, this.today, 1)[0];
      return `${this.renderModernNav(Markup.rangeText(start, addLocalDays(start, 6), this.locale()), !thisWeek, tr("calendar_this_week", {}, "This week"))}<div class="mcal-week">${columns
        .map((column, index) => {
          const empty =
            column.isToday && next
              ? `${tr("calendar_up_next", {}, "Up next")}: ${next.name} · ${Markup.whenText(next, this.calendarHits.get(calendarItemKey(next)), this.ctx)}`
              : tr("calendar_day_empty", {}, "Nothing airing");
          return `<section class="mcal-day${column.isToday ? " is-today" : ""}"><div class="mcal-day-head"><span>${escapeHtml(names[index])}</span><b>${column.date.getDate()}</b></div><div class="mcal-day-list"><div class="mcal-day-cards" data-cards="${index}">${column.items.length ? "" : `<div class="mcal-day-empty">${escapeHtml(empty)}</div>`}</div></div></section>`;
        })
        .join("")}</div>`;
    },

    renderModernMonth() {
      const cells = monthCells({
        monthKey: this.selectedMonth,
        firstDayOfWeek: this.firstDayOfWeek,
        today: this.today,
        daysByDate: this.daysByDate
      });
      const weeks = cells.length / 7;
      const selected = localDateKey(this.selectedDate);
      const todayMonth = this.monthKeyOf(this.today) === this.selectedMonth;
      return `<div class="mcal-month"><div class="mcal-month-main">${this.renderModernNav(formatMonthTitle(this.selectedMonth, this.locale()), !todayMonth, tr("calendar_today", {}, "Today"))}<div class="mcal-weekdays">${formatWeekdayLabels(
        this.firstDayOfWeek,
        this.locale()
      )
        .map((label) => `<span>${escapeHtml(label)}</span>`)
        .join("")}</div><div class="mcal-grid is-${weeks}-weeks">${Array.from(
        { length: weeks },
        (_, week) => {
          const row = cells
            .slice(week * 7, week * 7 + 7)
            .map((cell) =>
              Markup.monthCell(
                cell,
                cell.day?.items || [],
                weeks === 6 ? 2 : 3,
                this.ctx,
                localDateKey(cell.date) === selected
              )
            );
          return `<div class="mcal-grid-week">${row.join("")}</div>`;
        }
      ).join(
        ""
      )}</div></div><aside class="mcal-panel" id="mcalPanel">${this.renderModernPanel()}</aside></div>`;
    },

    renderModernPanel() {
      const items = this.daysByDate.get(localDateKey(this.selectedDate))?.items || [];
      const coming = comingUpAfter(this.allDays, this.selectedDate, items.length ? 2 : 4);
      const day = items.map((item, index) =>
        index
          ? Markup.panelRow(item, index, this.ctx, false)
          : Markup.panelLarge(item, 0, this.ctx, false)
      );
      const next = coming.map((item, index) =>
        Markup.panelRow(item, items.length + index, this.ctx, true)
      );
      return `<div class="mcal-panel-inner" id="mcalPanelInner"><div class="mcal-panel-title mui-strong">${escapeHtml(formatPanelDate(this.selectedDate, this.locale(), this.today))}</div>${day.join("") || `<div class="mcal-panel-empty">${escapeHtml(tr("calendar_day_empty", {}, "Nothing airing"))}</div>`}${next.length ? `<div class="mcal-panel-sub">${escapeHtml(tr("calendar_coming_up", {}, "Coming up"))}</div>${next.join("")}` : ""}</div>`;
    },

    // Puts the cards near the current one on the page and takes the rest off.
    paintCards() {
      const lists = this.container?.querySelectorAll("[data-cards]") || [];
      if (this.viewMode === "agenda") {
        lists.forEach((list, rail) => this.paintRail(list, rail));
        this.placeRails();
      } else if (this.viewMode === "week") {
        lists.forEach((list, col) => this.paintColumn(list, col));
      }
    },

    paintWindow(list, items, [first, last], draw) {
      const present = {};
      Array.prototype.slice.call(list.querySelectorAll("[data-at]")).forEach((node) => {
        const index = Number(node.dataset.at);
        if (index < first || index > last) list.removeChild(node);
        else present[index] = true;
      });
      let html = "";
      for (let index = first; index <= last; index += 1)
        if (!present[index]) html += draw(items[index], index);
      if (html) list.insertAdjacentHTML("beforeend", html);
    },

    paintRail(list, railIndex) {
      const rail = this.rails[railIndex];
      if (!list || !rail) return;
      const index = Math.min(rail.items.length - 1, this.railIndex[rail.key] || 0);
      this.railIndex[rail.key] = index;
      this.paintWindow(list, rail.items, cardWindow(index, rail.items.length, 2, 6), (item, at) =>
        Markup.railCard(item, railIndex, at, RAIL_STEP, this.ctx, rail.key === "soon" && at === 0)
      );
      const most = Math.max(0, rail.items.length * RAIL_STEP - RAIL_ROOM);
      const left = Math.min(most, Math.max(0, (index - 1) * RAIL_STEP));
      this.shift(list, this.ctx.rtl ? left : -left, 0);
    },

    paintColumn(list, col) {
      const items = this.weekColumns?.[col]?.items || [];
      if (!list || !items.length) return;
      const index = Math.min(items.length - 1, this.weekIndex[col] || 0);
      this.weekIndex[col] = index;
      this.paintWindow(list, items, cardWindow(index, items.length, 1, 3), (item, at) =>
        Markup.weekCard(item, col, at, WEEK_STEP, this.ctx)
      );
      const top = Math.max(0, Math.min(index, items.length - 2)) * WEEK_STEP;
      this.shift(list, 0, -top);
    },

    placeRails() {
      const inner = this.container?.querySelector("#mcalRails");
      const rail = inner?.children?.[this.railRow];
      if (rail) this.shift(inner, 0, -rail.offsetTop);
    },

    shift(node, x, y) {
      const value = x || y ? `translate(${x}px, ${y}px)` : "none";
      node.style.webkitTransform = value;
      node.style.transform = value;
    },

    bannerItem() {
      const focused = this.getFocusedNode();
      const current = focused?.dataset?.key && this.calendarItemsByKey[focused.dataset.key];
      if (current) return current;
      if (this.bannerKey && this.calendarItemsByKey[this.bannerKey])
        return this.calendarItemsByKey[this.bannerKey];
      return this.rails[0]?.items[0] || null;
    },

    updateBanner() {
      const node = this.container?.querySelector("#mcalBanner");
      if (!node) return;
      const item = this.bannerItem();
      const key = item ? calendarItemKey(item) : "";
      if (node.dataset.shown === key && node.childNodes.length) return;
      node.dataset.shown = key;
      this.bannerKey = key;
      const first = this.rails[0]?.key === "soon" && this.rails[0].items[0] === item;
      const past = this.rails.some(
        (rail) => rail.key === "past" && rail.items.indexOf(item) !== -1
      );
      const label = [
        item && this.ctx.onNow(item)
          ? tr("calendar_on_now", {}, "On now")
          : first
            ? tr("calendar_up_next", {}, "Up next")
            : past
              ? tr("calendar_aired", {}, "Aired")
              : "",
        item ? Markup.dayText(item.date, this.today, this.locale()) : ""
      ]
        .filter(Boolean)
        .join(" · ");
      node.innerHTML = Markup.banner(item, label.toLocaleUpperCase(this.locale()), this.ctx);
      const logo = node.querySelector(".mcal-banner-logo");
      if (logo)
        logo.onerror = () => {
          const spare = node.querySelector(".is-spare");
          if (spare) spare.classList.remove("is-spare");
          logo.parentNode?.removeChild(logo);
        };
    },

    // ---- where you are --------------------------------------------------------

    zoneOf(node) {
      return String(node?.dataset?.zone || "");
    },

    setCalendarFocus(node) {
      if (!node || !this.container?.contains(node)) return false;
      this.container.querySelectorAll(".focusable.focused").forEach((entry) => {
        if (entry !== node) entry.classList.remove("focused");
      });
      node.classList.add("focused");
      focusWithoutScroll(node);
      this.noteFocus(node);
      return true;
    },

    handleCalendarFocusIn(event) {
      const node = event.target?.closest?.(".focusable");
      if (!node || node.classList.contains("focused") || !this.container?.contains(node)) return;
      this.container.querySelectorAll(".focusable.focused").forEach((entry) => {
        entry.classList.remove("focused");
      });
      node.classList.add("focused");
      this.noteFocus(node);
    },

    noteFocus(node) {
      const zone = this.zoneOf(node);
      this.focusZone = this.isSidebarNode(node) ? "sidebar" : zone === "top" ? "header" : "content";
      if (!this.layoutPrefs?.modernSidebar)
        setLegacySidebarExpanded(this.container, this.focusZone === "sidebar");
      if (this.focusZone === "sidebar" || zone === "menu") return;
      this.lastContentFocus = node;
      const index = Number(node.dataset.at) || 0;
      if (zone === "rail") {
        this.railRow = Number(node.dataset.rail);
        this.railIndex[this.rails[this.railRow]?.key] = index;
        this.paintRail(node.parentNode, this.railRow);
        this.placeRails();
        this.updateBanner();
      } else if (zone === "week") {
        const col = Number(node.dataset.col);
        this.weekIndex[col] = index;
        this.selectedDate = this.weekColumns[col].date;
        this.selectedMonth = this.monthKeyOf(this.selectedDate);
        this.paintColumn(node.parentNode, col);
        this.updateBanner();
      } else if (zone === "cell") {
        this.selectDay(node.dataset.date);
      } else if (zone === "panel") {
        const inner = this.container.querySelector("#mcalPanelInner");
        const over = node.offsetTop + node.offsetHeight + 24 - inner.parentNode.clientHeight;
        this.shift(inner, 0, index === 0 ? 0 : -Math.max(0, over));
      }
    },

    selectDay(key) {
      const date = localDateFromKey(key);
      if (!date || localDateKey(this.selectedDate) === key) return;
      this.selectedDate = date;
      this.container.querySelectorAll(".mcal-cell").forEach((cell) => {
        cell.classList.toggle("is-selected", cell.dataset.date === key);
      });
      const panel = this.container.querySelector("#mcalPanel");
      if (panel) {
        panel.innerHTML = this.renderModernPanel();
        ScreenUtils.indexFocusables(panel);
      }
    },

    captureFocusDescriptor() {
      const node = this.getFocusedNode();
      if (!node) return null;
      if (this.isSidebarNode(node))
        return { kind: "sidebar", action: String(node.dataset.action || "") };
      const { zone, at: index, value, key, date } = node.dataset;
      return { kind: "modern", zone, index, value, key, date, rail: this.rails[this.railRow]?.key };
    },

    applyFocusDescriptor(descriptor) {
      if (descriptor?.kind === "sidebar") return base.applyFocusDescriptor.call(this, descriptor);
      if (descriptor?.kind !== "modern") return false;
      const { zone, key, rail } = descriptor;
      if (zone === "cell") return this.focusCell(descriptor.date);
      if (key && (zone === "rail" || zone === "week") && this.focusItem(key, rail)) return true;
      if (zone === "panel") {
        const list = this.nodes("panel");
        return this.setCalendarFocus(
          list.find((node) => node.dataset.key === key) || list[Number(descriptor.index)] || null
        );
      }
      if (zone === "top" || zone === "nav")
        return this.setCalendarFocus(
          this.nodes(zone).find((node) => node.dataset.at === descriptor.index) || null
        );
      return false;
    },

    // An entry wherever it is now: another rail, or further along.
    focusItem(key, preferredRail) {
      if (this.viewMode === "agenda") {
        const order = this.rails.map((_, index) => index);
        order.sort(
          (a, b) =>
            Number(this.rails[b].key === preferredRail) -
            Number(this.rails[a].key === preferredRail)
        );
        for (const row of order) {
          const index = this.rails[row].items.findIndex((item) => calendarItemKey(item) === key);
          if (index !== -1) return this.focusRail(row, index);
        }
      } else if (this.viewMode === "week") {
        for (let col = 0; col < 7; col += 1) {
          const index = this.weekColumns[col].items.findIndex(
            (item) => calendarItemKey(item) === key
          );
          if (index !== -1) return this.focusWeek(col, index);
        }
      }
      return false;
    },

    applyCalendarFocus() {
      if (!this.container) return false;
      if (this.calendarMenu) return true;
      const wanted = this.pendingFocus;
      this.pendingFocus = null;
      if (wanted && this.applyFocusDescriptor(wanted)) {
        this.autoFocusPending = false;
        this.pendingRestoreKey = "";
        return true;
      }
      if (this.pendingRestoreKey && this.focusItem(this.pendingRestoreKey)) {
        this.pendingRestoreKey = "";
        this.autoFocusPending = false;
        return true;
      }
      if (this.focusContent()) {
        if (this.allDays.length) this.autoFocusPending = false;
        return true;
      }
      return this.focusViewModeButton();
    },

    nodes(zone) {
      return Array.prototype.slice.call(
        this.container?.querySelectorAll(`.focusable[data-zone="${zone}"]`) || []
      );
    },

    focusContent() {
      if (!this.allDays.length) return false;
      if (this.viewMode === "agenda") {
        const row = Math.min(this.railRow, this.rails.length - 1);
        return this.focusRail(row, this.railIndex[this.rails[row]?.key] || 0);
      }
      if (this.viewMode === "month") return this.focusCell(localDateKey(this.selectedDate));
      const selected = localDateKey(this.selectedDate);
      const from = Math.max(
        0,
        this.weekColumns.findIndex((column) => column.key === selected)
      );
      return this.focusWeekNear(from) || this.setCalendarFocus(this.nodes("nav")[0] || null);
    },

    focusRail(row, index) {
      const rail = this.rails[row];
      if (!rail) return false;
      const at = Math.max(0, Math.min(rail.items.length - 1, index));
      this.railIndex[rail.key] = at;
      const list = this.container.querySelector(`[data-cards="${row}"]`);
      this.paintRail(list, row);
      return this.setCalendarFocus(list?.querySelector(`[data-at="${at}"]`) || null);
    },

    focusWeek(col, index) {
      const count = this.weekColumns[col]?.items.length || 0;
      if (!count) return false;
      const at = Math.max(0, Math.min(count - 1, index));
      this.weekIndex[col] = at;
      const list = this.container.querySelector(`[data-cards="${col}"]`);
      this.paintColumn(list, col);
      return this.setCalendarFocus(list?.querySelector(`[data-at="${at}"]`) || null);
    },

    // The nearest day with something on, today's or later first.
    focusWeekNear(col) {
      for (let away = 0; away < 7; away += 1)
        for (const at of [col + away, col - away])
          if (this.focusWeek(at, this.weekIndex[at] || 0)) return true;
      return false;
    },

    focusCell(key) {
      return this.setCalendarFocus(
        this.nodes("cell").find((node) => node.dataset.date === key) || null
      );
    },

    focusViewModeButton() {
      return this.setCalendarFocus(
        this.nodes("top").find((node) => node.dataset.value === this.viewMode) || null
      );
    },

    async focusMainNode(preferredNode = null) {
      if (this.layoutPrefs?.modernSidebar && this.sidebarExpanded) {
        const remembered = this.lastContentFocus;
        await base.focusMainNode.call(this, preferredNode || remembered || null);
      }
      const node = preferredNode || this.lastContentFocus;
      if (node && this.container?.contains(node)) return this.setCalendarFocus(node);
      return this.focusContent() || this.focusViewModeButton();
    },

    // ---- keys -------------------------------------------------------------------

    // Back closes the menu, then goes from the month's list to its day. After
    // that it leaves the Calendar, as before.
    consumeBackRequest() {
      if (this.calendarMenu) {
        this.closeMenu();
        return true;
      }
      return (
        this.zoneOf(this.getFocusedNode()) === "panel" &&
        this.focusCell(localDateKey(this.selectedDate))
      );
    },

    async onKeyDown(event) {
      if (!this.container) return;
      if (this.calendarMenu) {
        this.menuKey(event);
        return;
      }
      const node = this.getFocusedNode();
      const zone = this.zoneOf(node);
      if (!zone) {
        await base.onKeyDown.call(this, event);
        return;
      }
      const code = Number(event?.keyCode || 0);
      if (code === 13) {
        event?.preventDefault?.();
        if (!event.repeat) this.activateCalendarNode(node);
        return;
      }
      if ([37, 38, 39, 40].indexOf(code) === -1) return;
      event?.preventDefault?.();
      if (!allowDpadRepeat(this, event, { horizontalMs: 80, verticalMs: 112 })) return;
      const forward = this.ctx.rtl ? 37 : 39;
      const dx = code === 37 || code === 39 ? (code === forward ? 1 : -1) : 0;
      const dy = code === 40 ? 1 : code === 38 ? -1 : 0;
      this.moveModern(zone, node, dx, dy);
    },

    moveModern(zone, node, dx, dy) {
      const index = Number(node.dataset.at) || 0;
      if (zone === "top" || zone === "nav") {
        const row = this.nodes(zone);
        const at = row.indexOf(node);
        if (dx) {
          if (row[at + dx]) this.setCalendarFocus(row[at + dx]);
          else if (dx < 0) void this.focusSidebarNode();
        } else if (dy < 0) {
          if (zone === "nav") this.focusViewModeButton();
        } else {
          const nav = zone === "top" ? this.nodes("nav")[0] : null;
          if (nav) this.setCalendarFocus(nav);
          else this.focusContent();
        }
        return;
      }
      if (zone === "rail") {
        const row = Number(node.dataset.rail);
        if (dx) {
          const at = index + dx;
          if (at < 0) void this.focusSidebarNode();
          else if (at < this.rails[row].items.length) this.focusRail(row, at);
        } else if (this.rails[row + dy]) {
          this.focusRail(row + dy, this.railIndex[this.rails[row + dy].key] || 0);
        } else if (dy < 0) this.focusViewModeButton();
        return;
      }
      if (zone === "week") {
        const col = Number(node.dataset.col);
        if (dy) {
          if (index + dy < 0) this.setCalendarFocus(this.nodes("nav")[0] || null);
          else this.focusWeek(col, index + dy);
          return;
        }
        for (let at = col + dx; at >= 0 && at < 7; at += dx)
          if (this.weekColumns[at].items.length) {
            this.focusWeek(at, this.weekIndex[at] || 0);
            return;
          }
        if (dx < 0) void this.focusSidebarNode();
        return;
      }
      if (zone === "cell") {
        const cells = this.nodes("cell");
        const at = cells.indexOf(node);
        const col = at % 7;
        if (dy) {
          if (cells[at + dy * 7]) this.setCalendarFocus(cells[at + dy * 7]);
          else if (dy < 0) this.setCalendarFocus(this.nodes("nav")[0] || null);
        } else if (col + dx >= 0 && col + dx < 7) this.setCalendarFocus(cells[at + dx]);
        else if (dx < 0) void this.focusSidebarNode();
        else this.setCalendarFocus(this.nodes("panel")[0] || null);
        return;
      }
      if (zone === "panel") {
        if (dx < 0) this.focusCell(localDateKey(this.selectedDate));
        else if (dy) this.setCalendarFocus(this.nodes("panel")[index + dy] || null);
      }
    },

    handleCalendarClick(event) {
      const node = event.target?.closest?.(".focusable");
      if (!node || !this.container?.contains(node) || this.isSidebarNode(node)) return;
      if (this.calendarMenu && this.zoneOf(node) !== "menu") return;
      this.setCalendarFocus(node);
      this.activateCalendarNode(node);
    },

    activateCalendarNode(node) {
      const zone = this.zoneOf(node);
      if (!zone) {
        base.activateCalendarNode.call(this, node);
        return;
      }
      const { do: action, value, key, date } = node.dataset;
      if (zone === "menu") this.runMenu(Number(node.dataset.at));
      else if (action === "view") this.setCalendarView(value);
      else if (action === "filter") {
        this.calendarFilter = this.calendarFilter === value ? "" : value;
        this.railIndex = {};
        this.railRow = 0;
        this.weekIndex = [];
        this.modernChanged(() => {});
      } else if (action === "step") this.stepCalendar(Number(value));
      else if (action === "today") this.goToDate(this.today);
      else if (zone === "cell") {
        this.selectDay(date);
        const items = this.daysByDate.get(date)?.items || [];
        if (items.length === 1) this.chooseItem(items[0]);
        else if (items.length) this.setCalendarFocus(this.nodes("panel")[0] || null);
      } else if (key) this.chooseItem(this.calendarItemsByKey[key]);
    },

    setCalendarView(mode) {
      if (CALENDAR_VIEWS.indexOf(mode) === -1 || mode === this.viewMode) return;
      this.viewMode = mode;
      LocalStore.set(VIEW_KEY, mode);
      // The original's own setting (synced with the account) only has these two.
      if (mode !== "week") {
        LayoutPreferences.set({ calendarViewMode: mode });
        this.layoutPrefs = LayoutPreferences.get();
      }
      this.weekIndex = [];
      this.selectedMonth = this.monthKeyOf(this.selectedDate);
      this.autoFocusPending = false;
      this.pendingFocus = {
        kind: "modern",
        zone: "top",
        index: String(CALENDAR_VIEWS.indexOf(mode))
      };
      this.render();
    },

    stepCalendar(delta) {
      if (!this.canStep(delta)) return;
      const month = this.viewMode === "month";
      const start = month
        ? monthStartDate(this.selectedMonth)
        : weekStart(this.selectedDate, this.firstDayOfWeek);
      let date = month
        ? new Date(start.getFullYear(), start.getMonth() + delta, 1)
        : addLocalDays(start, 7 * delta);
      const span = month
        ? this.monthKeyOf(date) === this.monthKeyOf(this.today)
        : this.today >= date && this.today < addLocalDays(date, 7);
      if (span) date = this.today;
      this.goToDate(date, { zone: "nav", index: delta < 0 ? "0" : "1" });
    },

    goToDate(date, focus = null) {
      this.selectedDate = date;
      this.selectedMonth = this.monthKeyOf(date);
      this.weekIndex = [];
      this.pendingFocus = focus ? { kind: "modern", ...focus } : null;
      this.render();
    },

    // ---- opening ------------------------------------------------------------------

    chooseItem(item) {
      if (!item) return;
      const hit = this.calendarHits.get(calendarItemKey(item));
      if (item.kind !== "game" && isOnNow(item, hit, Date.now())) {
        this.calendarMenu = {
          item,
          options: [
            {
              label: tr("calendar_watch_on", [hit.name], "Watch on %1$s"),
              run: () => this.watchChannel(item, hit)
            },
            { label: tr("calendar_open_show", {}, "Open the show"), run: () => this.openItem(item) }
          ]
        };
        this.drawMenu();
        return;
      }
      this.openItem(item);
    },

    openItem(item) {
      this.lastEpisodeKey = calendarItemKey(item);
      this.selectedDate = item.date;
      if (item.kind === "game") void Router.navigate("sports", { openEventId: item.eventId });
      else this.openCalendarEpisode(this.lastEpisodeKey);
    },

    watchChannel(item, hit) {
      const source = LiveTvSources.getActive();
      const channel = LiveTvRepository.getLoaded(source?.id)?.channels.find(
        (entry) => entry.id === hit.channelId
      );
      const params =
        channel && LiveTvRepository.playbackParams(source, channel, { returnRoute: "calendar" });
      this.lastEpisodeKey = calendarItemKey(item);
      if (params) void Router.navigate("player", params);
      else this.openItem(item);
    },

    drawMenu() {
      this.closeMenuNode();
      const { item, options } = this.calendarMenu;
      const shell = this.container.querySelector(".mcal-shell");
      shell.insertAdjacentHTML(
        "beforeend",
        `<div class="mcal-menu"><div class="mui-veil"></div><div class="mui-drawer" role="dialog"><div class="mcal-menu-title mui-strong" dir="auto">${escapeHtml(item.name)}</div><div class="mcal-line">${escapeHtml(Markup.cardLine(item, null))}</div>${options
          .map(
            (option, index) =>
              `<button type="button" class="mcal-menu-item mui-focusable focusable" data-zone="menu" data-at="${index}">${escapeHtml(option.label)}</button>`
          )
          .join("")}</div></div>`
      );
      this.setCalendarFocus(this.nodes("menu")[0]);
    },

    closeMenuNode() {
      const node = this.container?.querySelector(".mcal-menu");
      node?.parentNode?.removeChild(node);
    },

    closeMenu() {
      const key = calendarItemKey(this.calendarMenu.item);
      this.calendarMenu = null;
      this.closeMenuNode();
      const last = this.lastContentFocus;
      if (!(last && this.setCalendarFocus(last)) && !this.focusItem(key)) this.focusContent();
    },

    runMenu(index) {
      const option = this.calendarMenu?.options[index];
      this.closeMenu();
      option?.run();
    },

    menuKey(event) {
      event?.preventDefault?.();
      const code = Number(event?.keyCode || 0);
      const nodes = this.nodes("menu");
      const at = Math.max(0, nodes.indexOf(this.getFocusedNode()));
      if (code === 13 && !event.repeat) this.runMenu(at);
      else if (code === 38 || code === 40)
        this.setCalendarFocus(nodes[at + (code === 40 ? 1 : -1)] || nodes[at]);
    }
  };
}

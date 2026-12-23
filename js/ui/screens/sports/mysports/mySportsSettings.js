import { pageIcon } from "./sportsPageIcons.js";
// Sports (Nuvio + IPTV): the Sports settings (Android SportsSettingsContent.kt),
// as a dialog from the gear on the Sports top bar. Everything in Brian's
// SportsSettings that means something on the TV app, saved in
// SportsRepository.settings() under his names (other parts of Sports read
// the same keys). OK turns a switch on or off; a choice steps with OK or ◀ ▶.

import { registerSports } from "../sportsExtensions.js";
import { escapeHtml } from "../../home/homeUtils.js";
import { clamp } from "../sportsParts.js";
import { REGIONS, deviceRegion } from "../../../../livetv/sports/sportsCatalog.js";
import { SportsRepository } from "../../../../livetv/sports/sportsRepository.js";
import { SportsFollows } from "../../../../livetv/sports/sportsFollows.js";
import {
  REMIND_CHOICES,
  SCORE_DELAY_CHOICES,
  remindLabel,
  scoreDelayLabel,
  sportsSetting
} from "../../../../livetv/sports/sportsFollowsModel.js";
import { ICON_GEAR, keepHost } from "./mySportsParts.js";
import { openArrange } from "./mySportsEditor.js";
import { openMySports } from "./mySportsPage.js";

const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
const KEEP_ABOVE = 120;

function regionName(code) {
  const found = REGIONS.find((r) => r[0] === code);
  return found ? found[1] : code;
}

const REGION_CHOICES = [""].concat(REGIONS.map((r) => r[0]));

function toggle(name, title, sub) {
  return { kind: "toggle", name, title, sub };
}

function choice(name, title, sub, choices, label) {
  return { kind: "choice", name, title, sub, choices, label };
}

// The rows, in Android's groups and words.
function rows(host) {
  const f = SportsFollows.get();
  const names = f.teams
    .map((t) => t.name)
    .concat(
      f.pins.length ? [`${f.pins.length} ${f.pins.length === 1 ? "league" : "leagues"}`] : []
    );
  return [
    { kind: "heading", title: "YOUR TEAMS" },
    {
      kind: "action",
      title: "Teams and Leagues I Follow",
      sub: names.length
        ? names.slice(0, 4).join(", ") + (names.length > 4 ? "…" : "")
        : "Nothing yet. Follow teams and leagues to see them on My Sports.",
      press: () => {
        host.closeDialog();
        openMySports(host, { editor: true });
      }
    },
    {
      kind: "action",
      title: "Arrange My Sports",
      sub: "The order of your teams' and leagues' rows on My Sports",
      press: () => {
        host.closeDialog();
        openArrange(host);
      }
    },
    choice(
      "region",
      "Your Region",
      "All Events shows your region's leagues, plus anything you follow",
      REGION_CHOICES,
      (code) => (code ? regionName(code) : `Same as this TV (${regionName(deviceRegion())})`)
    ),
    { kind: "heading", title: "WATCHING" },
    toggle(
      "hideScores",
      "Hide Scores",
      "For when you're watching on catch-up or later. Games show who's playing and when, but not the score"
    ),
    choice(
      "scoreDelaySeconds",
      "Score Delay",
      "IPTV runs behind the live game. Scores, game clocks, results and scoring alerts wait this long so they don't show before you see it",
      SCORE_DELAY_CHOICES,
      scoreDelayLabel
    ),
    toggle(
      "scoreOnInfoBar",
      "Score on the Info Bar",
      "Shows the live score on Live TV's info bar while you watch a game"
    ),
    toggle(
      "cornerCard",
      "Game Card on the Info Panel",
      "Shows the game's card in the top right corner when you press OK while watching. Off: only the small score on the info bar"
    ),
    toggle(
      "pinnedScores",
      "Pinned Scoreboards",
      "Pin up to 3 live games (from a game's page) and their scores stay in the top-left corner while you watch. Off: the pin button is hidden"
    ),
    toggle(
      "goalPopups",
      "Goal Pop-ups While Watching",
      "When the game you're watching full screen scores, a card shows the new score"
    ),
    toggle(
      "videoWindow",
      "Video Window in Sports",
      "Games play in a window on the Sports page while you browse. Off: games open full screen, and the page uses the whole width"
    ),
    toggle(
      "onlyOnMyChannels",
      "Only Games on My Channels",
      "Leaves out games none of your channels show. Games of teams you follow always show"
    ),
    toggle(
      "bestChannelFirst",
      "Best Channel First",
      "Sorts by resolution, then FPS. With checks on, working feeds come first."
    ),
    { kind: "heading", title: "REMINDERS" },
    toggle(
      "remindMyTeams",
      "Remind Me About My Teams",
      "A message before your teams play, with a button to watch. Games you set a reminder on are always reminded"
    ),
    choice("remindMinutes", "How Early", "When the reminder comes up", REMIND_CHOICES, remindLabel),
    toggle(
      "autoSwitch",
      "Switch to the Game Automatically",
      "When a reminder goes off, Nuvio switches to the game a minute before it starts (with 10 seconds to cancel). Only while Nuvio is open. Each game's own choice on its page comes first"
    ),
    toggle(
      "scoringAlerts",
      "Scoring Alerts for My Teams",
      "A small card in the corner when one of your teams scores, and the final score when the game ends, wherever you are in the app"
    ),
    { kind: "heading", title: "CHANNELS" },
    toggle(
      "includeHiddenGroups",
      "Include hidden groups",
      "Find channels for games in groups you’ve hidden from Live TV. Hidden channels are still excluded."
    ),
    {
      kind: "action",
      title: "Find Channels Again",
      sub: "Looks through your channels and guide for today's games now",
      press: () => {
        void SportsRepository.load({ force: true });
        void SportsRepository.loadPlaylist().catch(() => null);
        host.notice("Updating Sports…");
      }
    },
    { kind: "heading", title: "REPLAYS & HIGHLIGHTS" },
    toggle(
      "showHighlights",
      "Show Highlights",
      "A finished game's page lists highlights, recaps and big plays. Off: only replays of the whole game (and condensed games, if they're on)"
    ),
    toggle(
      "showCondensed",
      "Show Condensed Games",
      "A finished game's page lists condensed games: the whole game cut down to the action"
    )
  ];
}

function focusables(list) {
  return list.map((row, i) => (row.kind === "heading" ? -1 : i)).filter((i) => i >= 0);
}

function change(host, state, row, step) {
  const settings = host.settings();
  if (row.kind === "toggle") {
    SportsRepository.updateSettings({ [row.name]: !sportsSetting(settings, row.name) });
  } else if (row.kind === "choice") {
    const value = sportsSetting(settings, row.name);
    let at = row.choices.indexOf(value);
    if (at < 0) at = 0;
    const next = row.choices[(at + step + row.choices.length) % row.choices.length];
    SportsRepository.updateSettings({ [row.name]: next });
    if (row.name === "region") state.regionChanged = true;
  } else if (row.kind === "action") {
    row.press();
    return;
  }
  host.render();
}

export const SETTINGS_DIALOG = {
  render(host, state) {
    keepHost(host);
    const list = rows(host);
    const stops = focusables(list);
    state.index = clamp(state.index || 0, 0, stops.length - 1);
    const settings = host.settings();
    const top = state.top || 0;
    const html = list.map((row, i) => {
      if (row.kind === "heading")
        return `<div class="sports-dialog-heading">${escapeHtml(row.title)}</div>`;
      const pos = stops.indexOf(i);
      const focused = pos === state.index ? " focused" : "";
      let end = "";
      let on = false;
      if (row.kind === "toggle") {
        on = Boolean(sportsSetting(settings, row.name));
        end = `<span class="sports-follow-switch${on ? " is-on" : ""}" aria-label="${on ? "On" : "Off"}"></span>`;
      } else if (row.kind === "choice") {
        end = `<span class="mysports-setting-value">${pageIcon("left")} ${escapeHtml(row.label(sportsSetting(settings, row.name)))} ${pageIcon("right")}</span>`;
      } else end = `<span class="mysports-setting-value">${pageIcon("right")}</span>`;
      return `
        <div class="sports-dialog-row mysports-setting mui-focusable focusable${on ? " is-on" : ""}${focused}" data-zone="dialog" data-pos="${pos}">
          <span class="mysports-setting-text">
            <span class="mysports-setting-title">${escapeHtml(row.title)}</span>
            <span class="mysports-setting-sub">${escapeHtml(row.sub || "")}</span>
          </span>
          ${end}
        </div>`;
    });
    return `
      <div class="sports-dialog-title">Sports Settings</div>
      <div class="sports-dialog-sub">OK changes a setting  ·  Left or Right through a choice  ·  Back when you're done</div>
      <div class="sports-dialog-viewport"><div class="sports-dialog-list" style="-webkit-transform:translateY(${-top}px);transform:translateY(${-top}px)">${html.join("")}</div></div>
      <div class="mysports-dialog-foot-note">Scores, schedules, team logos and colors come from ESPN's free public feed.</div>`;
  },
  onKey(host, code, state) {
    const list = rows(host);
    const stops = focusables(list);
    const row = list[stops[state.index || 0]];
    if (code === KEY.UP || code === KEY.DOWN) {
      state.index = clamp((state.index || 0) + (code === KEY.UP ? -1 : 1), 0, stops.length - 1);
      host.render();
    } else if (code === KEY.ENTER) change(host, state, row, 1);
    else if ((code === KEY.LEFT || code === KEY.RIGHT) && row?.kind === "choice")
      change(host, state, row, code === KEY.LEFT ? -1 : 1);
    return true;
  },
  onClick(host, el, state) {
    state.index = Number(el.dataset.pos || 0);
    const list = rows(host);
    change(host, state, list[focusables(list)[state.index]], 1);
  },
  focus(host, state, root) {
    root?.classList?.add("mysports-dialog", "sports-gear-dialog", "is-wide");
    const target = root?.querySelector(`[data-zone="dialog"][data-pos="${state.index || 0}"]`);
    if (!target) return;
    host.mark(target);
    // The highlighted row stays in view, with a little of what's above it.
    const list = root.querySelector(".sports-dialog-list");
    const viewport = root.querySelector(".sports-dialog-viewport");
    if (!list || !viewport) return;
    let top = state.top || 0;
    const y = target.offsetTop;
    if (y - top < KEEP_ABOVE) top = Math.max(0, y - KEEP_ABOVE);
    else if (y + target.offsetHeight - top > viewport.clientHeight - 24)
      top = y + target.offsetHeight - viewport.clientHeight + 24;
    if (state.index === 0) top = 0;
    if (top !== (state.top || 0)) {
      state.top = top;
      list.style.webkitTransform = `translateY(${-top}px)`;
      list.style.transform = `translateY(${-top}px)`;
    }
  },
  onClose(host, state) {
    // A new region: its leagues for the days already open.
    if (state.regionChanged) void SportsRepository.load({ force: true });
  }
};

// The gear: last of the round buttons before Hide Scores.
registerSports("topButtons", {
  id: "sportsSettings",
  order: 1000,
  buttons(host) {
    keepHost(host);
    return [
      {
        key: "settings",
        label: "Sports Settings",
        icon: ICON_GEAR,
        press: () => host.openDialog(SETTINGS_DIALOG, {})
      }
    ];
  }
});

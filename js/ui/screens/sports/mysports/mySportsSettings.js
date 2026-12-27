import { pageIcon } from "./sportsPageIcons.js";
import { registerSports } from "../sportsExtensions.js";
import { escapeHtml } from "../../home/homeUtils.js";
import { CHANNEL_ORDER, REGION_DIALOG } from "../channels/channelDialogs.js";
import {
  channelRegionCode,
  regionName as channelRegionName
} from "../../../../livetv/sports/sportsChannelRegion.js";
import { preferredGroups } from "../../../../livetv/sports/sportsChannelSort.js";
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
const fixKeys = [
  "eventChannels",
  "teamChannels",
  "leagueChannels",
  "networkChannels",
  "leagueNetworkChannels"
];
const action = (title, sub, press, detail) => ({ kind: "action", title, sub, press, detail });
const changeDialog = (host, dialog, args) => {
  host.closeDialog();
  host.openDialog(dialog, args);
};
const groupNames = (host) =>
  Array.from(
    new Set(
      host.repo
        .sportsChannels()
        .channels.map((ch) => ch.group)
        .filter(Boolean)
    )
  );

function settingsMenu(title, items) {
  return {
    className: "mui-drawer sports-parity-drawer",
    render(host, d) {
      const start = Math.max(0, Math.min(d.index - 4, items.length - 12));
      return `<div class="sports-parity-title mui-strong">${escapeHtml(title)}</div>${items
        .slice(start, start + 12)
        .map(
          ([label], i) =>
            `<button type="button" class="sports-parity-row mui-focusable focusable" data-zone="dialog" data-pos="${start + i}"><span class="mui-ellipsis">${escapeHtml(label)}</span></button>`
        )
        .join("")}`;
    },
    focus(host, d, root) {
      d.root = root;
      host.mark(root.querySelector(`[data-pos="${d.index}"]`));
    },
    onKey(host, code, d) {
      if (code === KEY.ENTER) items[d.index]?.[1]();
      if (code === KEY.UP || code === KEY.DOWN) {
        d.index = clamp(d.index + (code === KEY.UP ? -1 : 1), 0, items.length - 1);
        if (d.root?.querySelector(`[data-pos="${d.index}"]`)) this.focus(host, d, d.root);
        else host.render();
      }
      return true;
    },
    onClick(host, el) {
      items[Number(el.dataset.pos)]?.[1]();
    }
  };
}

function linkEntries(settings) {
  return [].concat(
    ...fixKeys.map((field) => Object.keys(settings[field] || {}).map((key) => [field, key]))
  );
}

function showLinks(host) {
  const items = linkEntries(host.settings()).map(([field, key]) => [
    key,
    () => {
      const map = { ...host.settings()[field] };
      delete map[key];
      host.repo.updateSettings({ [field]: map });
      host.closeDialog();
      showLinks(host);
    }
  ]);
  changeDialog(
    host,
    settingsMenu("Your Channel Links", items.concat([["Done", () => host.closeDialog()]])),
    {}
  );
}

function regionName(code) {
  const found = REGIONS.find((r) => r[0] === code);
  return found ? found[1] : code;
}

const AUTOPLAY_MODES = ["OFF", "IMMEDIATE", "CHECK"];
const AUTOPLAY_COUNTS = [1, 2, 3, 4, 5];
export function gameAutoplay(settings) {
  return AUTOPLAY_MODES.includes(settings?.gameAutoplay) ? settings.gameAutoplay : "OFF";
}
export function gameAutoplayChecks(settings) {
  return AUTOPLAY_COUNTS.includes(settings?.gameAutoplayChecks) ? settings.gameAutoplayChecks : 3;
}

const REGION_CHOICES = [""].concat(REGIONS.map((r) => r[0]));

function toggle(name, title, sub) {
  return { kind: "toggle", name, title, sub };
}

function choice(name, title, sub, choices, label) {
  return { kind: "choice", name, title, sub, choices, label };
}

// The rows, in Android's groups and words.
export function sportsSettingsRows(host, f = SportsFollows.get()) {
  const names = f.teams
    .map((t) => t.name)
    .concat(
      f.pins.length ? [`${f.pins.length} ${f.pins.length === 1 ? "league" : "leagues"}`] : []
    );
  return [
    { kind: "heading", title: "Your Teams" },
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
      (code) => (code ? regionName(code) : `${regionName(deviceRegion())} (this TV)`)
    ),
    { kind: "heading", title: "Watching" },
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
    choice(
      "cardStyle",
      "Match Card Design",
      "The look of cards with two team crests",
      ["gradient", "split"],
      (v) => (v === "split" ? "Split" : "Gradient")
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
      "includeHiddenGroups",
      "Include Hidden Groups",
      "Find channels in hidden Live TV groups. Hidden channels are still excluded."
    ),
    toggle(
      "bestChannelFirst",
      "Best Channel First",
      "Sorts by resolution, then FPS. With checks on, working feeds come first."
    ),
    {
      ...choice(
        "gameAutoplay",
        "Game Autoplay",
        "What happens when you open a live game's page",
        AUTOPLAY_MODES,
        (v) => (v === "IMMEDIATE" ? "Play immediately" : v === "CHECK" ? "Check first" : "Off")
      ),
      read: gameAutoplay
    },
    ...(gameAutoplay(host.settings()) === "CHECK"
      ? [
          {
            ...choice(
              "gameAutoplayChecks",
              "Streams to Check",
              "How many streams to check before playing",
              AUTOPLAY_COUNTS,
              String
            ),
            read: gameAutoplayChecks
          }
        ]
      : []),
    { kind: "heading", title: "Reminders" },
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
    { kind: "heading", title: "Channels" },
    action("Channel Order", "Which playlist or add-on, quality and groups Sports tries first", () =>
      changeDialog(host, CHANNEL_ORDER, { groupNames: () => groupNames(host) })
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
    action(
      "Channels From",
      "Filter game channels by region or language",
      () =>
        changeDialog(host, REGION_DIALOG, {
          codes: host.repo.sportsChannels().channels.map(channelRegionCode),
          current: host.settings().channelRegion || "",
          onPick: (code) => {
            host.repo.updateSettings({ channelRegion: code });
            host.closeDialog();
            host.openDialog(SETTINGS_DIALOG, {});
          }
        }),
      host.settings().channelRegion
        ? channelRegionName(host.settings().channelRegion)
        : "All regions"
    ),
    action(
      "Preferred Channel Groups",
      "Put these groups first when Sports finds channels",
      () => changeDialog(host, CHANNEL_ORDER, { groupNames: () => groupNames(host) }),
      String(preferredGroups(host.settings()).length || "None")
    ),
    action(
      "Your Channel Links",
      "Channels you linked to games, teams, leagues or networks",
      () => showLinks(host),
      String(linkEntries(host.settings()).length || "None")
    ),
    action("Forget My Channel Fixes", "Go back to automatic matching", () =>
      changeDialog(
        host,
        settingsMenu("Forget My Channel Fixes", [
          ["Keep my fixes", () => host.closeDialog()],
          [
            "Forget fixes",
            () => {
              const reset = { blocked: [] };
              fixKeys.forEach((key) => {
                reset[key] = {};
              });
              host.repo.updateSettings(reset);
              host.closeDialog();
            }
          ]
        ]),
        {}
      )
    ),
    { kind: "heading", title: "Replays & Highlights" },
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

export function changeSportsSetting(host, state, row, step) {
  if (!row) return;
  const settings = host.settings();
  if (row.kind === "toggle")
    host.repo.updateSettings({ [row.name]: !sportsSetting(settings, row.name) });
  else if (row.kind === "choice") {
    const at = Math.max(
      0,
      row.choices.indexOf(row.read ? row.read(settings) : sportsSetting(settings, row.name))
    );
    host.repo.updateSettings({
      [row.name]: row.choices[(at + step + row.choices.length) % row.choices.length]
    });
    if (row.name === "region") state.regionChanged = true;
  } else if (row.kind === "action") {
    row.press();
    return;
  }
  host.render();
}

export const SETTINGS_DIALOG = {
  className: "mui-drawer sports-parity-drawer is-wide sports-parity-settings",
  render(host, state) {
    keepHost(host);
    const list = sportsSettingsRows(host);
    const stops = focusables(list);
    state.list = list;
    state.stops = stops;
    state.index = clamp(state.index || 0, 0, stops.length - 1);
    const settings = host.settings();
    const html = list.map((row, i) => {
      if (row.kind === "heading")
        return `<div class="sports-parity-settings-heading">${escapeHtml(row.title)}</div>`;
      const pos = stops.indexOf(i);
      const value = row.read ? row.read(settings) : sportsSetting(settings, row.name);
      let end;
      if (row.kind === "toggle")
        end = `<span class="sports-follow-switch${value ? " is-on" : ""}" aria-label="${value ? "On" : "Off"}"></span>`;
      else if (row.kind === "choice")
        end = `<span class="sports-parity-setting-value">${escapeHtml(row.label(value))} ${pageIcon("right")}</span>`;
      else
        end = `<span class="sports-parity-setting-value">${row.detail ? escapeHtml(row.detail) : ""} ${pageIcon("right")}</span>`;
      return `<button type="button" tabindex="-1" class="sports-parity-row sports-parity-setting mui-focusable focusable" data-zone="dialog" data-pos="${pos}"><span class="sports-parity-setting-text"><span>${escapeHtml(row.title)}</span><small>${escapeHtml(row.sub || "")}</small></span>${end}</button>`;
    });
    return `<div class="sports-parity-title mui-strong">Sports settings</div><div class="sports-parity-sub">Scores and schedules, and which of your channels show each game</div><div class="sports-parity-settings-list">${html.join("")}</div>`;
  },
  onKey(host, code, state) {
    const row = state.list[state.stops[state.index]];
    if (code === KEY.UP || code === KEY.DOWN) {
      state.index = clamp(state.index + (code === KEY.UP ? -1 : 1), 0, state.stops.length - 1);
      this.focus(host, state, state.root);
    } else if (code === KEY.ENTER) changeSportsSetting(host, state, row, 1);
    else if ((code === KEY.LEFT || code === KEY.RIGHT) && row?.kind === "choice")
      changeSportsSetting(host, state, row, code === KEY.LEFT ? -1 : 1);
    return true;
  },
  onClick(host, el, state) {
    state.index = Number(el.dataset.pos || 0);
    changeSportsSetting(host, state, state.list[state.stops[state.index]], 1);
  },
  focus(host, state, root) {
    state.root = root;
    const target = root?.querySelector(`[data-pos="${state.index}"]`);
    const list = root?.querySelector(".sports-parity-settings-list");
    if (!target || !list) return;
    host.mark(target);
    let top = state.top || 0;
    const y = target.offsetTop;
    if (y - top < 65) top = Math.max(0, y - 65);
    else if (y + target.offsetHeight - top > list.clientHeight - 12)
      top = y + target.offsetHeight - list.clientHeight + 12;
    list.scrollTop = state.top = state.index === 0 ? 0 : top;
  },
  onClose(host, state) {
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

import { LiveTvRepository } from "../../../../livetv/data/liveTvRepository.js";
// Sports (Nuvio + IPTV): YOUR CHANNELS on the game page (Android
// SportsScreen.kt watchOn, SportsProbeHost.kt): stream checks and their
// summary, your channel order, "Channels from", your own channel picks
// (Fix channel) and, after the game, Watch live channel.
//
// Plugs into the screen as "channelInfo" (sort, summary, card lines, faded
// broken cards, Sort channels and the region pill, Recheck) and
// "gameActions" (Watch live channel, Fix channel); see sportsExtensions.js.

import { listDialog } from "./channelDialogList.js";
import { escapeHtml } from "../../home/homeUtils.js";
import { registerSports } from "../sportsExtensions.js";
import { Router } from "../../../navigation/routerState.js";
import { SportsRepository } from "../../../../livetv/sports/sportsRepository.js";
import { LiveTvGuide } from "../../../../livetv/data/liveTvGuide.js";
import { sourceLabel } from "../../../../livetv/data/liveTvSources.js";
import { fetchText, normalizeServer } from "../../../../livetv/data/xtreamClient.js";
import {
  AHEAD_MS,
  groupCopies,
  isBanner,
  matchChannels,
  SPORTS_ADDON_SOURCE
} from "../../../../livetv/sports/sportsMatcher.js";
import {
  ProbeStatus,
  bestChannelKey,
  SportsProbeAccounts,
  SportsProbeCache,
  checkSummary,
  isProbeProblem,
  probeHistoryKey,
  probeStatusLine,
  sportsGameChannelRows,
  sportsRowQuality
} from "../../../../livetv/sports/sportsProbe.js";
import { createProbeEngine, readXtreamUsage } from "../../../../livetv/sports/sportsProbeEngine.js";
import { SportsProbeQueue } from "../../../../livetv/sports/sportsProbeQueue.js";
import {
  channelRegionCode,
  regionShortName,
  regionView
} from "../../../../livetv/sports/sportsChannelRegion.js";
import { channelSort } from "../../../../livetv/sports/sportsChannelSort.js";
import { AUTOPLAY_CHECK_MS, autoplayChoice } from "../../../../livetv/sports/sportsAutoplay.js";
import { lastWorkingChannel } from "../../../../livetv/sports/sportsWatch.js";
import {
  blockChange,
  channelIndex,
  flattenGroups,
  pickChange,
  pickKey,
  pickedMatches,
  withPicks
} from "../../../../livetv/sports/sportsPickedChannels.js";
import {
  CHANNEL_ORDER,
  FIX_CHANNEL,
  REGION_DIALOG,
  openEndedGameChannels
} from "./channelDialogs.js";

const HOUR = 3600000;
const PLAYBACK_GRACE_MS = 60000;
const FIND_WAIT_MS = 4000;

// ---- the page's state ---------------------------------------------------------------

let host = null;
const manual = new Set(); // games whose checks were asked for (Recheck)
const otherRegions = new Map(); // game id -> region choice the "+N from other regions" was opened for
const found = new Map(); // game id -> { matches, until } (Find Channels)
let autoplay = null; // { id, changed } while Game Autoplay checks a game's channels
let lastRoute = "";
let playbackEndedAt = 0;

function source() {
  return SportsRepository.source();
}

function playlist() {
  return SportsRepository.sportsChannels();
}

const idCache = { channels: null, ids: null };
function playlistIds() {
  const channels = playlist()?.channels || null;
  if (idCache.channels !== channels) {
    idCache.channels = channels;
    idCache.ids = new Set((channels || []).map((c) => c.id));
  }
  return idCache.ids;
}

// Notices when the player was open, so the account it used gets a moment.
function noticeRoute() {
  let route = "";
  try {
    route = Router.getCurrent ? String(Router.getCurrent() || "") : "";
  } catch (_) {
    route = "";
  }
  if (lastRoute === "player" && route !== "player") playbackEndedAt = Date.now();
  lastRoute = route;
  return route;
}

// Something is playing, or the game page isn't showing: no checks.
function busy() {
  const route = noticeRoute();
  if (!host || host.isLeaving() || route !== "sports") return true;
  if (autoplay) return autoplay.id !== queue.event;
  const ev = host.gameEvent();
  return !ev || ev.id !== queue.event;
}

const cache = new SportsProbeCache();
const engine = createProbeEngine();
const accounts = new SportsProbeAccounts({
  readUsage: (src) => readXtreamUsage(src, fetchText, normalizeServer),
  onUsageChanged: () => queue.refresh()
});

// The links and headers the player would use (LiveTvRepository.playbackParams).
function targetFor(channel) {
  const params = SportsRepository.playbackParams(channel);
  if (!params) return { candidates: [] };
  return {
    candidates: (params.streamCandidates || []).map((c) => ({
      url: c.url,
      headers: c.behaviorHints?.proxyHeaders?.request || {}
    }))
  };
}

// Just back from the player on a one-connection account: ask the provider
// whether our old connection has gone before opening another.
function accountHold(channel) {
  const src = SportsRepository.sourceFor(channel);
  if (!src || src.type !== "xtream" || !playbackEndedAt) return null;
  if (Date.now() - playbackEndedAt > PLAYBACK_GRACE_MS) return null;
  const max = LiveTvRepository.getLoaded(src.id)?.account?.maxConnections;
  if (max && max > 1) return null;
  // Our stream has closed, so the provider's count is the whole story
  // (Android counts its own preview once; there's none here).
  return accounts.holdReason(src, { id: `${src.id}:closed` });
}

const queue = new SportsProbeQueue({
  engine: { check: (channel, options) => engine.check(targetFor(channel), options) },
  canCheck: (channel) =>
    channel.sourceId === SPORTS_ADDON_SOURCE ||
    Boolean(SportsRepository.sourceFor(channel) && playlistIds().has(channel.id)),
  busy,
  epoch: () => {
    const data = playlist();
    return `${data.version}`;
  },
  cache,
  historyKey: (channel) => {
    const src = SportsRepository.sourceFor(channel) || {};
    return probeHistoryKey([
      src.id,
      channel.id,
      channel.streamId,
      channel.url,
      src.type === "xtream" ? `${normalizeServer(src.server)}|${src.username}` : "",
      src.userAgent
    ]);
  },
  accountHoldReason: accountHold,
  onChange: () => {
    if (autoplay) autoplay.changed();
    if (host && !host.isLeaving() && host.gameEvent()?.id === queue.event) host.patchGame?.();
  }
});

// ---- the game's channels ------------------------------------------------------------

function settingsOf(h) {
  return h.settings() || {};
}

function showChecks(ev, settings) {
  return Boolean(settings.autoCheckChannels) || manual.has(ev.id);
}

function foundFor(ev, now) {
  const entry = found.get(ev.id);
  if (!entry) return [];
  if (entry.until < now) {
    found.delete(ev.id);
    return [];
  }
  return entry.matches;
}

// The game's matches with your picks, Find Channels' finds and "Not this
// channel" applied (the matcher's order: your picks first).
function gameMatches(groups, ev, h) {
  const settings = settingsOf(h);
  const data = playlist();
  const src = source();
  const base = flattenGroups(groups);
  if (!data.channels.length) return base;
  const index = channelIndex(data.channels, src?.id);
  const extra = pickedMatches(ev, index, settings).concat(foundFor(ev, h.now()));
  return withPicks(base, extra, ev, settings);
}

// Everything the page shows about the game's channels, worked out once per change.
const memo = { key: "", value: null };

function view(groups, ev, h) {
  const settings = settingsOf(h);
  const key = [
    ev.id,
    flattenGroups(groups)
      .map((m) => `${m.channel.id}:${m.score}`)
      .join(","),
    queue.lastSignature,
    JSON.stringify(settings),
    manual.has(ev.id),
    otherRegions.get(ev.id) || "",
    playlist().version,
    found.has(ev.id)
  ].join("|");
  if (memo.key === key && memo.value) return memo.value;
  const matches = gameMatches(groups, ev, h);
  const choice = String(settings.channelRegion || "");
  const region = regionView(
    matches,
    choice,
    otherRegions.get(ev.id) === choice,
    (list) => groupCopies(list).length
  );
  const sort = channelSort(settings);
  const shownRows = sort.enabled ? region.shown.map((m) => [m]) : groupCopies(region.shown);
  const checks = showChecks(ev, settings);
  const bestFirst = settings.bestChannelFirst !== false;
  let rows = sportsGameChannelRows(shownRows, queue.results, checks, bestFirst, sort);
  // Your own picks stay at the top whatever the checks found.
  rows = rows.filter((r) => r[0].score >= 150).concat(rows.filter((r) => r[0].score < 150));
  const best = bestChannelKey(
    rows.map((group) => group[0]),
    queue.results,
    checks
  );
  rows = rows.map((group) =>
    group.map((m) => ({
      ...m,
      best: m.channel.id === best,
      quality: sportsRowQuality(m, checks ? queue.results.get(m.channel.id) : null)
    }))
  );
  const probeChannels = [];
  const seen = new Set();
  shownRows.forEach((group) =>
    group.forEach((m) => {
      if (!seen.has(m.channel.id)) {
        seen.add(m.channel.id);
        probeChannels.push(m.channel);
      }
    })
  );
  const value = {
    matches,
    region,
    choice,
    rows,
    probeChannels,
    checks,
    regionCodes: matches.map((m) => channelRegionCode(m.channel))
  };
  memo.key = key;
  memo.value = value;
  return value;
}

// Opens (or keeps) the checks for the game on screen.
function track(ev, h, v) {
  host = h;
  noticeRoute();
  if (autoplay) return;
  if (!ev || ev.state === "POST") {
    if (queue.event && (!ev || queue.event === ev.id)) queue.close(queue.event);
    return;
  }
  if (queue.event && queue.event !== ev.id) manual.delete(queue.event);
  queue.open(ev.id, v.probeChannels, Boolean(settingsOf(h).autoCheckChannels));
}

function viewFor(ev, h) {
  return view(h.channelGroups(ev), ev, h);
}

// ---- Find Channels (SportsRepository.findChannelsForGame) -----------------------------

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findChannels(ev, h) {
  let data = playlist();
  if (!data.channels.length) {
    await SportsRepository.loadPlaylist();
    data = playlist();
  }
  if (!data?.channels?.length) return 0;
  // Ask the guide for the channels that might show it, and give it a moment.
  SportsRepository.checkGuide(ev);
  await wait(FIND_WAIT_MS);
  const now = Date.now();
  // A game further off than the usual search window is looked for as if it were near.
  const at = ev.startMs > now + AHEAD_MS ? ev.startMs - AHEAD_MS + HOUR : now;
  const result = matchChannels({
    events: h.events(),
    channels: data.channels,
    programmesFor: (channel) => LiveTvGuide.programmesFor(channel),
    settings: settingsOf(h),
    now: at
  });
  const list = result.get(ev.id) || [];
  if (list.length)
    found.set(ev.id, {
      matches: list,
      until: Math.max(now, ev.endMs || ev.startMs || 0) + 8 * HOUR
    });
  else found.delete(ev.id);
  memo.key = "";
  h.render();
  return list.length;
}

// ---- Game Autoplay ------------------------------------------------------------------

const checked = (result) =>
  Boolean(
    result &&
    result.status !== ProbeStatus.QUEUED &&
    result.status !== ProbeStatus.CHECKING &&
    !result.waitingForAccount
  );

function checkForAutoplay(ev, channels, ms) {
  return new Promise((resolve) => {
    const finish = () => {
      if (!autoplay || autoplay.finish !== finish) return;
      clearTimeout(timer);
      const results = new Map(queue.results);
      autoplay = null;
      queue.close(ev.id);
      resolve(results);
    };
    const timer = setTimeout(finish, ms);
    autoplay = {
      id: ev.id,
      finish,
      changed() {
        if (queue.event === ev.id && channels.every((c) => checked(queue.results.get(c.id))))
          setTimeout(finish, 0);
      }
    };
    if (queue.event) queue.close(queue.event);
    queue.open(ev.id, channels, true, AUTOPLAY_CHECK_MS);
    autoplay.changed();
  });
}

/** Back was pressed, or the page is closing. */
export function cancelAutoplay() {
  if (autoplay) autoplay.finish();
}

/** The channel OK on this live game should start, or null: open its page. */
export async function autoplayChannel(ev, h, { mode, limit, mayPlay, onStep, stopped }) {
  host = h;
  let matches = viewFor(ev, h).matches;
  if (!matches.length) {
    onStep("Finding channels… Press Back to cancel.");
    await Promise.race([findChannels(ev, h), wait(6000)]);
    if (stopped()) return null;
    matches = viewFor(ev, h).matches;
  }
  if (mode === "CHECK") onStep("Checking streams… Press Back to cancel.");
  const picked = await autoplayChoice({
    matches,
    previousId: lastWorkingChannel(ev.id),
    mode,
    limit,
    sort: channelSort(settingsOf(h)),
    mayPlay,
    check: (channels, ms) => checkForAutoplay(ev, channels, ms)
  });
  return picked ? picked.channel : null;
}

// ---- what the dialogs need ------------------------------------------------------------

const dialogContext = {
  matches(ev) {
    if (!host) return [];
    return viewFor(ev, host).matches;
  },
  pickerChannels() {
    return (playlist()?.channels || []).filter((c) => !isBanner(c.name));
  },
  channelDetail(channel) {
    return [sourceLabel(SportsRepository.sourceFor(channel)), channel.group]
      .filter(Boolean)
      .join(" · ");
  },
  mayPlay(channel) {
    return Boolean(SportsRepository.sourceFor(channel) && playlistIds().has(channel.id));
  },
  pick(ev, channel, options) {
    const settings = SportsRepository.settings();
    SportsRepository.updateSettings(
      pickChange(
        settings,
        ev,
        pickKey(SportsRepository.sourceFor(channel)?.id, channel),
        channel.id,
        options
      )
    );
    memo.key = "";
  },
  block(ev, channel) {
    const settings = SportsRepository.settings();
    SportsRepository.updateSettings(
      blockChange(
        settings,
        ev,
        pickKey(SportsRepository.sourceFor(channel)?.id, channel),
        channel.id
      )
    );
    const entry = found.get(ev.id);
    if (entry) entry.matches = entry.matches.filter((m) => m.channel.id !== channel.id);
    memo.key = "";
  },
  find(ev) {
    return findChannels(ev, host);
  }
};

function groupNames() {
  const seen = new Set();
  const out = [];
  (playlist()?.channels || []).forEach((c) => {
    const name = String(c.group || "").trim();
    const key = name.toLowerCase().replace(/\s+/g, " ");
    if (name && !seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  });
  return out.sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1));
}

// ---- the plug-ins -------------------------------------------------------------------

registerSports("channelInfo", {
  id: "channels",
  order: 10,

  sort(groups, ev, h) {
    const v = view(groups, ev, h);
    track(ev, h, v);
    return v.rows;
  },

  summary(ev, h) {
    const v = viewFor(ev, h);
    const settings = settingsOf(h);
    if (v.checks && v.rows.length && ev.state !== "POST") {
      if (manual.has(ev.id) && queue.blockedByPlayback)
        return { text: "Checks paused during playback or recording", tone: "dim" };
      const keys = manual.has(ev.id)
        ? v.probeChannels.map((c) => c.id)
        : v.rows.map((r) => r[0].channel.id);
      const line = checkSummary(
        keys.map((k) => queue.results.get(k) || null),
        h.now()
      );
      if (line) return line;
    }
    // None of them from the chosen region: all of them, with a line saying so.
    if (v.region.noneInRegion)
      return {
        text: `None of your ${regionShortName(String(settings.channelRegion || ""))} channels list this game, so here are all of them.`,
        tone: "dim"
      };
    if (SportsRepository.isMatching() && !v.rows.length)
      return { text: "Looking through your channels…", tone: "dim" };
    return null;
  },

  cardLine(m, ev, h) {
    if (!showChecks(ev, settingsOf(h))) return null;
    const result = queue.results.get(m.channel.id);
    if (!isProbeProblem(result)) return null;
    return probeStatusLine(result, h.now());
  },

  cardDim(m, ev, h) {
    if (!showChecks(ev, settingsOf(h))) return false;
    return queue.results.get(m.channel.id)?.status === ProbeStatus.UNAVAILABLE;
  },

  recheck(ev, h) {
    const v = viewFor(ev, h);
    track(ev, h, v);
    if (queue.recheck(ev.id)) {
      manual.add(ev.id);
      memo.key = "";
      h.patchGame?.();
    } else h.notice("No channels are ready to check.");
  }
});

// Android EndedGameChannelsDialog. The replays feature already puts a
// "Watch live channel" button on a finished game, so this one isn't a button
// of its own: that button can open this picker (the game's matched channels
// first, then search) instead.
export function openWatchLiveChannel(h, ev) {
  host = h;
  openEndedGameChannels(h, ev, dialogContext);
}

registerSports("gameActions", {
  id: "fixChannel",
  // Android: the last button.
  order: 1000,
  buttons(ev, h) {
    return [
      {
        key: "fixChannel",
        label: "Fix channel",
        press: () => {
          host = h;
          h.openDialog(FIX_CHANNEL, { ev, ctx: dialogContext });
        }
      }
    ];
  }
});

// For a render check without a playlist (see the report): the page's state.
export const SportsChannelsDebug = { queue, cache, found, manual, view: viewFor };

const CHANNEL_MENU = listDialog({
  drawer: "narrow",
  head(h, state) {
    return `<div class="sports-chan-title mui-strong">${escapeHtml(state.args.title)}</div><div class="sports-chan-sub">${escapeHtml(state.args.subtitle)}</div>`;
  },
  rows(h, state) {
    return state.args.options.map((option) => ({ key: option.key, cells: [option] }));
  }
});

export function openChannelOptions(screen, ev, channel) {
  const h = screen.host;
  const defs = screen.gameGroups(ev);
  const options = [];
  if (channel) {
    options.push({
      key: "play",
      label: "Watch channel",
      press: () => {
        h.closeDialog();
        screen.watchChannel(channel, ev);
      }
    });
    options.push({
      key: "full",
      label: "Full screen",
      press: () => {
        h.closeDialog();
        screen.fullScreen(channel);
      }
    });
    options.push({
      key: "fix",
      label: "Fix channel",
      press: () => h.openDialog(FIX_CHANNEL, { ev, ctx: dialogContext })
    });
  } else {
    const settings = settingsOf(h);
    const v = viewFor(ev, h);
    if (playlist().channels.length)
      options.push({
        key: "sort",
        label: "Channel order",
        press: () => h.openDialog(CHANNEL_ORDER, { groupNames })
      });
    options.push({
      key: "recheck",
      label: "Recheck",
      detail: defs.length ? "" : "No channels are ready to check.",
      press: () => {
        h.closeDialog();
        screen.recheck(ev);
      }
    });
    if (v.matches.length && (v.choice || new Set(v.regionCodes).size > 1))
      options.push({
        key: "region",
        label: "Channels from",
        detail: regionShortName(v.choice),
        press: () =>
          h.openDialog(REGION_DIALOG, {
            codes: v.regionCodes,
            current: v.choice,
            onPick: (code) => {
              h.closeDialog();
              SportsRepository.updateSettings({ channelRegion: code });
            }
          })
      });
    if (v.choice && !v.region.noneInRegion && v.region.elsewhere > 0) {
      const open = otherRegions.get(ev.id) === v.choice;
      options.push({
        key: "otherRegions",
        label: open
          ? `Only ${regionShortName(settings.channelRegion)} channels`
          : `+ ${v.region.elsewhere} from other regions`,
        press: () => {
          if (open) otherRegions.delete(ev.id);
          else otherRegions.set(ev.id, v.choice);
          memo.key = "";
          h.closeDialog();
        }
      });
    }
    if (defs.length)
      options.push({
        key: "watch",
        label: "Watch best match",
        press: () => {
          h.closeDialog();
          screen.watchBest(ev);
        }
      });
  }
  screen.openDialog(CHANNEL_MENU, {
    title: channel?.name || "Channels for this game",
    subtitle: channel
      ? SportsRepository.sourceFor(channel)?.name || ""
      : "Put them in your order, or check them again",
    options
  });
}

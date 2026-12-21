// Live TV (fork): the player's sleep timer (Android LiveTvGearPanel "Sleep timer").
import test from "node:test";
import assert from "node:assert/strict";

globalThis.localStorage = globalThis.localStorage || {
  getItem: () => null,
  setItem() {},
  removeItem() {}
};

const {
  SLEEP_TIMER_MINUTES,
  PlayerSleepTimerMethods,
  attachSleepTimerScreen,
  detachSleepTimerScreen,
  getSleepTimerMinutes,
  getSleepTimerRemainingMs,
  nextSleepTimerMinutes,
  setSleepTimer,
  sleepTimerChoiceLabel,
  sleepTimerMinutesLeft
} = await import("./playerSleepTimer.js");
const { createPlayerScreenMethods28 } =
  await import("./playerScreenMethods-28-unbind-video-events.js");
const { createPlayerScreenMethods68 } = await import("./playerScreenMethods-68-load-subtitles.js");

test("OK cycles Android's choices: Off, 15, 30, 45 minutes, 1, 1.5, 2 hours, Off", () => {
  assert.deepEqual(SLEEP_TIMER_MINUTES, [15, 30, 45, 60, 90, 120]);
  const seen = [];
  let minutes = null;
  for (let i = 0; i < 7; i += 1) {
    minutes = nextSleepTimerMinutes(minutes);
    seen.push(minutes);
  }
  assert.deepEqual(seen, [15, 30, 45, 60, 90, 120, null]);
  assert.equal(nextSleepTimerMinutes(7), null, "an unknown value switches it off");
  assert.deepEqual(SLEEP_TIMER_MINUTES.map(sleepTimerChoiceLabel), [
    "15 minutes",
    "30 minutes",
    "45 minutes",
    "1 hour",
    "1.5 hours",
    "2 hours"
  ]);
});

test("remaining time counts down and rounds up to whole minutes", () => {
  setSleepTimer(30, 1_000);
  assert.equal(getSleepTimerMinutes(), 30);
  assert.equal(getSleepTimerRemainingMs(1_000), 30 * 60_000);
  assert.equal(sleepTimerMinutesLeft(getSleepTimerRemainingMs(1_000 + 60_001)), 29);
  assert.equal(sleepTimerMinutesLeft(getSleepTimerRemainingMs(1_000 + 29 * 60_000 + 1)), 1);
  setSleepTimer(null);
  assert.equal(getSleepTimerMinutes(), null);
  assert.equal(getSleepTimerRemainingMs(), 0);
  assert.equal(sleepTimerMinutesLeft(0), 0);
});

test("when it runs out the attached player closes the way Back does", async () => {
  let closed = 0;
  const screen = {
    ...PlayerSleepTimerMethods,
    navigateBackToStreamScreen() {
      closed += 1;
      return true;
    }
  };
  attachSleepTimerScreen(screen);
  setSleepTimer(1 / 60_000); // 1 ms
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(closed, 1);
  assert.equal(getSleepTimerMinutes(), null, "it switches itself off");

  // A player that has gone (back on the guide) is not touched.
  detachSleepTimerScreen(screen);
  setSleepTimer(1 / 60_000);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(closed, 1);
});

test("More shows Sleep timer before Stream info; OK cycles it with a toast", () => {
  const toasts = [];
  const s = {
    ...createPlayerScreenMethods28(),
    ...createPlayerScreenMethods68(),
    ...PlayerSleepTimerMethods,
    aspectModes: [{ id: "ORIGINAL" }],
    getPlaybackControlPaused: () => false,
    getPlayerUiState: () => ({}),
    resolveNextEpisodeInfo: () => null,
    hasSubtitleTracksAvailable: () => false,
    hasAudioTracksAvailable: () => false,
    getPlaybackSpeed: () => 1,
    getPlaybackSpeedOptions: () => [1],
    showAspectToast: (label) => toasts.push(label),
    renderControlButtons() {}
  };
  setSleepTimer(null);
  s.performControlAction("more");
  const actions = s.getControlDefinitions().map((c) => c.action);
  assert.deepEqual(actions.slice(-3), ["sleepTimer", "streamInfo", "backFromMore"]);
  assert.equal(actions[s.controlFocusIndex], "sleepTimer", "webOS: More lands on Sleep timer");
  const off = s.getControlDefinitions().find((c) => c.action === "sleepTimer");
  assert.equal(off.icon, "assets/icons/ic_player_sleep_timer.svg");
  assert.equal(off.label, undefined);

  s.performControlAction("sleepTimer");
  assert.equal(getSleepTimerMinutes(), 15);
  assert.equal(toasts.at(-1), "Sleep timer: 15 minutes");
  const on = s.getControlDefinitions().find((c) => c.action === "sleepTimer");
  assert.equal(on.label, "15m", "the button shows the minutes left");
  assert.equal(on.icon, undefined);

  for (let i = 0; i < 6; i += 1) s.performControlAction("sleepTimer");
  assert.equal(getSleepTimerMinutes(), null);
  assert.equal(toasts.at(-1), "Sleep timer off");
});

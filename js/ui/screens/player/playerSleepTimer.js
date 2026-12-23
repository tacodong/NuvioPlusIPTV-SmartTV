// Live TV (fork): the sleep timer from the Android app's full-screen gear
// (LiveTvGearPanel "Sleep timer"). It stops playback after 15 minutes to two
// hours, for channels and on-demand titles alike, and like Android it lives
// outside the player screen: it keeps counting while the app is open (a
// channel change remounts the player), and when it fires the player closes the
// way Back does. Nothing plays outside the player here, so a timer that runs
// out elsewhere just switches off.
//
// Android lists the times on a page; this player's More row cycles them on OK,
// like its Aspect Ratio button: Off, 15, 30, 45 minutes, 1 hour, 1.5, 2 hours,
// Off. Pure JavaScript, so it works the same on webOS and Tizen.

import { Router } from "../../navigation/routerState.js";
import { t } from "./playerScreenHelpers-02-language-code-aliases.js";

export const SLEEP_TIMER_MINUTES = Object.freeze([15, 30, 45, 60, 90, 120]);

const state = {
  sleepAtMs: null,
  minutes: null,
  timer: null,
  screen: null
};

function clearTimer() {
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
}

function fire() {
  state.timer = null;
  state.sleepAtMs = null;
  state.minutes = null;
  const screen = state.screen;
  if (screen && typeof screen.onSleepTimerFired === "function") {
    try {
      screen.onSleepTimerFired();
    } catch (error) {
      console.warn("[sleep timer] stopping playback failed", error);
    }
  }
}

/** Minutes the next press selects after `minutes` (null = Off). */
export function nextSleepTimerMinutes(minutes) {
  if (minutes == null) return SLEEP_TIMER_MINUTES[0];
  const index = SLEEP_TIMER_MINUTES.indexOf(Number(minutes));
  if (index < 0 || index >= SLEEP_TIMER_MINUTES.length - 1) return null;
  return SLEEP_TIMER_MINUTES[index + 1];
}

/** Starts the timer for `minutes`, or switches it off with null. */
export function setSleepTimer(minutes, now = Date.now()) {
  clearTimer();
  const value = Number(minutes);
  if (minutes == null || !Number.isFinite(value) || value <= 0) {
    state.sleepAtMs = null;
    state.minutes = null;
    return null;
  }
  state.minutes = value;
  state.sleepAtMs = now + value * 60_000;
  state.timer = setTimeout(fire, Math.max(0, state.sleepAtMs - now));
  return state.sleepAtMs;
}

export function getSleepTimerMinutes() {
  return state.minutes;
}

/** Milliseconds until the timer stops playback; 0 when it is off. */
export function getSleepTimerRemainingMs(now = Date.now()) {
  return state.sleepAtMs == null ? 0 : Math.max(0, state.sleepAtMs - now);
}

/** Whole minutes left, rounded up like Android's "Sleep 12m". */
export function sleepTimerMinutesLeft(remainingMs) {
  const ms = Number(remainingMs);
  return Number.isFinite(ms) && ms > 0 ? Math.ceil(ms / 60_000) : 0;
}

/** "15 minutes", "1 hour", "1.5 hours": Android's names for the choices. */
export function sleepTimerChoiceLabel(minutes) {
  const value = Number(minutes);
  if (value < 60) return `${value} minutes`;
  if (value === 60) return "1 hour";
  return `${String(value / 60)} hours`;
}

/** The player screen that closes when the timer fires (one at a time). */
export function attachSleepTimerScreen(screen) {
  state.screen = screen || null;
}

export function detachSleepTimerScreen(screen) {
  if (state.screen === screen) state.screen = null;
}

/** Methods mixed into the player screen. */
export const PlayerSleepTimerMethods = {
  detachSleepTimer() {
    detachSleepTimerScreen(this);
  },
  getSleepTimerControl() {
    const minutesLeft = sleepTimerMinutesLeft(getSleepTimerRemainingMs());
    return {
      action: "sleepTimer",
      ...(minutesLeft
        ? { label: `${minutesLeft}m` }
        : { icon: "assets/icons/ic_player_sleep_timer.svg", useMask: true }),
      title: t("player_sleep_timer", {}, "Sleep timer")
    };
  },
  cycleSleepTimer() {
    const minutes = nextSleepTimerMinutes(getSleepTimerMinutes());
    setSleepTimer(minutes);
    this.showAspectToast?.(
      minutes == null
        ? t("player_sleep_timer_off", {}, "Sleep timer off")
        : t("player_sleep_timer_set", { time: sleepTimerChoiceLabel(minutes) }, "Sleep timer: %1$s")
    );
    this.renderControlButtons?.();
  },
  onSleepTimerFired() {
    // Android: playback stops and full screen closes.
    if (!this.navigateBackToStreamScreen?.()) {
      Router.back();
    }
  }
};

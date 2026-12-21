// Temporary Live TV test screen for phase-1 step 1 (docs/iptv/probe.md).
// It runs the hardware tests and shows the results; it is replaced by the
// real Live TV screen later.

import { Platform } from "../../../platform/index.js";
import { Router } from "../../navigation/routerState.js";
import { ScreenUtils } from "../../navigation/screen.js";
import { focusWithoutScroll } from "../../navigation/focusWithoutScroll.js";
import { AuthManager } from "../../../core/auth/authManager.js";
import {
  buildLivePlaybackParams,
  loadProbeConfig,
  runCloudTest,
  runGuideTest,
  runProviderTests
} from "../../../livetv/probe/liveTvProbeRunner.js";

const MAX_LINES = 40;

const ACTIONS = [
  { key: "provider", label: "1. Reach the provider" },
  { key: "play-ts", label: "2a. Play a live channel (.ts)" },
  { key: "play-m3u8", label: "2b. Play a live channel (.m3u8)" },
  { key: "guide", label: "3. Read the full guide" },
  { key: "cloud", label: "4. Read the Live TV cloud setup" },
  { key: "clear", label: "Clear results" },
  { key: "back", label: "Back" }
];

// Kept across visits so results survive a trip to the player.
const probeState = {
  lines: [],
  config: null,
  configError: null,
  firstStreamId: null,
  running: null
};

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function platformLabel() {
  if (Platform.isTizen()) return "Samsung Tizen";
  if (Platform.isWebOS()) return "LG webOS";
  return "Browser";
}

export const LiveTvProbeScreen = {
  container: null,
  focusIndex: 0,

  async mount() {
    this.container = document.getElementById("liveTvProbe");
    ScreenUtils.show(this.container);
    if (!this.handleClickBound) {
      this.handleClickBound = this.handleClick.bind(this);
      this.container.addEventListener("click", this.handleClickBound);
    }
    if (!probeState.config && !probeState.configError) {
      const loaded = await loadProbeConfig();
      probeState.config = loaded.config;
      probeState.configError = loaded.error;
    }
    this.render();
  },

  cleanup() {
    if (this.container && this.handleClickBound) {
      this.container.removeEventListener("click", this.handleClickBound);
    }
    this.handleClickBound = null;
    ScreenUtils.hide(this.container);
  },

  addLine(line) {
    const stamp = new Date().toTimeString().slice(0, 8);
    probeState.lines.push({ ...line, stamp });
    if (probeState.lines.length > MAX_LINES) {
      probeState.lines.splice(0, probeState.lines.length - MAX_LINES);
    }
    console.info(
      `[LiveTvProbe] ${platformLabel()} | ${line.label}: ${line.ok ? "OK" : "FAIL"} | ${line.detail}`
    );
    if (Router.getCurrent() === "liveTvProbe") {
      this.render();
    }
  },

  render() {
    if (!this.container) return;
    const status = probeState.config
      ? "Probe settings loaded."
      : `Probe settings missing: ${probeState.configError || "unknown"}. Tests 1–3 need them.`;
    const lines = probeState.lines.length
      ? probeState.lines
          .slice()
          .reverse()
          .map(
            (line) =>
              `<div class="livetv-probe-line ${line.ok ? "is-ok" : "is-fail"}">` +
              `<span class="livetv-probe-stamp">${escapeHtml(line.stamp)}</span> ` +
              `<strong>${escapeHtml(line.ok ? "OK" : "FAIL")}</strong> ` +
              `${escapeHtml(line.label)}: ${escapeHtml(line.detail)}</div>`
          )
          .join("")
      : `<div class="livetv-probe-empty">No results yet. Run the tests in order.</div>`;
    this.container.innerHTML = `
      <div class="livetv-probe-shell">
        <header class="livetv-probe-header">
          <h1>Live TV test</h1>
          <p>${escapeHtml(platformLabel())} · ${escapeHtml(navigator.userAgent || "")}</p>
          <p>${escapeHtml(status)}${probeState.running ? ` Running: ${escapeHtml(probeState.running)}…` : ""}</p>
        </header>
        <div class="livetv-probe-body">
          <nav class="livetv-probe-actions">
            ${ACTIONS.map(
              (action, index) =>
                `<button class="livetv-probe-action focusable" data-index="${index}" data-action="${action.key}">${escapeHtml(action.label)}</button>`
            ).join("")}
          </nav>
          <section class="livetv-probe-results">${lines}</section>
        </div>
      </div>
    `;
    ScreenUtils.indexFocusables(this.container);
    this.applyFocus();
  },

  applyFocus() {
    const buttons = this.container?.querySelectorAll?.(".livetv-probe-action") || [];
    buttons.forEach((node) => node.classList.remove("focused"));
    const target = buttons[this.focusIndex] || buttons[0];
    if (target) {
      target.classList.add("focused");
      focusWithoutScroll(target);
    }
  },

  async runAction(key) {
    if (key === "back") {
      await Router.back();
      return;
    }
    if (key === "clear") {
      probeState.lines = [];
      this.render();
      return;
    }
    if (probeState.running) {
      return;
    }
    const report = (line) => this.addLine(line);
    const config = probeState.config;
    if (key === "play-ts" || key === "play-m3u8") {
      const extension = key === "play-ts" ? "ts" : "m3u8";
      const streamId = config?.liveStreamId || probeState.firstStreamId;
      const params =
        config && streamId ? buildLivePlaybackParams(config, streamId, extension) : null;
      if (!params) {
        report({
          test: "playback",
          label: `Play .${extension}`,
          ok: false,
          detail: "Needs an Xtream login, and run test 1 first (or set liveStreamId)"
        });
        return;
      }
      report({
        test: "playback",
        label: `Play .${extension}`,
        ok: true,
        detail: `opening channel ${streamId}; note whether picture and sound start`
      });
      Router.navigate("player", params);
      return;
    }
    probeState.running = key;
    this.render();
    try {
      if (key === "provider") {
        if (!config) {
          report({
            test: "provider",
            label: "Settings",
            ok: false,
            detail: probeState.configError || "missing"
          });
        } else {
          const outcome = await runProviderTests(config, report);
          probeState.firstStreamId = outcome.firstStreamId || probeState.firstStreamId;
        }
      } else if (key === "guide") {
        if (!config) {
          report({
            test: "guide",
            label: "Settings",
            ok: false,
            detail: probeState.configError || "missing"
          });
        } else {
          await runGuideTest(config, report);
        }
      } else if (key === "cloud") {
        try {
          await AuthManager.refreshSessionIfNeeded();
        } catch (_) {
          // The test reports an expired or missing session itself.
        }
        await runCloudTest(report);
      }
    } catch (error) {
      report({
        test: key,
        label: "Unexpected error",
        ok: false,
        detail: String(error?.message || error)
      });
    } finally {
      probeState.running = null;
      this.render();
    }
  },

  async handleClick(event) {
    const target = event?.target?.closest?.(".livetv-probe-action");
    if (!target) return;
    event.preventDefault?.();
    this.focusIndex = Number(target.dataset.index || 0);
    this.applyFocus();
    await this.runAction(target.dataset.action);
  },

  async onKeyDown(event) {
    if (Platform.isBackEvent(event)) {
      event?.preventDefault?.();
      await Router.back();
      return;
    }
    const code = Number(event?.keyCode || 0);
    if (code === 13 || code === 23) {
      event?.preventDefault?.();
      await this.runAction(ACTIONS[this.focusIndex]?.key);
      return;
    }
    if (code === 38 || code === 40) {
      event?.preventDefault?.();
      const direction = code === 38 ? -1 : 1;
      this.focusIndex = Math.max(0, Math.min(ACTIONS.length - 1, this.focusIndex + direction));
      this.applyFocus();
    }
  }
};

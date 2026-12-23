import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Load the real method bodies without starting the app or contacting providers.
function moduleMethods(file, factory, internals = {}) {
  const code = readFileSync(new URL(file, import.meta.url), "utf8")
    .replace(/^import .*;$/gm, "")
    .replace(/^export /gm, "");
  return new Function("internals", `${code}\nreturn ${factory}();`)(internals);
}

for (const type of ["channel", "catchup"]) {
  test(`${type} progress is never recorded, but only archives can seek`, async () => {
    const isLivePlaybackItemType = moduleMethods(
      "../../core/player/playerControllerMethods-11-get-av-play-diagnostic-snapshot.js",
      "createPlayerControllerMethods11"
    ).isLivePlaybackItemType;
    const methods = moduleMethods(
      "../../core/player/playerControllerMethods-20-flush-progress.js",
      "createPlayerControllerMethods20"
    );
    const controls = moduleMethods(
      "../../ui/screens/player/playerScreenMethods-29-sync-post-play-player-surface.js",
      "createPlayerScreenMethods29"
    );
    const player = {
      currentItemType: type,
      isLivePlaybackItemType,
      createProgressContext: () => ({ itemType: type, itemId: "livetv:test:1" })
    };
    assert.equal(await methods.flushProgress.call(player, 30_000, 180_000), false);
    const screen = {
      params: { itemType: type },
      hasPresentedPlaybackFrame: true,
      isLivePlayback: type === "catchup" ? controls.isLivePlayback : () => true
    };
    assert.equal(controls.isSeekBarAvailable.call(screen), type === "catchup");
  });
}

test("live and catch-up events reach no scrobble provider", () => {
  const source = readFileSync(
    new URL("../../data/repository/trackingScrobbleService.js", import.meta.url),
    "utf8"
  )
    .replace(/^import .*;$/gm, "")
    .replace(/^export /gm, "");
  const sent = [];
  const provider = {
    isEnabled: () => true,
    start: () => sent.push("start"),
    pause: () => sent.push("pause"),
    stop: () => sent.push("stop"),
    seeked: () => sent.push("seeked")
  };
  const tracker = new Function(
    "MediaServerScrobbleService",
    "TraktScrobbleService",
    "SimklScrobbleService",
    "MdbListScrobbleService",
    "AddonPlayerScrobbleService",
    `${source}\nreturn TrackingScrobbleService;`
  )(provider, provider, provider, provider, provider);
  for (const type of ["channel", "catchup"]) {
    const context = { type, isLive: true, progressPercent: 90 };
    tracker.start(context);
    tracker.pause(context);
    tracker.stopInBackground(context);
    tracker.stop(context);
    tracker.seeked(() => context);
  }
  assert.deepEqual(sent, []);
  tracker.start({ type: "movie", isLive: false });
  assert.equal(sent.length, 5);
});

import assert from "node:assert/strict";
import test from "node:test";

// The player helpers pull profile-scoped stores at import time; the display
// rules under test never read them, so an empty storage keeps the import quiet.
globalThis.localStorage = {
  getItem: () => null,
  setItem() {},
  removeItem() {}
};

const { Environment } = await import("../../../platform/environment.js");
const { PlayerController } = await import("../../../core/player/playerController.js");
const { createPlayerScreenMethods12 } =
  await import("./playerScreenMethods-12-normalize-embedded-audio-tracks.js");
const { createPlayerScreenMethods40 } =
  await import("./playerScreenMethods-40-wait-for-initial-embedded-track-bootstrap.js");
const { createPlayerScreenMethods41 } =
  await import("./playerScreenMethods-41-build-subtitle-track-signature.js");
const { createPlayerScreenMethods59 } =
  await import("./playerScreenMethods-59-handle-subtitle-dialog-key.js");
const { createPlayerScreenMethods60 } =
  await import("./playerScreenMethods-60-get-audio-entries.js");

// Like the browser's AudioTrack, every field is a getter on the prototype, so
// the instance has no own enumerable properties and `{ ...track }` is empty.
class NativeAudioTrack {
  #fields;
  constructor(fields) {
    this.#fields = fields;
  }
  get id() {
    return this.#fields.id;
  }
  get kind() {
    return this.#fields.kind || "main";
  }
  get label() {
    return this.#fields.label || "";
  }
  get language() {
    return this.#fields.language || "";
  }
  get enabled() {
    return Boolean(this.#fields.enabled);
  }
}

function createScreen(nativeTracks, embeddedAudioTracks = []) {
  Environment.isTizen = () => false;
  Environment.isWebOS = () => true;
  PlayerController.getAvPlayAudioTracks = () => [];
  PlayerController.getDashAudioTracks = () => [];
  PlayerController.getHlsAudioTracks = () => [];
  PlayerController.webOsDtsAudioState = null;
  return Object.assign(
    {},
    createPlayerScreenMethods12(),
    createPlayerScreenMethods40(),
    createPlayerScreenMethods41(),
    createPlayerScreenMethods59(),
    createPlayerScreenMethods60(),
    {
      manifestAudioTracks: [],
      embeddedAudioTracks,
      selectedAudioTrackIndex: 0,
      selectedEmbeddedAudioTrackIndex: -1,
      trackDialogCache: {},
      pendingWebOsAudioSelection: null,
      audioDialogVisible: false,
      getVideoAudioTrackList: () => nativeTracks
    }
  );
}

test("<video>.audioTracks without container metadata keep their language names", () => {
  const screen = createScreen([
    new NativeAudioTrack({ id: "1", language: "eng", enabled: true }),
    new NativeAudioTrack({ id: "2", language: "spa" }),
    new NativeAudioTrack({ id: "3", language: "fr", label: "Commentary" })
  ]);

  const entries = screen.getAudioEntries();

  assert.deepEqual(
    entries.map((entry) => entry.languageText),
    ["English", "Spanish", "French"]
  );
  assert.deepEqual(
    entries.map((entry) => entry.label),
    ["English", "Spanish", "Commentary"]
  );
  assert.equal(
    entries[0].track.language,
    "eng",
    "the selected entry keeps the language for saved preferences"
  );
});

test("tracks with no language still fall back to numbered audio labels", () => {
  const screen = createScreen([
    new NativeAudioTrack({ id: "1" }),
    new NativeAudioTrack({ id: "2", language: "und" })
  ]);

  const entries = screen.getAudioEntries();

  assert.deepEqual(
    entries.map((entry) => entry.languageText),
    ["", ""]
  );
  assert.deepEqual(
    entries.map((entry) => entry.label),
    ["Audio 1", "Audio 2"]
  );
});

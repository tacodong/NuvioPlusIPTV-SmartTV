// Music (fork): its settings, kept on this TV only. Off until turned on, as on Android.
import { LocalStore } from "../core/storage/localStore.js";
import { NuTubeSettings } from "../nutube/nutubeSettings.js";

const KEY = "musicSettings";
export const MUSIC_OFF = "nuvio-music-off";

function normalize(value) {
  const raw = value && typeof value === "object" ? value : {};
  return {
    enabled: raw.enabled === true,
    autoplay: raw.autoplay !== false,
    saveData: raw.saveData === true
  };
}

export const MusicSettings = {
  get() {
    return normalize(LocalStore.get(KEY, null));
  },

  set(partial) {
    const next = normalize({ ...this.get(), ...partial });
    LocalStore.set(KEY, next);
    // The player isn't loaded until Music is opened, so it's told this way.
    if (!next.enabled) globalThis.document?.dispatchEvent(new Event(MUSIC_OFF));
    return next;
  },

  // It plays through YouTube the way NuTube does, so it needs the same TVs.
  available() {
    return NuTubeSettings.available();
  },

  inMenu() {
    return this.available() && this.get().enabled;
  }
};

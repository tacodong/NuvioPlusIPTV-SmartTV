// NuTube (fork): its settings, kept on this TV only. Defaults are Android's
// (YouTubeSettings.kt): NuTube and SponsorBlock are off until turned on.
import { LocalStore } from "../core/storage/localStore.js";
import { Platform } from "../platform/index.js";
import { WebOsPluginService } from "../platform/webos/webosPluginService.js";

const KEY = "nutubeSettings";

export const SPONSOR_CATEGORIES = [
  ["sponsor", "Sponsors"],
  ["selfpromo", "Self-promotion"],
  ["interaction", "Like and subscribe reminders"],
  ["intro", "Intros"],
  ["outro", "End cards"],
  ["preview", "Previews and recaps"],
  ["music_offtopic", "Parts of music videos without music"],
  ["filler", "Tangents and jokes"]
];
export const QUALITY_HEIGHTS = [0, 2160, 1440, 1080, 720, 480, 360];

const DEFAULTS = {
  enabled: false,
  sponsorBlock: false,
  sponsorCategories: ["sponsor", "selfpromo", "interaction"],
  quality: 0,
  captions: "" // the language you last picked; "" is off
};

function normalize(value) {
  const raw = value && typeof value === "object" ? value : {};
  const known = SPONSOR_CATEGORIES.map(([id]) => id);
  return {
    enabled: raw.enabled === true,
    sponsorBlock: raw.sponsorBlock === true,
    sponsorCategories: Array.isArray(raw.sponsorCategories)
      ? raw.sponsorCategories.filter((id) => known.includes(id))
      : DEFAULTS.sponsorCategories.slice(),
    quality: QUALITY_HEIGHTS.includes(raw.quality) ? raw.quality : 0,
    captions: typeof raw.captions === "string" ? raw.captions : ""
  };
}

export const NuTubeSettings = {
  get() {
    return normalize(LocalStore.get(KEY, null));
  },

  set(partial) {
    const next = normalize({ ...this.get(), ...partial });
    LocalStore.set(KEY, next);
    return next;
  },

  // LG only for now. It needs the helper service (webOS 5 and later), and it
  // hasn't been tried on Samsung.
  available() {
    return (
      Platform.isWebOS() && Platform.getWebOsMajorVersion() >= 5 && WebOsPluginService.isAvailable()
    );
  },

  inMenu() {
    return this.available() && this.get().enabled;
  }
};

// How the Live TV guide looks: the switches under the guide's gear, after
// the Android app's "Guide display" panel (GuideGearPanel.kt) and its
// LiveTvSettings defaults. Saved on this TV.

import { LocalStore } from "../../core/storage/localStore.js";

const KEY = "nuvioIptv.liveTvGuideDisplay.v1";

// Parts of the header card that can be turned off (Android GuideInfoPart).
export const INFO_PARTS = ["channel", "tags", "title", "time", "left", "progress", "description"];
// Android guideInfoBackground: "standard" (lightest), "darker", "solid".
export const DARKNESS = ["standard", "darker", "solid"];
export const DARKNESS_LABELS = { standard: "Lightest", darker: "Standard", solid: "Darkest" };
export const SIZES = ["compact", "standard", "large"];
export const SIZE_LABELS = { compact: "Compact", standard: "Standard", large: "Large" };

const DEFAULTS = {
  showFlags: true,
  detailedRows: false,
  guideListingMode: 0,
  guideLanguage: "",
  guideIncludeUnknown: true,
  openTab: "guide",
  lastTab: "guide",
  showInfo: true,
  hiddenParts: [],
  smallHeader: false,
  // Android's "Preview window" (on there); off here until you turn it on.
  showPreview: false,
  // null: the TV's own clock setting.
  use24HourClock: null,
  darkness: "darker",
  size: "standard",
  showNumbers: true,
  showLogos: true,
  showNames: true
};

let cached = null;

function clean(value) {
  const stored = value && typeof value === "object" ? value : {};
  const settings = { ...DEFAULTS };
  ["showInfo", "smallHeader", "showPreview", "showNumbers", "showLogos", "showNames"].forEach(
    (key) => {
      if (typeof stored[key] === "boolean") settings[key] = stored[key];
    }
  );
  if (typeof stored.showFlags === "boolean") settings.showFlags = stored.showFlags;
  if (typeof stored.detailedRows === "boolean") settings.detailedRows = stored.detailedRows;
  if (typeof stored.guideIncludeUnknown === "boolean")
    settings.guideIncludeUnknown = stored.guideIncludeUnknown;
  if ([0, 1, 2].includes(stored.guideListingMode))
    settings.guideListingMode = stored.guideListingMode;
  if (typeof stored.guideLanguage === "string") settings.guideLanguage = stored.guideLanguage;
  if (["guide", "channels", "last"].includes(stored.openTab)) settings.openTab = stored.openTab;
  if (["guide", "channels"].includes(stored.lastTab)) settings.lastTab = stored.lastTab;
  if (typeof stored.use24HourClock === "boolean") settings.use24HourClock = stored.use24HourClock;
  if (Array.isArray(stored.hiddenParts)) {
    settings.hiddenParts = stored.hiddenParts.filter((part) => INFO_PARTS.indexOf(part) >= 0);
  }
  if (DARKNESS.indexOf(stored.darkness) >= 0) settings.darkness = stored.darkness;
  if (SIZES.indexOf(stored.size) >= 0) settings.size = stored.size;
  return settings;
}

export const LiveTvGuideDisplay = {
  get() {
    if (!cached) cached = clean(LocalStore.get(KEY, null));
    return cached;
  },

  update(change) {
    const next = clean({ ...this.get(), ...change });
    cached = next;
    LocalStore.set(KEY, next);
    return next;
  },

  showsPart(part) {
    return this.get().hiddenParts.indexOf(part) < 0;
  },

  togglePart(part) {
    const hidden = this.get().hiddenParts;
    return this.update({
      hiddenParts:
        hidden.indexOf(part) >= 0 ? hidden.filter((item) => item !== part) : hidden.concat(part)
    });
  },

  // The next value in a list, going round.
  cycle(key, values) {
    const at = values.indexOf(this.get()[key]);
    return this.update({ [key]: values[(at + 1) % values.length] });
  }
};

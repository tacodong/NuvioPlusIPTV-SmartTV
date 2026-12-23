// Nuvio + IPTV: the colours of the Modern look (Live TV and Sports), after
// Android 1.2.0's MuiKit.kt. The picked background tints the page and its
// cards; the values go on the page as CSS variables (css/mui.css reads them,
// with the plain greys as the fallback for TVs without variables).

import { LocalStore } from "../../core/storage/localStore.js";

const KEY = "nuvioIptv.muiBackground.v1";

export const MUI_BACKGROUNDS = [
  ["auto", "Match Theme"],
  ["onyx", "Onyx"],
  ["original", "Original"],
  ["arctic", "Arctic Blue"],
  ["emerald", "Emerald"],
  ["rose", "Rose Gold"],
  ["copper", "Copper"],
  ["graphite", "Graphite"]
];

const TINTS = {
  original: "#6a4fd0",
  arctic: "#2b5fb0",
  emerald: "#1fa58b",
  rose: "#b05a9a",
  copper: "#c8773a",
  graphite: "#59606e"
};

// Match Theme: the background that goes with the app's theme. White stays flat.
const THEME_BACKGROUNDS = {
  ARCTIC_BLUE: "arctic",
  OCEAN: "arctic",
  ROSE_GOLD: "rose",
  ROSE: "rose",
  EMERALD: "emerald",
  JADE: "emerald",
  GRAPHITE: "graphite",
  GOLD: "copper",
  AMBER: "copper",
  VIOLET: "original"
};

function channels(hex) {
  const value = /^#([0-9a-f]{6})$/i.exec(String(hex || ""));
  if (!value) return null;
  const n = parseInt(value[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// Android's lerp: how far from one colour towards another.
export function mixHex(from, to, amount) {
  const a = channels(from);
  const b = channels(to) || a;
  return `#${a
    .map((value, index) => Math.round(value + (b[index] - value) * amount))
    .map((value) => `0${value.toString(16)}`.slice(-2))
    .join("")}`;
}

// The colours for a background choice. "auto" follows the theme; Crimson and a
// custom theme tint with their own accent.
export function muiColors({
  background = "auto",
  themeName = "WHITE",
  accent = "#ffffff",
  amoled = false,
  deep = false
} = {}) {
  const known = MUI_BACKGROUNDS.some(([key]) => key === background) ? background : "auto";
  const picked = known === "auto" ? THEME_BACKGROUNDS[themeName] || "auto" : known;
  let tint = TINTS[picked] || null;
  if (picked === "auto" && (themeName === "CRIMSON" || themeName === "CUSTOM"))
    tint = channels(accent) ? accent : null;
  const card = deep ? "#0b0b0b" : "#242424";
  const raised = deep ? "#1a1a1a" : "#2d2d2d";
  const amount = deep ? 0.13 * 0.6 : 0.13;
  let page = amoled ? "#000000" : "#0d0d0d";
  let glow = "none";
  if (picked === "onyx") page = "#000000";
  else if (tint) {
    page = mixHex(tint, "#000000", 0.95);
    const rgb = channels(tint).join(", ");
    glow =
      `radial-gradient(circle 1190px at 0 0, rgba(${rgb}, 0.3) 0%, rgba(${rgb}, 0.12) 50%, rgba(${rgb}, 0) 100%), ` +
      `radial-gradient(circle 1075px at 100% 100%, rgba(${rgb}, 0.24) 0%, rgba(${rgb}, 0.09) 50%, rgba(${rgb}, 0) 100%)`;
  }
  return {
    "--mui-page": page,
    "--mui-glow": glow,
    "--mui-card": tint ? mixHex(deep ? card : "#16161a", tint, amount) : card,
    "--mui-raised": tint ? mixHex(deep ? raised : "#1e1e23", tint, amount) : raised,
    "--mui-focus": mixHex(deep ? "#262626" : "#3c3c3c", accent, 0.1),
    "--mui-line": deep ? "#2b2b2b" : "#2e2e2e",
    "--mui-track": deep ? "#2f2f2f" : "#444444",
    "--mui-outline": deep ? "0 0 0 2px #2b2b2b" : "0 0 0 0 transparent"
  };
}

let lastTheme = {};

export const MuiLook = {
  background() {
    const value = LocalStore.get(KEY, "auto");
    return MUI_BACKGROUNDS.some(([key]) => key === value) ? value : "auto";
  },

  setBackground(value) {
    LocalStore.set(KEY, value);
    this.apply();
  },

  // Called with the theme whenever it's applied, and after the background changes.
  apply(theme = lastTheme) {
    lastTheme = theme;
    if (typeof document === "undefined" || !document.documentElement) return;
    const colors = muiColors({ ...theme, background: this.background() });
    Object.keys(colors).forEach((key) => {
      document.documentElement.style.setProperty(key, colors[key]);
    });
  }
};

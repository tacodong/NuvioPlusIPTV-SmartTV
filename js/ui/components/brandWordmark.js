import { ThemeStore } from "../../data/local/themeStore.js";

const BRAND_WORDMARK_ASSETS = Object.freeze({
  GOLD: "assets/brand/app_logo_wordmark_gold.png",
  JADE: "assets/brand/app_logo_wordmark_jade.png",
  ROSE_GOLD: "assets/brand/app_logo_wordmark_rose_gold.png",
  ARCTIC_BLUE: "assets/brand/app_logo_wordmark_arctic_blue.png",
  GRAPHITE: "assets/brand/app_logo_wordmark_graphite.png"
});

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

export function getBrandWordmarkAsset(themeName = null) {
  const storedThemeName =
    themeName || (typeof window !== "undefined" ? ThemeStore.get()?.themeName : "WHITE");
  const normalizedThemeName = String(storedThemeName || "WHITE")
    .trim()
    .toUpperCase();
  return BRAND_WORDMARK_ASSETS[normalizedThemeName] || "assets/brand/app_logo_wordmark.png";
}

function iptvWordmarkAsset(src) {
  return src.replace("app_logo_wordmark", "livetv_wordmark_iptv");
}

export function syncBrandWordmarks(themeName) {
  if (typeof document === "undefined") return;
  const src = getBrandWordmarkAsset(themeName);
  document.querySelectorAll("[data-theme-brand-wordmark]").forEach((image) => {
    // The startup screen shows the "Nuvio + IPTV" version of the theme's wordmark.
    const wanted =
      image.getAttribute("data-theme-brand-wordmark") === "iptv" ? iptvWordmarkAsset(src) : src;
    if (image.getAttribute("src") !== wanted) {
      image.setAttribute("src", wanted);
    }
  });
}

export function renderBrandWordmarkImage({ className = "", alt = "Nuvio" } = {}) {
  const safeClassName = className ? ` ${escapeHtml(className)}` : "";
  return `<img src="${getBrandWordmarkAsset()}" class="theme-brand-wordmark${safeClassName}" data-theme-brand-wordmark alt="${escapeHtml(alt)}" />`;
}

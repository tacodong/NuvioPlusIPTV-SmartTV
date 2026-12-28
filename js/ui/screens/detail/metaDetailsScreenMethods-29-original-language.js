// Live TV (fork): the globe that switches one title between its original language and the
// metadata language (feature multi-language).
import * as internals from "./metaDetailsScreenContext.js";
import { isSwitchedBack, pickedOriginalLanguages, toggleOriginalLanguage } from "../../../core/tmdb/originalLanguagePreference.js";

// Material Icons "public" (filled) while the original language shows, "language" (outline) otherwise.
const GLOBE =
  "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-1 17.93c-3.95-.49-7-3.85-7-7.93 0-.62.08-1.21.21-1.79L9 15v1c0 1.1.9 2 2 2v1.93zm6.9-2.54c-.26-.81-1-1.39-1.9-1.39h-1v-3c0-.55-.45-1-1-1H8v-2h2c.55 0 1-.45 1-1V7h2c1.1 0 2-.9 2-2v-.41c2.93 1.19 5 4.06 5 7.41 0 2.08-.8 3.97-2.1 5.39z";
const GLOBE_OUTLINE =
  "M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zm6.93 6h-2.95c-.32-1.25-.78-2.45-1.38-3.56 1.84.63 3.37 1.91 4.33 3.56zM12 4.04c.83 1.2 1.48 2.53 1.91 3.96h-3.82c.43-1.43 1.08-2.76 1.91-3.96zM4.26 14C4.1 13.36 4 12.69 4 12s.1-1.36.26-2h3.38c-.08.66-.14 1.32-.14 2 0 .68.06 1.34.14 2H4.26zm.82 2h2.95c.32 1.25.78 2.45 1.38 3.56-1.84-.63-3.37-1.9-4.33-3.56zm2.95-8H5.08c.96-1.66 2.49-2.93 4.33-3.56C8.81 5.55 8.35 6.75 8.03 8zM12 19.96c-.83-1.2-1.48-2.53-1.91-3.96h3.82c-.43 1.43-1.08 2.76-1.91 3.96zM14.34 14H9.66c-.09-.66-.16-1.32-.16-2 0-.68.07-1.35.16-2h4.68c.09.65.16 1.32.16 2 0 .68-.07 1.34-.16 2zm.25 5.56c.6-1.11 1.06-2.31 1.38-3.56h2.95c-.96 1.65-2.49 2.93-4.33 3.56zM16.36 14c.08-.66.14-1.32.14-2 0-.68-.06-1.34-.14-2h3.38c.16.64.26 1.31.26 2s-.1 1.36-.26 2h-3.38z";

export function createMetaDetailsScreenMethods29() {
  const { t, escapeAttribute, normalizeEpisodes, Router } = internals;

  return {
    renderOriginalLanguageButton() {
      const key = this.meta?.originalLanguageKey;
      if (!key || !pickedOriginalLanguages()) {
        return "";
      }
      const showsOriginal = !isSwitchedBack(key);
      const label = showsOriginal
        ? t("hero_show_display_language", {}, "Show in display language")
        : t("hero_show_original_language", {}, "Show in original language");
      return `<button class="series-circle-btn series-language-btn focusable${showsOriginal ? " is-selected" : ""}" data-action="toggleOriginalLanguage" aria-label="${escapeAttribute(label)}" aria-pressed="${showsOriginal}"><svg class="series-btn-svg" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${showsOriginal ? GLOBE : GLOBE_OUTLINE}" fill="currentColor"/></svg></button>`;
    },
    shownEpisodeTitle(season, episode) {
      if (!(episode > 0)) {
        return "";
      }
      const shown = (this.episodes || []).find((entry) => Number(entry?.season) === season && Number(entry?.episode) === episode);
      return String(shown?.title || "").trim();
    },
    async toggleOriginalLanguageFromHero() {
      const key = this.meta?.originalLanguageKey;
      if (!key || this.originalLanguageTogglePending) {
        return;
      }
      const token = this.detailLoadToken;
      this.originalLanguageTogglePending = true;
      try {
        toggleOriginalLanguage(key);
        this.updateRenderedDetailSections(this.meta);
        // Start from the add-on's text: this.meta already has the other language in it.
        const next = await this.enrichMeta(this.meta.untranslatedMeta || this.meta);
        if (token !== this.detailLoadToken) {
          return;
        }
        if (!next?.originalLanguageKey) {
          // TMDB didn't answer. The old text still shows, so the globe goes back too.
          toggleOriginalLanguage(key);
          this.updateRenderedDetailSections(this.meta);
          return;
        }
        this.meta = { ...this.meta, name: next.name, description: next.description, logo: next.logo, videos: next.videos };
        this.episodes = normalizeEpisodes(this.meta.videos || [], this.meta.type || this.params?.itemType);
        const upNext = this.nextEpisodeToWatch;
        this.nextEpisodeToWatch = (upNext && this.episodes.find((episode) => episode.id === upNext.id)) || upNext;
        this.updateRenderedDetailSections(this.meta);
        Router.captureCurrentRouteState();
      } finally {
        if (token === this.detailLoadToken) {
          this.originalLanguageTogglePending = false;
        }
      }
    }
  };
}

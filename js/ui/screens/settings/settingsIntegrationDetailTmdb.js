import { TMDB_API_KEY } from "../../../config.js";
import { checkTmdbKey, readPersonalTmdbKey, savePersonalTmdbKey } from "../../../core/tmdb/personalTmdbKey.js";
import { openTmdbKeyPhoneConfig, tmdbKeyProblem } from "./settingsTmdbKeyPhone.js";
import * as internals from "./settingsScreenContext.js";

export function renderTmdbIntegrationDetail(model) {
  const { TmdbSettingsStore, t, labelForTmdbLanguage, tmdbLanguageOptions, tmdbOriginalLanguageOptions, maskValue } = internals;

  const toggleTmdbSetting = (field) => {
    TmdbSettingsStore.set({ [field]: !TmdbSettingsStore.get()[field] });
  };
  this.actionMap.set("integration:tmdb:enabled", () => {
    TmdbSettingsStore.set({ enabled: !TmdbSettingsStore.get().enabled });
  });
  this.actionMap.set("integration:tmdb:modernHome", () => {
    toggleTmdbSetting("modernHomeEnabled");
  });
  this.actionMap.set("integration:tmdb:continueWatching", () => {
    toggleTmdbSetting("enrichContinueWatching");
  });
  this.actionMap.set("integration:tmdb:artwork", () => {
    toggleTmdbSetting("useArtwork");
  });
  this.actionMap.set("integration:tmdb:basic", () => {
    toggleTmdbSetting("useBasicInfo");
  });
  this.actionMap.set("integration:tmdb:details", () => {
    toggleTmdbSetting("useDetails");
  });
  this.actionMap.set("integration:tmdb:credits", () => {
    toggleTmdbSetting("useCredits");
  });
  this.actionMap.set("integration:tmdb:productions", () => {
    toggleTmdbSetting("useProductions");
  });
  this.actionMap.set("integration:tmdb:networks", () => {
    toggleTmdbSetting("useNetworks");
  });
  this.actionMap.set("integration:tmdb:episodes", () => {
    toggleTmdbSetting("useEpisodes");
  });
  this.actionMap.set("integration:tmdb:seasonPosters", () => {
    toggleTmdbSetting("useSeasonPosters");
  });
  this.actionMap.set("integration:tmdb:trailers", () => {
    toggleTmdbSetting("useTrailers");
  });
  this.actionMap.set("integration:tmdb:moreLikeThis", () => {
    toggleTmdbSetting("useMoreLikeThis");
  });
  this.actionMap.set("integration:tmdb:collections", () => {
    toggleTmdbSetting("useCollections");
  });
  // Live TV (fork): your own TMDB key, as on Desktop. The app reloads to use it.
  this.actionMap.set("integration:tmdb:key", () => {
    const say = (message, kind) => {
      if (!this.textDialog) return;
      this.textDialog.statusMessage = message;
      this.textDialog.statusKind = kind;
    };
    const keep = (key) => {
      if (!savePersonalTmdbKey(key)) {
        say(t("tmdb_key_not_saved", {}, "This TV couldn't save the key."), "error");
        return false;
      }
      setTimeout(() => globalThis.location?.reload?.(), 300);
      return true;
    };
    this.openTextDialog({
      title: t("tmdb_key_title", {}, "TMDB API key"),
      value: readPersonalTmdbKey(),
      placeholder: t("tmdb_key_placeholder", {}, "32 letters and numbers"),
      returnFocusKey: "integration:tmdb:key",
      clearLabel: t("common.clear", {}, t("action_clear", {}, "Clear")),
      onClear: () => keep(""),
      onSubmit: async (value) => {
        const key = String(value || "").trim();
        if (key === readPersonalTmdbKey()) return true;
        if (!key) return keep("");
        say(t("tmdb_key_checking", {}, "Checking the key with TMDB..."), "info");
        await this.render({ refreshModel: false });
        const result = await checkTmdbKey(key);
        if (result === "ok") return keep(key);
        say(tmdbKeyProblem(result), "error");
        return false;
      }
    });
  });
  this.actionMap.set("integration:tmdb:keyPhone", () => {
    void openTmdbKeyPhoneConfig(this, "integration:tmdb:keyPhone");
  });
  this.actionMap.set("integration:tmdb:language", () => {
    this.openOptionDialog({
      title: t("settings.dialogs.selectTmdbLanguage"),
      ...tmdbLanguageOptions(TmdbSettingsStore.get().language),
      returnFocusKey: "integration:tmdb:language",
      onSelect: (option) => {
        TmdbSettingsStore.set({ language: option.id });
      }
    });
  });
  // Live TV (fork): original-language titles (feature multi-language).
  this.actionMap.set("integration:tmdb:originalLanguage", () => {
    toggleTmdbSetting("preferOriginalLanguage");
  });
  const originalLanguageOptions = tmdbOriginalLanguageOptions();
  this.actionMap.set("integration:tmdb:originalLanguages", () => {
    const selected = TmdbSettingsStore.get().originalLanguages;
    this.openMultiChoiceDialog({
      title: t("settings_tmdb_original_language_list", {}, "Original languages"),
      options: originalLanguageOptions,
      dialogClassName: "settings-original-languages-dialog",
      selectedIds: selected.length ? selected : [""],
      returnFocusKey: "integration:tmdb:originalLanguages",
      onToggle: (ids, option) => {
        // "All languages" is the empty choice: it clears the others, and none left means all.
        const originalLanguages = String(option?.id || "") ? ids.filter(Boolean) : [];
        TmdbSettingsStore.set({ originalLanguages });
        this.optionDialog.selectedIds = new Set(originalLanguages.length ? originalLanguages : [""]);
      }
    });
  });
  const pickedLanguages = model.tmdb.originalLanguages.length ? model.tmdb.originalLanguages : [""];
  const pickedNames = originalLanguageOptions.filter((option) => pickedLanguages.indexOf(option.id) >= 0).map((option) => option.label);
  const originalLanguagesValue = pickedNames.slice(0, 3).join(", ") + (pickedNames.length > 3 ? ` +${pickedNames.length - 3}` : "");
  return `
        ${this.renderSectionHeader({ labelKey: "settings.integration.tmdb.label", subtitleKey: "settings.integration.tmdb.subtitle" })}
        <div class="settings-group-card settings-group-card-fill">
          <div class="settings-stack">
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:enabled",
              title: t("settings.integration.tmdb.enable.title"),
              subtitle: t("settings.integration.tmdb.enable.subtitle"),
              checked: Boolean(model.tmdb.enabled)
            })}
            ${this.renderActionRow({
              focusKey: "integration:tmdb:key",
              title: t("tmdb_key_title", {}, "TMDB API key"),
              subtitle: t("tmdb_key_subtitle", {}, "Collections such as streaming services need one. It stays on this TV."),
              value: readPersonalTmdbKey()
                ? maskValue(readPersonalTmdbKey(), "")
                : TMDB_API_KEY
                  ? t("tmdb_key_built_in", {}, "Built in")
                  : t("mdblist_not_set", {}, "Not set")
            })}
            ${this.renderActionRow({
              focusKey: "integration:tmdb:keyPhone",
              title: t("tmdb_key_phone", {}, "Enter key from your phone"),
              subtitle: t("tmdb_key_phone_subtitle", {}, "Scan a code, then paste your TMDB key.")
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:modernHome",
              title: t("tmdb_modern_home_title", {}, "Enable on Modern Home"),
              subtitle: t("tmdb_modern_home_subtitle", {}, "Also apply TMDB enrichment to Modern Home hero and focused cards"),
              checked: Boolean(model.tmdb.modernHomeEnabled),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:continueWatching",
              title: t("tmdb_enrich_continue_watching_title", {}, "Enrich Continue Watching"),
              subtitle: t("tmdb_enrich_continue_watching_subtitle", {}, "Apply TMDB enrichment to Continue Watching items"),
              checked: model.tmdb.enrichContinueWatching !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderActionRow({
              focusKey: "integration:tmdb:language",
              title: t("settings.integration.tmdb.language.title"),
              subtitle: t("settings.integration.tmdb.language.subtitle"),
              value: labelForTmdbLanguage(model.tmdb.language),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:originalLanguage",
              title: t("settings_tmdb_original_language", {}, "Prefer original-language titles and synopses"),
              subtitle: TMDB_API_KEY
                ? t(
                    "settings_tmdb_original_language_description",
                    {},
                    "Use the original language for TMDB titles, synopses, and episode text when available."
                  )
                : t("tmdb_original_language_needs_key", {}, "This needs a TMDB API key. Add yours above."),
              checked: model.tmdb.preferOriginalLanguage,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderActionRow({
              focusKey: "integration:tmdb:originalLanguages",
              title: t("settings_tmdb_original_language_list", {}, "Original languages"),
              subtitle: t("tmdb_original_languages_subtitle", {}, "Only titles made in these languages show in their original language."),
              value: originalLanguagesValue,
              disabled: !model.tmdb.enabled || !model.tmdb.preferOriginalLanguage
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:artwork",
              title: t("settings.integration.tmdb.artwork.title"),
              subtitle: t("settings.integration.tmdb.artwork.subtitle"),
              checked: Boolean(model.tmdb.useArtwork),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:basic",
              title: t("settings.integration.tmdb.basicInfo.title"),
              subtitle: t("settings.integration.tmdb.basicInfo.subtitle"),
              checked: Boolean(model.tmdb.useBasicInfo),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:details",
              title: t("settings.integration.tmdb.details.title"),
              subtitle: t("settings.integration.tmdb.details.subtitle"),
              checked: Boolean(model.tmdb.useDetails),
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:credits",
              title: t("tmdb_credits_title", {}, "Credits"),
              subtitle: t("tmdb_credits_subtitle", {}, "Cast with photos, director, and writer from TMDB"),
              checked: model.tmdb.useCredits !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:productions",
              title: t("tmdb_productions_title", {}, "Productions"),
              subtitle: t("tmdb_productions_subtitle", {}, "Production companies from TMDB"),
              checked: model.tmdb.useProductions !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:networks",
              title: t("tmdb_networks_title", {}, "Networks"),
              subtitle: t("tmdb_networks_subtitle", {}, "Networks with logos from TMDB"),
              checked: model.tmdb.useNetworks !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:episodes",
              title: t("tmdb_episodes_title", {}, "Episodes"),
              subtitle: t("tmdb_episodes_subtitle", {}, "Episode titles, overviews, thumbnails, and runtime from TMDB"),
              checked: model.tmdb.useEpisodes !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:seasonPosters",
              title: t("tmdb_season_posters_title", {}, "Season Posters"),
              subtitle: t("tmdb_season_posters_subtitle", {}, "Season posters from TMDB for the season tabs on the details page"),
              checked: model.tmdb.useSeasonPosters === true,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:trailers",
              title: t("tmdb_trailers_title", {}, "Trailers"),
              subtitle: t("tmdb_trailers_subtitle", {}, "Trailer candidates from TMDB videos for the detail trailer section"),
              checked: model.tmdb.useTrailers !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:moreLikeThis",
              title: t("tmdb_more_like_this_title", {}, "More Like This"),
              subtitle: t("tmdb_more_like_this_subtitle", {}, "TMDB recommendation backdrops on detail page"),
              checked: model.tmdb.useMoreLikeThis !== false,
              disabled: !model.tmdb.enabled
            })}
            ${this.renderToggleRow({
              focusKey: "integration:tmdb:collections",
              title: t("tmdb_collections_title", {}, "Collections"),
              subtitle: t("tmdb_collections_subtitle", {}, "TMDB movie collections in release order"),
              checked: model.tmdb.useCollections !== false,
              disabled: !model.tmdb.enabled
            })}
          </div>
        </div>
      `;
}

# Agent guide: NuvioPlusIPTV-SmartTV

For Claude Code, Codex and any other coding agent working in this fork. `CLAUDE.md` imports this file. This file belongs to the fork only: leave it out of pull requests to the upstream projects.

## Matching the Android TV app

Android TV is the reference for every screen. Read [docs/iptv/android-tv-gaps.md](docs/iptv/android-tv-gaps.md) before you change one: it links to the full comparison and says which bugs are fixed and which are open. Update it when that changes.

## Features shared with the other forks

[tacodong/nuvio-fork-features](https://github.com/tacodong/nuvio-fork-features) holds the features this fork shares with the Android TV fork (`tacodong/NuvioPlusIPTV`) and the Desktop fork (`tacodong/NuvioPlusIPTV-Desktop`): a spec, fixtures and tokens for each feature, pure Kotlin logic for the Kotlin forks, and master strings. Read its `AGENTS.md` for how to work with it.

This app is JavaScript, so it keeps a copy instead of a submodule: `shared/nuvio-fork-features/`. That folder is outside `js/`, `assets/` and `res/`, so it is not packaged. `SOURCE.json` there names the commit it was copied from.

| Feature | Here |
|---|---|
| Multi-language (`features/multi-language/spec.md`) | Metadata language, original-language titles and the language list: `js/core/language/`, `js/core/tmdb/originalLanguagePreference.js` and the globe in `js/ui/screens/detail/metaDetailsScreenMethods-29-original-language.js`. Tests in `js/core/language/` read the shared fixtures. |
| Modern Interface: Live TV, full-screen player, Sports (`features/modern-interface/spec.md`) | Has all of it, ported from Android TV. Written reference and tokens only, so nothing is copied here. |
| Live TV memory (`features/live-tv-memory/spec.md`) | Built here. A spec only, so nothing is copied here. |
| TiviMate-style guide (`features/tivimate-guide/spec.md`) | On hold on every fork: `main` shows Android TV's Modern guide. Keep the branches `livetv-tivimate-grid` and `livetv-tivimate-guide`. The Live TV tests (`npm run test:livetv`) still read its fixtures. |

- Don't edit files in `shared/nuvio-fork-features/` or `js/i18n/forkFeatureStrings.js`. Change them in the shared repository, then copy them in again from a clean commit of it. Name every feature this app has, or the others are left out:

  ```bash
  node tools/vendor.mjs --to <this checkout> --features tivimate-guide,multi-language --strings js/i18n/forkFeatureStrings.js --prefix lang_,settings_tmdb_language_picker_,settings_tmdb_original_language,hero_show_
  ```

- `scripts/buildI18nBundles.mjs` puts the shared strings under the app's own in each language's file, so a TV loads only one language of them.
- When a shared rule changes here (language codes and original-language text; the guide's title marks, Xtream base64 text, guide window or row sizes), change the spec and fixtures in the shared repository first, or in the same piece of work, so the other forks can follow.
- If you build something here that the other forks could use, say so and offer to write it up in the shared repository.

# Agent guide: NuvioPlusIPTV-SmartTV

For Claude Code, Codex and any other coding agent working in this fork. `CLAUDE.md` imports this file. This file belongs to the fork only: leave it out of pull requests to the upstream projects.

## Features shared with the other forks

[tacodong/nuvio-fork-features](https://github.com/tacodong/nuvio-fork-features) holds the features this fork shares with the Android TV fork (`tacodong/NuvioPlusIPTV`) and the Desktop fork (`tacodong/NuvioPlusIPTV-Desktop`): a spec, fixtures and tokens for each feature, pure Kotlin logic for the Kotlin forks, and master strings. Read its `AGENTS.md` for how to work with it.

This app is JavaScript, so it keeps a copy instead of a submodule: `shared/nuvio-fork-features/`. That folder is outside `js/`, `assets/` and `res/`, so it is not packaged. `SOURCE.json` there names the commit it was copied from.

- Don't edit files in `shared/nuvio-fork-features/`. Change them in the shared repository, then copy them in again with `node tools/vendor.mjs --to <this checkout> --features <name>`, run from a clean commit of the shared repository.
- The TiviMate-style guide came from this fork (`js/livetv/`). Its spec is `shared/nuvio-fork-features/features/tivimate-guide/spec.md`. The Live TV tests (`npm run test:livetv`) read the shared fixtures. When the guide's rules change here (title marks, Xtream base64 text, the guide window, row sizes), change the spec and fixtures in the shared repository first, or in the same piece of work, so the other forks can follow.
- If you build something here that the other forks could use, say so and offer to write it up in the shared repository.

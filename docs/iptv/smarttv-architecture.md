# NuvioTVSmart architecture: where Live TV fits

A map of this codebase (upstream `NuvioMedia/NuvioTVSmart` at `588a2aad`) for adding Live TV without making upstream merges painful. It was put together by reading the code; nothing was built or run.

**In short:** build Live TV as its own route, with its own data store, import pipeline and a virtualizer that scrolls both down (channels) and across (time). Reuse the existing player for playback. Two things must be proven on real TVs first: **loading a big guide on TVs with no companion service**, and **provider playback with redirects, headers and raw MPEG-TS**.

## 1. Boot, build and compatibility

- **Boot:** `index.html:10–67` loads shims and the ES5 boot guard. The guard picks the modern bundle for Chromium 56+ and the legacy bundle otherwise; the minimums are Tizen 3 (Chromium 47) and webOS 3 (Chromium 38). `bootstrapApp()` draws the shell, starts Platform, Router and FocusEngine, then handles account and profile routing. (`boot-guard.js:349–391,942–957,1021–1032`, `js/app.js:958–1010,1054–1113`.)
- **Modern bundle:** esbuild builds `js/app.js` and each declared route chunk for Chrome 56. Only the player is split out today. (`scripts/build.mjs:984–1127`, `scripts/routeChunks.mjs:5–12`.)
- **Legacy bundle:** Babel targets Chrome 38 and esbuild emits ES5. Modern syntax is fine where the build lowers it, but Babel doesn't add browser APIs: no streaming fetch, observers or module workers. A Live TV chunk needs its own legacy path too. (`scripts/build.mjs:740–796,1130–1216`, `js/app.legacy.js:1–3`.)
- **CSS:** everything ships as one stylesheet, and a new `css/livetv.css` is picked up automatically. PostCSS adds static fallbacks for custom properties and patches flex gap and some grid use for Chrome 38. The guide's layout should be explicit and legacy-safe, not built on CSS Grid alone. (`scripts/build.mjs:620–689,1286–1301`, `scripts/legacyCustomPropertyFallbacks.mjs`.)
- **Tests:** Node's built-in test runner over explicit file lists in `package.json`. New tests must be added to those lists. (`package.json:6–29`.)

## 2. Navigation and remote input

- **Adding a route:** follow Calendar. `Router.routes` maps names to screens, `renderAppShell()` supplies the screen container, and `ROOT_SIDEBAR_ITEMS` holds the sidebar route, label and icon. (`js/ui/navigation/router.js:179–215`, `js/bootstrap/renderAppShell.js:5–22`, `js/ui/components/sidebarNavigationHelpers-01-root-sidebar-items.js:17–54`.)
- **Lazy loading:** follow `playerRoute.js` → `routeChunkLoader.js` → `js/routes/playerChunk.js`. (`js/ui/navigation/routeChunkLoader.js:16–44,138–146`, `scripts/build.mjs:1168–1178`.)
- **Keys:** `FocusEngine` normalizes key events and passes them to the current screen, which owns directional movement and focus restore. Back goes through overlays, then `consumeBackRequest()`, then the router. Keep the channel ID and time position in route state, never credentials. (`js/ui/navigation/focusEngine.js:69–225`, `js/ui/navigation/routerMethods-03-back.js:43–103,195–212`.)

## 3. Screens and the guide grid

- **Screen pattern:** screens are plain-DOM objects built from numbered `create…MethodsNN()` files (see `calendarScreen.js:60–82`). The router calls the old screen's `cleanup()` and awaits the new one's `mount(params, navigationContext)`. Cleanup must cancel work and drop listeners.
- **Model the guide on Stream, not Catalog.** `streamVirtualizer.js:92–145` keeps only a window of rows in the DOM, with overscan and spacers, and restores focus when rows are replaced (`streamScreenMethods-01-cancel-scheduled-render.js:145–180,258–335`). Catalog and Home keep growing their DOM instead.
- **For the guide:** extend that to fixed-height channel rows plus a visible time range. Keep focus as a logical `(channelId, time)` pair, and draw the target before moving DOM focus.

## 4. Playback

- **Starting playback:** open the existing `player` route with `streamUrl`, `itemType: "channel"` (or `"live"`), and a stream candidate when headers are needed. Candidates carry headers in `behaviorHints.proxyHeaders.request`, merged before `PlayerController.play(url, context)`. Catch-up and On Demand use normal on-demand types. (`streamScreenMethods-10-play-stream.js:298–331`, `playerScreenMethods-01-mount.js:132–178`, `playerScreenMethods-18-start-player-controller-playback.js:18–46`.)
- **Engines:** the controller picks native video, Tizen AVPlay, hls.js or dash.js. It can resolve redirects or route through a local playback proxy.
  - **Tizen:** AVPlay can set Cookie and User-Agent; other headers may need the proxy.
  - **webOS:** native headers go through the companion proxy.
  (`playerControllerMethods-12-get-playback-engine-candidates.js:4–126`, `playerControllerMethods-18-play.js:122–377`, `platformAvplayEngine.js:35–55`, `tizenPlaybackProxy.js:59–125`, `tizenRedirectResolver.js:47–122`, `webosPlaybackProxy.js:71–126`.)
- **Live support today:** there's live detection and live controls (`livePlaybackUi.js:36–72` caches AVPlay's `IS_LIVE`), and live types skip progress saving. There is no channel list or catch-up. `.ts` maps to `video/mp2t`, but that doesn't prove raw MPEG-TS over HTTP plays, so it must be tested on real TVs.

## 5. Account, sync and storage

- **Supabase:** `SupabaseApi` is a REST wrapper, not supabase-js. `AuthManager` handles login, QR login, token refresh and the sync owner. (`js/data/remote/supabase/supabaseApi.js:7–89`, `js/core/auth/authManager.js`.)
- **Nuvio settings** sync through `sync_pull_profile_settings_blob` / `sync_push_profile_settings_blob`. The Android IPTV setup does **not** live there: it is in Brian's Live TV cloud Worker (see `android-reference.md`). Use the existing session token to call that Worker.
- **Local data:** use `createProfileScopedStore` for small preferences. Playlists and guide data go in **IndexedDB owned by Live TV**, scoped by account, profile and source, with limited retention. Collections and Home snapshots are the precedents. Bulk data never goes in preferences. (`js/data/local/profileScopedStore.js:342`, `js/core/storage/localStore.js:37–95`, `js/data/local/collectionsStore.js:235–245`.)

## 6. Network and loading big files

- **HTTP client:** `httpRequest` wraps fetch with a 60-second default and buffers the whole response, so it isn't suited to big playlists or guides. (`js/core/network/httpClient.js`.)
- **CORS:** on both platforms, cross-origin script requests depend on the provider and the device. Tizen's `<access origin="*">` doesn't guarantee they work. Video playing natively doesn't mean fetch or hls.js can reach the same URL.
- **Tizen 5+:** a packaged Node service exists (EngineFS loopback, TX3G parsing), and it has to work on Node 4.4.3 on Tizen 5.5. Tizen 3 and 4 have no service.
- **webOS 5+:** a packaged Luna service on Node 8, with streaming proxy and file access. webOS 3 and 4 have none.
- **Plan:** one incremental parser shared between a classic Web Worker and, on TVs that have one, the companion service. The service can download, decompress, parse and store without passing the whole file to the app. Check what works on service-less TVs before relying on direct loading.

## 7. Performance with 10k–50k channels

- `tvRuntimePerformance`, `tvAdaptiveTier` and `tvPerformancePolicy` set tiers by platform, year and measured frame rate. Use them to tune overscan, logo loading, prefetch and batch sizes, not to switch virtualization off.
- Keep one compact channel index, query programmes by channel and time, keep only a limited window, and swap in a new import only after it succeeds.
- **Measure:** peak memory while refreshing during playback, focus delay with a held D-pad, DOM node count, and how fast the guide comes back after Back.

## 8. Translations

Add strings to `res/values/strings.xml`, with translations in `res/values-*/strings.xml`, and use `I18n.t`. (`scripts/buildI18nBundles.mjs:45–82`, `js/i18n/index.js`.)

## 9. Keeping upstream merges easy

The files upstream changes most often are `scripts/package-tizen.mjs`, `js/app.js`, the Settings screens, `scripts/package-webos.mjs`, `css/base.css`, Home rendering and stream launch. Avoid putting Live TV logic in them, and don't fork the player.

**Smallest hook-in:** `js/ui/navigation/router.js`, `js/bootstrap/renderAppShell.js`, `js/ui/components/sidebarNavigationHelpers-01-root-sidebar-items.js` and `res/values/strings.xml`. Everything else lives in Live TV's own modules and `css/livetv.css`. Branding and the updater target (see the plan) are the other unavoidable edits.

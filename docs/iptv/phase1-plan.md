# Phase 1: Live TV for Samsung and LG

**Goal:** a Nuvio + IPTV build for Samsung Tizen and LG webOS TVs with a Live TV guide, channels, catch-up and On Demand (Xtream movies and series). It installs next to official Nuvio without replacing it, and it is good enough to show Brian before asking him to adopt it.

**Status (2026-12-21):** own app IDs and updater done. Live TV is a TV guide: playlists are added on the TV (Xtream login or M3U link), channels sit in a guide grid with groups, and programmes come from the playlist's XMLTV link or the Xtream short guide. Checked on the LG (webOS, Chrome 132). The Samsung still has an older build. Catch-up, On Demand and a live preview in the guide are not built yet.

**Guide design:** follows the Android Nuvio + IPTV guide (`LiveTvGuideScreen.kt`), so the fork stays recognisably Brian's: Nuvio's side menu, a header card about the highlighted show, the group column (Search, then the groups) that opens with Left, channel tiles and programme tiles on a two-hour timeline, the same keys and Back order. The grid itself (the timeline and channel rows) is TiviMate's: flat blocks with thin gaps instead of rounded tiles, a channel column of number, logo and name, 9 rows, and less repeated text. Decided with the user on 2026-12-21. A full TiviMate-style guide was built first and is kept on the `livetv-tivimate-guide` branch for later. Search opened from the guide shows Live TV channels (Android's guide search scope); Nuvio's search from the side menu adds a Live TV row.

**Not in phase 1:** Sports hub and tables (phase 2). Multiview, recordings, downloads and the VPN are out of scope, because the TVs can't support them.

## How the work is laid out

- **Separate code:** Live TV lives in its own folders (`js/livetv/` for data and logic, `js/ui/screens/livetv/` for screens, `css/livetv.css`).
- **Shared files:** existing files are touched only to hook in the route and sidebar entry, plus the branding and updater changes in step 0. That keeps merges from upstream NuvioTVSmart easy.
- **Pure logic is tested in Node:** the parsers, channel keys, guide matching and catch-up URLs. Expected results are ported from the Android app's tests where they exist (`M3uParserDrmTest`, `XmltvParserTimeTest`, `XmltvParserEpisodeTest`, `PlaylistLinksTest`, `GuideNowNextTest`, …).
- **Real TVs for everything else:** playback, memory and remote navigation are checked on the Samsung and LG TVs, not just in the desktop browser.

## Steps

### 0. Make it its own app (before installing anything on a TV)

If the fork used the same IDs, installing it would replace official Nuvio on the TV, and the self-updater would then "update" it back to official Nuvio.

- **Samsung:** change the Tizen package ID `NuvioTV001.NuvioTV` (`scripts/package-tizen.mjs:28`).
- **LG:** change the webOS app ID `space.nuvio.webos`, plus `space.nuvio.webos.service`, `space.nuvio.webos.plugin.service` and the `space.nuvio.webos_` prefix (`appinfo.json`, `scripts/package-webos.mjs:19–20,376`, and the service folders).
- **Updater:** point it at `tacodong/NuvioPlusIPTV-SmartTV` releases (`js/core/update/appUpdateService.js`, `scripts/release-build-poller.mjs`, `scripts/attach-installer-release.sh`, and the updater tests).
- **Branding:** name "Nuvio + IPTV", own vendor and icons.
- **Credit:** a README section that credits NuvioTVSmart and says to report bugs here, not to NuvioMedia, plus a GPL-3.0 modification notice.
- **Done when:** the fork builds for both TVs, installs next to official Nuvio on both, and its updater checks our releases.

### 1. Test on the real TVs first (decides the design)

**What we're testing:** whether the TVs can load providers and guides from the app itself, and play raw MPEG-TS live. The answer decides whether loading runs in the app, in the companion service, or both. Test on both TVs, with a real provider and a large guide:

1. **Fetch from the provider:** Xtream `player_api.php`, the M3U playlist and a gzipped XMLTV guide (does CORS allow it?).
2. **Live playback:** an Xtream channel as `.ts` and as `.m3u8`, including a provider that redirects and one that needs a User-Agent.
3. **A big guide:** download, unzip and parse it in a Web Worker and, separately, in the companion service. Note the time, peak memory and whether the TV stays responsive.
4. **The cloud service:** call `livetv-cloud…/v1/setup` from the app with the Nuvio session (does CORS allow it, and does `/v1/` still answer?).

**Stop and report after this step.** If the TVs can't reach providers directly, the design moves to the companion service (Tizen 5+ and webOS 5+ only), and older TVs get a simpler Live TV or none.

### 2. Data core (pure JavaScript, tested in Node)

- **Playlists:** M3U parser, including headers and catch-up attributes. Xtream client for login, categories, streams and the M3U fallback.
- **Channels:** channel keys (`playlistId|tvgId|name`), groups, numbering and sort.
- **Guide:** an XMLTV parser that reads the file in pieces, plus the matcher (exact `tvg-id`, then normalized names) and time shifts.
- **Catch-up:** the URL builder for every format in [android-reference.md §5](android-reference.md#5-catch-up-urls).
- **Storage:** an IndexedDB store for channels and a limited guide window, with each new import swapped in only after it succeeds.

### 3. Setup

- **Setup screen:** add an Xtream login or an M3U URL, plus optional guide URLs.
- **Read the existing setup (if Brian allows):** read-only import from the Live TV cloud service, so a phone or Android TV setup shows up. It stays read-only until Brian agrees on how the TV app should write, so it can't damage anyone's Android setup.
- **Profiles:** honour the `_pN` profile keys for favourites, hidden channels and groups.

### 4. Live TV screen

- **Layout:** sidebar entry, group list, channel list and a guide grid based on the Stream virtualizer.
- **Remote:** fast D-pad movement and channel up/down.
- **Favourites and hidden channels.**
- **Playback:** through the existing player route, with headers and reconnects. On repeated failure, switch to the same station from another feed.

### 5. Catch-up

Shows that have aired are marked in the guide and play from the archive, with the fallback URL forms from the Android app.

### 6. On Demand

Xtream movies and series in Nuvio-style rows. Matched titles open Nuvio's detail page; the rest play directly.

### 7. Release and acceptance

- **Packages:** build both, install on both TVs, and go through a checklist: setup, guide scroll speed, zapping, catch-up, On Demand, memory during a guide refresh while something plays, and the updater.
- **Then Brian:** update the Discord ticket to say it's built (with screenshots) and send it.

## Open questions

- **Live TV cloud access (Brian):** a key or allow-list for this app, or permission to use `/v1/`, plus CORS.
- **Which TV models and years:** these set the oldest Tizen and webOS versions to support.
- **Samsung signing:** installing on a Samsung TV needs a Samsung certificate. Check how upstream's installer handles this for a fork with a different package ID.

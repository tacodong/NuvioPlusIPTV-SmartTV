# Nuvio + IPTV Android: reference for the TV port

How the Android app (`homelessbrian/NuvioPlusIPTV`, read at `a0ea4b21b` in the `tacodong/NuvioPlusIPTV` fork) handles the parts that phase 1 reimplements. Source references are relative to `app/src/main/java/com/nuvio/tv/livetv` in that repository, except `../core` and `../settings`.

This is a read of the Android source, not a contract. The Live TV cloud Worker's own source, storage, live routes and CORS behaviour were not available and are unverified.

## 1. Setup sync through the Nuvio account

**Supabase signs in; a separate Cloudflare Worker stores the setup.** On the official backend (`api.nuvio.tv`), a full-account session sends its Supabase access JWT as `Authorization: Bearer …`, plus the Nuvio publishable key in `apikey`, to `https://livetv-cloud.nuvioplusiptv.workers.dev`. The Worker checks the Nuvio identity and keeps one copy per account, not per profile. No IPTV table or RPC is used. Android refreshes and retries one 401, and checks the session still belongs to the expected account. (`../core/auth/AuthManager.kt:55–62,520–607`; `sync/LiveTvCloudSync.kt:65–82,106–108,728–758,778–789`.)

- `GET /v1/setup` → `200 {"revision":int,"data":object}`, or `404` when there is no copy.
- `PUT /v1/setup` with `{"baseRevision":int,"device":string,"deviceId":string,"data":object}` → `200` with the new `revision`; `409` conflict, `413` too big, `429` limit. `deviceId` is a random UUID kept on the device. The first `baseRevision` is 0.
- `GET /v1/setup/previous` returns the previous `data` and `currentRevision`; restoring writes it back with `PUT`. `DELETE /v1/setup` removes the cloud copy and keeps the local setup.
- A build-time `LIVETV_APP_KEY` switches every path to `/v2/` and adds an `X-App-Key` header. `/v1/` is the route for builds without a key. **Do not put the Android key in this app.** Client enrollment and CORS need the Worker owner (Brian). (`data/ForkService.kt:7–24`; `sync/LiveTvCloudSync.kt:210–259,646–677,698–758`; `sync/SyncParts.kt:7–16`.)
- The body is plain JSON over HTTPS, with no client-side compression or end-to-end encryption of provider logins.

### What `data` looks like

`data` is a flat dictionary of typed preferences, not a playlist table. The tags `b`, `i`, `l`, `s`, `str` mean boolean, int, long, string array and string. A `str` that holds JSON is decoded a second time. Example (placeholder values):

```json
{
  "revision": 8,
  "data": {
    "playlists": {"t":"str","v":"[{\"id\":\"p\",\"name\":\"Provider\",\"url\":\"\",\"xtreamServer\":\"https://provider.example\",\"xtreamUsername\":\"u\",\"xtreamPassword\":\"p\",\"enabled\":true,\"importLive\":true,\"importVod\":true,\"useEmbeddedEpg\":true,\"streamFormat\":\"auto\",\"catchupFormat\":\"hls\",\"catchupShiftMinutes\":0}]"},
    "epg_sources": {"t":"str","v":"[{\"id\":\"g\",\"name\":\"Guide\",\"url\":\"https://provider.example/guide.xml.gz\",\"enabled\":true,\"shiftMinutes\":0,\"userAgent\":\"\"}]"},
    "favorites_p2": {"t":"str","v":"[\"p|news.us|News\"]"},
    "hidden_channels_p2": {"t":"s","v":["p|other.us|Other"]},
    "custom_groups_p2": {"t":"str","v":"[{\"id\":\"custom:1\",\"name\":\"News\",\"keys\":[\"p|news.us|News\"]}]"},
    "channel_sort": {"t":"str","v":"number"},
    "epg_refresh_hours": {"t":"i","v":12}
  }
}
```

- Each playlist can also carry `userAgent`, `fallbackUserAgent`, discovered `linkServer`/`linkUsername`/`linkPassword`, `catchupTimezone`, `logoSource`, `guideShiftMinutes`, `vodInPlaylist`, `vodSwitchSet`, `dispatcharr`, `guideNameMatch`, `guidesOff`, and add-on or Stalker settings. `url` is the M3U URL. `catchupFormat` is a transport preference (`""`, `hls` or `ts`), not a URL template.
- **Profiles:** profile 1 uses unsuffixed keys and other profiles add `_pN`. Sharing settings can use `_all` and `_p1`, and there are versioned `settings_share_v1_*` entries. Sources, renames and numbers, guide overrides and parental controls are normally shared. Favourites, hidden channels/groups/playlists, custom groups, group and channel order, channel copies and On Demand preferences are normally per profile.
- `group_order` is a JSON array. `channel_order` and `channel_copies` map a group ID to channel keys. `epg_overrides` maps a channel key to `sourceId + U+0001 + xmltvId`. Copies are stored in the cloud as plain keys and rebuilt locally as `key + "\ncopy:" + groupId`.
- There is no overall version field. The endpoint version, the revision and per-key wire versions are separate. (`data/LiveTvPreferences.kt:96–353,994–1008,2329–2336,2391–2409,2435–2472,2737–2810,2875–2896`; `../settings/sharing/SharingLiveRouting.kt:5–25`; `sync/CloudSpotTags.kt:7–63`; `sync/SyncParts.kt:7–23,130–169`.)

### When it syncs

- **On start or sign-in:** it fetches the cloud copy. A fresh TV restores it automatically. If both a local and a cloud setup exist, the user is asked to choose, combine, or decide later. A local-only setup prompts a backup.
- **While sync is on:** it syncs on demand, 8 seconds after a settings change, and every 15 minutes. It does a three-way merge against the last agreed copy, with explicit removal IDs, and retries conflicts up to three times. All eight sync parts are on by default; turning one off keeps both the local and cloud values.
- **On sign-out:** sync stops and local data stays. Google Drive backup is separate. (`sync/LiveTvCloudSync.kt:127–183,270–280,424–454,505–550`; `sync/LiveTvDriveSync.kt:493–645`.)

## 2. What stays on the device

No downloaded channel list, guide data or images is synced. Export clears playlist status, error and count fields, the detected `serverTimezone` and `catchupNoHlsSince`, plus guide status, count and fallback user agent (the playlist's `fallbackUserAgent` is kept). Also never synced: last and previous channel, last group, recents, On Demand import times, quality badges, developer tools, recording settings, passthrough, buffer settings, frame rate, aspect mode, remote buttons, and the sync switches and base copy. `recent_groups` is separate and is not on the exclusion list. (`data/LiveTvPreferences.kt:80–94,307–312,2329–2336,2823–2841`; `sync/DeviceSettingsBackup.kt:7–18,49–55`; `sync/LiveTvCloudSync.kt:668–677,778–789`.)

## 3. Playlists and channel identity

- **M3U:** read as UTF-8 line by line, skipping a BOM, trimming lines, matching directives case-insensitively, ignoring comments, and requiring `#EXTINF` before the URL.
  - **Name:** the text after the first unquoted comma, else `tvg-name`, else `Channel`.
  - **Attributes:** `tvg-id`, `tvg-name`, `tvg-logo` or `logo`.
  - **Group:** `group-title` or `#EXTGRP`, first `;` part only, else `Uncategorized`.
  - **Number:** `tvg-chno`, `channel-number` or `tvg-num`.
  - **Embedded guide URLs:** comma-separated `url-tvg`, `x-tvg-url` or `tvg-url`.
  - **Catch-up:** header defaults, overridden per entry by `catchup`/`catchup-type`, `catchup-source`, `catchup-days`/`tvg-rec`/`timeshift`, and `catchup-correction` in fractional hours. The default is one day.
  - **Shift:** `tvg-shift` in hours, rounded to minutes, ±24 h allowed. (`data/M3uParser.kt:49–137,264–324,341–407`.)
- **Xtream:**
  - **Login:** `GET {base}/player_api.php?username={u}&password={p}` checks `user_info` and reads `server_info` and the allowed formats.
  - **Channel list:** `&action=get_live_categories`, then `&action=get_live_streams`. Streams map `epg_channel_id`, `name`, `stream_icon`, `category_id`, `num` and language; `tv_archive=="1"` means catch-up type `xc` with the archive duration (or 1 day).
  - **Fallback:** if the API fails for a reason other than a login error, it loads `{base}/get.php?username={u}&password={p}&type=m3u_plus&output=ts` instead.
  - **Per-channel archive info:** `&action=get_simple_data_table&stream_id={id}`. (`model/LiveTvModels.kt:182–208`; `data/LiveTvRepository.kt:1930–1960,4170–4244,4324–4388`.)
- **Channel key:** `playlistId|tvgId-or-empty|name`, with `#2`, `#3` and so on for collisions. The group ID is the title with one playlist, or `playlistId::title` with several. Channels are numbered in provider order unless overridden. Duplicate stations can be folded while keeping alternate feeds.
- **Memory on big playlists:** Xtream JSON is streamed straight to a temporary gzipped M3U. The reader adds one entry at a time to the final list, skips VOD before creating objects, uses a bitset to drop stray entries, shares headers, reuses unchanged parts of the source, and caches the compiled channel list. (`data/LiveTvRepository.kt:1100–1240,2670–2800,4324–4388`; `data/PlaylistChannelTail.kt`; `ui/LiveTvViewModel.kt:2187–2335`.)

## 4. Guide (XMLTV)

- **Sources:** enabled manual URLs, `xmltv.php?username={u}&password={p}` for Xtream, and embedded URLs when enabled. Duplicate URLs and logins are merged. Manual guides have explicit IDs; embedded ones are `auto_` + SHA-1 of the URL. `guidesOff` turns guides off per playlist.
- **Download and parse:** downloads are streamed to disk with ETag/Last-Modified, keeping the previous good copy. Gzip is detected by magic bytes. The parser is a pull parser; times become epoch milliseconds with their offsets (UTC if none). Only matched or manually chosen channels are kept, rows are written to SQLite in batches, and each guide's full channel list is dropped after matching.
- **Retention and refresh:** 24 h back and 3 days ahead by default. Refresh runs on start and on 30-minute stale checks, by default every 24 h for playlists and 12 h for guides (minimum one hour), or by hand. (`data/LiveTvRepository.kt:205–215,827–904,2510–2595,2987–3002,3144–3166,3780–3880,4795–4805,4851`; `data/XmltvParser.kt:43–149,442–469`; `data/EpgDatabase.kt`; `model/LiveTvModels.kt:546–549`.)
- **Matching:** a case-insensitive exact `tvg-id` match first. Otherwise it compares normalized names (`tvg-name`, channel name, XMLTV display names, ID, ID stem) for equality, with no fuzzy distance. Normalization strips region prefixes, brackets, quality tokens and punctuation, and folds fancy letters. Name matches are limited by country.
- **Priority:** a manual override or None wins; then real listings over ones that are 80% or more placeholders; then an ID match; then coverage; then source order.
- **Time shifts:** guide and source shifts apply when stored, `tvg-shift` per channel, and the global guide offset on display. All are reversed for replay before adding catch-up shifts. (`data/LiveTvRepository.kt:2485–2496,2941–3051,3293–3345,3406–3410,4924–4960`; `ui/LiveTvViewModel.kt:922–944`.)

## 5. Catch-up URLs

`S`, `E` and `N` are the corrected start, end and current times in epoch seconds, and `D = max(60, E − S)`. The correction applies to start and end, not to the current time. Only shows that have started and are within the archive window qualify, and filler schedules never do. Playback asks for up to three hours past the show and corrects for the replay's whole-minute seek lead. (`data/CatchupUrlBuilder.kt:15–67`; `ui/LiveTvViewModel.kt:876–892,922–958`.)

| Mode | URL |
|---|---|
| `xc`, `xtream` | `{base}/timeshift/{u}/{p}/{max(1,floor(D/60))}/{yyyy-MM-dd:HH-mm}/{id}{ext}{query}`, taken from `[live/]u/p/id[.ext]`. Uses the server's time zone, else the device's. `.m3u8` if HLS is preferred, else the original extension or `.ts`. |
| `flussonic`, `flussonic-hls`, `flussonic-ts`, `fs` | From `{host}/{stream}/{file}{query}`: for HLS or no file, `{host}/{stream}/{file stem or index}-{S}-{D}.m3u8{query}`; otherwise `{host}/{stream}/timeshift_abs-{S}.ts{query}`. |
| `shift`, `timeshift` | `liveUrl + ("&" if it has a query, else "?") + "utc=" + S + "&lutc=" + N`. With no source, it first tries the Xtream guess. |
| `append` | `liveUrl + fill(source)`; none if there is no source. |
| `default` | No source: Xtream guess, then shift. HTTP source: `fill(source)`. Other source: `liveUrl + fill(source)`. |
| Other or custom | `fill(source)`; none if there is no source. |

- **Placeholders:** `fill` accepts `{x}` and `${x}` for start (`utc`, `start`), end (`utcend`, `end`), current (`lutc`, `now`, `timestamp`), `duration` and `offset = N − S`.
- **Integer division:** `duration:n` and `offset:n`.
- **Times:** `:Y-m-d…` formats are UTC, except in the server's time zone for Xtream-style paths. Bare `{Y}{m}{d}{H}{M}{S}` use the server or device clock.
- **Fallbacks:** flip the extension; shorten to the aired or show length; try `{base}/streaming/timeshift.php?username={u}&password={p}&stream={id}&start={stamp}&duration={minutes}`; or use a UTC stamp when the time zone is unknown. The form that works is remembered. (`data/CatchupUrlBuilder.kt:70–160,183–284`.)

## 6. Live playback

- **URLs:** Xtream live is `{base}/live/{u}/{p}/{id}.{ext}`, TS or HLS as chosen; Auto means TS unless the account only allows HLS. For M3U, Auto leaves the URL as it is, and an explicit choice rewrites only the forms it knows.
- **Headers:** taken from `EXTVLCOPT`, `EXTHTTP` JSON, Kodi header properties and URL `|k=v&…` suffixes. `EXTINF` headers win. The source's user agent fills a missing channel one; otherwise an Android TV Chrome user agent is used. A VLC user agent is the fallback on some playlist or guide failures.
- **Recovery:** before reconnecting, it tries format repair, another MIME type and a decoder fallback. Retries wait `min(2 s × attempt, 10 s)`, up to eight times, and the count resets once playback is ready. There is also a stall watchdog.
- **Backup feeds:** after a second failed attempt it can switch to the same station from another feed, preferring other playlists. Hidden channels and groups still count as candidates; locked or incompatible feeds don't, and no key or URL is tried twice. (`model/LiveTvModels.kt:188–195`; `data/M3uParser.kt:85–129,277–294`; `data/LiveTvRepository.kt:3929–3985,4239–4244,4903–4907`; `player/LiveTvPlaybackController.kt:2611,2744–2802,2945–3040,3231`; `ui/LiveTvViewModel.kt:490–538`.)

## 7. On Demand (Xtream movies and series)

- **Lists:** the same `player_api.php` with `get_vod_categories`/`get_vod_streams` and `get_series_categories`/`get_series`, with an optional `category_id` fallback. Items are stored in SQLite.
- **Details:** `get_vod_info&vod_id=…` and `get_series_info&series_id=…`, reading `info` and `episodes[season]` sorted by season and episode.
- **Playback URLs:** movies are `/movie/{u}/{p}/{id}.{ext}`, episodes `/series/{u}/{p}/{episodeId}.{ext}`; the default extension is `mp4`. M3U movies can be imported too.
- **Screens:** rows by provider and category, with filters, search and optional folding of duplicates. Items become Nuvio `MetaPreview`s matched via addons or TMDB/IMDb. Matched items open Nuvio's detail page; others get a provider dialog or play directly. IPTV copies can also appear among normal stream choices. (`ondemand/OnDemandRepository.kt:407–480,593–750,922–1009`; `ondemand/OnDemandViewModel.kt:130–207,479–510,1432–1448,1912–2045`; `ondemand/OnDemandStreams.kt`; `ondemand/OnDemandHomeScreen.kt`.)

## 8. Size and what ports

The `livetv` package is 123,367 lines in total: `sync` 3,262, `data` 15,386, `model` 1,774, `ui` 19,989, `player` 7,596 and `ondemand` 13,180.

Rough Android sources behind each phase-1 area (they overlap):

| Area | Lines |
|---|---|
| Sync and preferences | 4–6k |
| Playlist loading | 1–2k |
| Guide | 4–6k |
| Catch-up | about 0.7–1k |
| Live playback layer | about 7.6k |
| On Demand (including downloads) | about 13.2k |

The logic carries over as behaviour: the settings format and profiles, parsing, channel keys, grouping, sorting and matching, time and URL formulas, and the recovery steps. Everything Android-specific gets replaced: DataStore, SQLite, OkHttp, the XML and JSON readers, the Compose screens and focus handling, Media3 playback, and background work.

# Catching up with Nuvio + IPTV 1.2.0 for Android TV

**Goal:** the Samsung and LG app looks and works like [Nuvio + IPTV 1.2.0](https://github.com/homelessbrian/NuvioPlusIPTV/releases/tag/1.2.0) (2026-12-21), wherever a Samsung or LG TV can do the same.

**Decided on 2026-12-22:** Live TV gets Android's new guide. The TiviMate-style guides come back later, perhaps offered to Brian as a choice of look. They are kept on two branches: `livetv-tivimate-grid` (Brian's screen with TiviMate's grid, shipped in 1.7.1) and `livetv-tivimate-guide` (the full TiviMate-style guide).

## What 1.2.0 has, and what happens to it here

| Android 1.2.0                                                                                                     | Here                                                                                                                                         | Status                  |
| ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| Nuvio 1.2.0-beta.9: launch screen, library statuses, subtitle sync panel, faster pages, tracking and player fixes | Comes from NuvioMedia's own smart TV app, 1.8.0 and later                                                                                    | Merged                  |
| New Live TV: Channels and Guide tabs, info panel, search by what's on, Detailed Rows, past shows, Fix match       | Port                                                                                                                                         | Merged, not on a TV yet |
| Backup servers, channel lineup, Sports Hub Only playlists                                                         | Port                                                                                                                                         | Merged, not on a TV yet |
| New play bar, channel overlay, Backups list, More menu                                                            | Port                                                                                                                                         | Merged, not on a TV yet |
| New Sports: My Sports, game pages, Pick Your Teams, Edit League List, league networks                             | Port                                                                                                                                         | Merged, not on a TV yet |
| Sports matching: dotted names, best channel first, remembered channel, hidden groups, league refusals             | Port                                                                                                                                         | Merged, not on a TV yet |
| Live TV on Home (off by default)                                                                                  | Port after the guide; only one video can play at a time on these TVs                                                                         | To do                   |
| Calendar with pictures and a Week view                                                                            | Port                                                                                                                                         | To do                   |
| Playback webhooks                                                                                                 | Port; the TV must be able to reach Home Assistant from the app                                                                               | To do                   |
| On Demand and Tidy View (Xtream movies and shows)                                                                 | Our app never had On Demand, so this is a new section (step 6 of the [phase 1 plan](phase1-plan.md))                                         | To do                   |
| NuTube                                                                                                            | Its own project. It uses YouTube's private interface, which the TV can only reach through the companion service. Test that on both TVs first | To do                   |
| Music                                                                                                             | Its own project, with the same YouTube question. No background play: these TVs stop an app you leave                                         | To do                   |
| Recordings, Downloads, own music files on USB                                                                     | Not possible: no storage for a TV app to record to                                                                                           | Left out                |
| Update channel (Stable, Beta)                                                                                     | We publish one kind of release                                                                                                               | Left out                |

## Known differences from Android in what's ported

- **Search by what's on** only knows listings the TV has already loaded. An M3U playlist's guide loads whole. An Xtream login's guide loads a few channels at a time, so a show on a channel you haven't scrolled past may not be found.
- **Play bar:** one style (Android has several), and the Backups list can't be reordered. Reminders pop up during full-screen playback only.
- **Game page:** before kick-off, Android also shows form, table position, win chance and the last meeting at the top.
- **Sports:** two of the five card designs (Gradient, Split); no UFC poster, trailers or highlights row; no Stalker catch-up; no TheSportsDB data that needs Brian's server.
- **Fix match** has no year box. Less common countries show a two-letter badge instead of a flag.

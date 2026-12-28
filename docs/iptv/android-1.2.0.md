# Catching up with Nuvio + IPTV 1.2.0 for Android TV

**Goal:** the Samsung and LG app looks and works like [Nuvio + IPTV 1.2.0](https://github.com/homelessbrian/NuvioPlusIPTV/releases/tag/1.2.0) (2026-12-21), wherever a Samsung or LG TV can do the same.

**Decided on 2026-12-22:** Live TV gets Android's new guide. The TiviMate-style guides come back later, perhaps offered to Brian as a choice of look. They are kept on two branches: `livetv-tivimate-grid` (Brian's screen with TiviMate's grid, shipped in 1.7.1) and `livetv-tivimate-guide` (the full TiviMate-style guide).

## What 1.2.0 has, and what happens to it here

| Android 1.2.0                                                                                                     | Here                                                                                                                                                                                                                                                                                                             | Status               |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Nuvio 1.2.0-beta.9: launch screen, library statuses, subtitle sync panel, faster pages, tracking and player fixes | Comes from NuvioMedia's own smart TV app, 1.8.0 and later                                                                                                                                                                                                                                                        | Merged               |
| Start screen: "+ IPTV" joins the Nuvio logo                                                                       | Port                                                                                                                                                                                                                                                                                                             | Done, tried on an LG |
| New Live TV: Channels and Guide tabs, info panel, search by what's on, Detailed Rows, past shows, Fix match       | Port                                                                                                                                                                                                                                                                                                             | Done, tried on an LG |
| Backup servers, channel lineup, Sports Hub Only playlists                                                         | Port                                                                                                                                                                                                                                                                                                             | Done, tried on an LG |
| New play bar, channel overlay, Backups list, More menu                                                            | Port                                                                                                                                                                                                                                                                                                             | Done, tried on an LG |
| New Sports: My Sports, game pages, Pick Your Teams, Edit League List, league networks                             | Port                                                                                                                                                                                                                                                                                                             | Done, tried on an LG |
| Sports matching: dotted names, best channel first, remembered channel, hidden groups, league refusals             | Port                                                                                                                                                                                                                                                                                                             | Done, tried on an LG |
| Live TV on Home (off by default)                                                                                  | Ported: Live TV and Sports rows, added from the Home catalog order screen, in Modern, Classic and Grid. Differences: games don't show their channel, the top of Home shows no picture or score for a live card, Grid shows 15 cards a row, and listings are read for up to 1,000 channels, 6 hours ahead         | Done, tried on an LG |
| Calendar with pictures and a Week view                                                                            | Ported: Agenda, Week and Month, channels from the Live TV guide, and followed teams' games. Not ported: the Following and Hidden tabs, the Movies filter (this calendar only tracks series) and the Options menu. Xtream logins only match channels whose guide has already been read                            | Done, tried on an LG |
| Playback webhooks                                                                                                 | Port; the TV must be able to reach Home Assistant from the app                                                                                                                                                                                                                                                   | To do                |
| On Demand and Tidy View (Xtream movies and shows)                                                                 | Our app never had On Demand, so this is a new section (step 6 of the [phase 1 plan](phase1-plan.md))                                                                                                                                                                                                             | To do                |
| NuTube                                                                                                            | Ported for LG (webOS 5 and later), off until turned on in Settings: topic pages, search, channels, quality up to 4K, captions, speed and SponsorBlock, without an account. Not ported yet: signing in, subscriptions, playlists, Shorts, comments, live chat, chapters and search suggestions. Hidden on Samsung | Done, tried on an LG |
| Music                                                                                                             | Its own project, with the same YouTube question. No background play: these TVs stop an app you leave                                                                                                                                                                                                             | To do                |
| Recordings, Downloads, own music files on USB                                                                     | Not possible: no storage for a TV app to record to                                                                                                                                                                                                                                                               | Left out             |
| Update channel (Stable, Beta)                                                                                     | We publish one kind of release                                                                                                                                                                                                                                                                                   | Left out             |

## Known differences from Android in what's ported

- **One playlist at a time** in the guide. Android can show several together.
- **One live picture at a time** in Multiview on most of these TVs: the highlighted pane plays, the others show the score.
- **Clock:** follows the TV's region. Android's new screens always use a 12-hour clock.
- **Program times** in the guide are off until you turn them on, as in a fresh install of Android.
- **Search by what's on** only knows listings the TV has already loaded. An M3U playlist's guide loads whole. An Xtream login's guide loads a few channels at a time, so a show on a channel you haven't scrolled past may not be found.
- **Player:** no Record button and no audio delay slider, because these TVs don't offer either to apps. Your own channel groups aren't in the player's group list. Reminders pop up during full-screen playback only.
- **UFC and PFL** events load for the past 5 weeks and the next 9.
- **Sports:** two of the five card designs (Gradient, Split); no Stalker catch-up; no TheSportsDB data that needs Brian's server.
- **Channel Order** in Sports lists the playlist Live TV is on, Sports Hub Only playlists and sports add-ons. Other playlists aren't searched for games. There's no Group By choice: the playlist or add-on always counts before quality.
- **Fix match** has no year box. Less common countries show a two-letter badge instead of a flag.

## NuTube on LG

- YouTube is asked through the app's helper service. Videos come as HLS and play through hls.js, whatever the player setting says: the LG's own HLS player stalls on YouTube after a few seconds.
- HDR videos play in SDR.
- Each video keeps one kind of picture: VP9, or H.264 for live. On an LG G2, changing quality from one to the other froze the video.
- On that TV (2026-12-28) a 4K 60 fps video played for about 45 seconds, with a jump ahead, without dropping a frame. Pages took about 3 seconds to open and videos 2 to 5 seconds to start.
- Credits are in [MEDIA_CREDITS.md](../../MEDIA_CREDITS.md).

## How it was checked

Every ported screen was compared side by side with the real 1.2.0 app, in a desktop browser with made-up channels.

On an LG TV (2026-12-23), with a playlist of about 16,000 channels, these worked: the start screen, the guide and its preview, full-screen playback, changing channels, the channel list, My Sports, All Events, League Networks, the UFC page, a finished game's page and its highlights, and one channel in Multiview.

Not tried on a TV yet:

- Game Autoplay, and the game list in Multiview (no games were live)
- two channels at once in Multiview
- the player's Backups list
- the guide returning to the channel you were just watching

On a 2019 Samsung (Tizen 5.0), Live TV, Sports games in the window and full screen, collections and film playback have been used since. The rest of the list above hasn't been checked there.

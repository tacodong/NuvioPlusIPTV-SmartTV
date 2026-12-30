# Differences from Android TV: status and handoff

For whoever picks this up next. On December 29, 2026 the Samsung and LG app (1.12.0, `d89964fb`) was compared with every numbered part of the Android TV app, by reading the code.

- **Full results:** [Samsung and LG pages](https://github.com/tacodong/nuvio-fork-features/blob/main/features/app-reference/samsung-lg/README.md) in nuvio-fork-features. They list totals, each part's status and the code behind it.
- **What to follow:** the [Android TV pages](https://github.com/tacodong/nuvio-fork-features/tree/main/features/app-reference/android-tv). Read a screen's page before changing that screen here.
- **When you change something:** update its row in the Samsung and LG pages and the table below.

## Bugs

All nine were fixed in code in [pull request 20](https://github.com/tacodong/NuvioPlusIPTV-SmartTV/pull/20), after 1.12.0. Five have been checked on a TV (LG G2, December 29 and 30, 2026): the Sports filter (1), the player clock in 12 and 24 hours (4), pinned scores in a channel and over a show (6), Focus Glow on and off (7) and the hidden Usenet settings (8). The other four need something that TV doesn't have; see below. "Before" is how 1.12.0 behaves.

| #   | Before                                                           | Now                                                                               | Where                                              |
| --- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------- | -------------------------------------------------- |
| 1   | Sports: "Only Games on My Channels" did nothing.                 | Games none of your channels show are left out. Results and games you follow stay. | `sportsPage.js`                                    |
| 2   | Guide: the Category and Episode numbers switches did nothing.    | Both are read from XMLTV guides.                                                  | `xmltvParser.js`                                   |
| 3   | Clearing an M3U playlist's guide link kept the old link.         | The link is cleared on that TV.                                                   | `liveTvScreen.js` (`saveForm`)                     |
| 4   | The Live TV player showed 12-hour times on a 24-hour TV.         | It follows the TV until the switch is changed, like the guide.                    | `liveTvGuideDisplay.js` (`use12HourClock`)         |
| 5   | Tracking: Ratings said "Off" with Trakt chosen.                  | It says Trakt.                                                                    | `trackingSettingsMethods.js`                       |
| 6   | Scores pinned on the game page and in the player were two lists. | One list of up to three, drawn by the player only.                                | `sportsLive.js` (`pins`), `sportsPlayerOverlay.js` |
| 7   | The collection Focus Glow switch did nothing.                    | The highlighted card glows in Modern and Grid.                                    | `collectionGlow.js`, `components-16.css`           |
| 8   | Usenet engine settings were shown but had no effect.             | Hidden on Samsung and LG. Saved values are kept.                                  | `usenetResolver.js` (`hasUsenetEngineSettings`)    |
| 9   | MDBList: a connected account gave no ratings.                    | A typed key is used first, then the account.                                      | `mdbListRepository.js` (`ratingsCredential`)       |

### Try on a TV

- Category and episode numbers in the guide (2): needs a playlist with an XMLTV guide. The playlist on the LG tested uses Xtream's short listings, which have neither.
- Clearing a guide link (3): needs an M3U playlist with a guide link.
- The Tracking Ratings label (5): needs Trakt connected. The Ratings row is hidden with no rating service connected, as it was there.
- MDBList ratings (9): needs an account connected and no key typed.
- The player's times on a 24-hour TV with the guide's 24-hour switch never changed.

How two of the checks were done: Focus Glow off was set in memory only, and the pinned score came from an upcoming game made to look live, since none was live.

**Testing tips for the LG**

- Only one task can use the TV at a time. On December 29 the app kept going to the background (`document.hidden` is true) because a Roku on the same TV was being tested and took the screen. Check `document.hidden` before each step: simulated keys and screen changes stall while it's true.
- Send a simulated key's `keyup` to whatever is focused at that moment. If the `keydown` removed the element, a `keyup` sent to that element is lost and the next Back is ignored. That is the test's fault, not the app's.

### Seen on the LG, not fixed

- Player opened from Sports: the "Games · Multiview" hint covers part of the clock.
- NuTube cards say "Resume", but the video starts from the beginning.

### NuTube and Music: "This video stopped loading"

Found and fixed on December 30, 2026. YouTube's video links only work from the internet address that asked for them. The helper asks over IPv4, but a TV that also has IPv6 fetches the video over IPv6, and YouTube answers 403. Asking over IPv6 isn't the answer: YouTube wants a sign-in for some videos there. So after a 403, NuTube and Music get the video through the helper, which always uses IPv4 (`youtubeVideo.js`, `services/youtube-video.cjs`). On the LG this carried 4K at about 150 Mbps.

### Still different after the fixes

- Focus Glow takes its color from the collection's name. Android uses the artwork, whose pixels a TV web page can't read from other sites.
- The hidden Usenet settings need support in the TV's own engine before they can come back.
- The UFC page lists every event, even with "Only Games on My Channels" on.
- A guide link isn't part of Live TV sync, so clearing or changing it on one TV doesn't change another.
- Category and episode numbers come from XMLTV guides only, not from Xtream's own short listings.
- If MDBList says "too many requests", Home's top title can stay without ratings until Home loads again.

### Reported while reading, not confirmed

Check each one before changing anything.

- Usenet "Hide duplicates" seems to be read by nothing.
- A title page that fails to load has no Retry and shows Italian text (`metaDetailsScreenMethods-03-load-detail.js`).
- Live TV search mentions On Demand, which this app doesn't have.
- Subtitle Defaults also resets the subtitle delay.
- Turning off Sports in the menu can silence score alerts; those alerts can also ignore Score Delay.
- Delete confirmations highlight Delete first.
- Simkl's sort is labelled "Trakt Order".
- "Watch replay" can appear for a show that's still on.

## Missing features

Not started. The owner decides what to build. The largest are recording and downloads, On Demand from playlists, live pause and rewind, remote button changes, channel order and guide matching, reminders from the guide, settings search, start page and menu choices, Sports catch-up replays and spreads, Home's error messages with Retry, VPN and backups.

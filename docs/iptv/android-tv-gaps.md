# Differences from Android TV: status and handoff

For whoever picks this up next. On December 29, 2026 the Samsung and LG app (1.12.0, `d89964fb`) was compared with every numbered part of the Android TV app, by reading the code.

- **Full results:** [Samsung and LG pages](https://github.com/tacodong/nuvio-fork-features/blob/main/features/app-reference/samsung-lg/README.md) in nuvio-fork-features. They list totals, each part's status and the code behind it.
- **What to follow:** the [Android TV pages](https://github.com/tacodong/nuvio-fork-features/tree/main/features/app-reference/android-tv). Read a screen's page before changing that screen here.
- **When you change something:** update its row in the Samsung and LG pages and the table below.

## Bugs

All nine were fixed in code in [pull request 20](https://github.com/tacodong/NuvioPlusIPTV-SmartTV/pull/20), after 1.12.0. Only Focus Glow has been seen working on a TV (LG G2, December 29, 2026); the rest are untested there. "Before" is how 1.12.0 behaves.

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

- Sports with "Only Games on My Channels" on; pin a score from a game page, then open a channel and a film.
- Turn Focus Glow off for a collection; its cards should stop glowing. On works.
- MDBList ratings with an account connected and no key typed.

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

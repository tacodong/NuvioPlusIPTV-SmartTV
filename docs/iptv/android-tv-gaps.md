# Differences from Android TV: status and handoff

For whoever picks this up next. On December 29, 2026 the Samsung and LG app (1.12.0, `d89964fb`) was compared with every numbered part of the Android TV app, by reading the code.

- **Full results:** [Samsung and LG pages](https://github.com/tacodong/nuvio-fork-features/blob/main/features/app-reference/samsung-lg/README.md) in nuvio-fork-features. They list totals, each part's status and the code behind it.
- **What to follow:** the [Android TV pages](https://github.com/tacodong/nuvio-fork-features/tree/main/features/app-reference/android-tv). Read a screen's page before changing that screen here.
- **When you change something:** update its row in the Samsung and LG pages and the table below.

## Bugs

All nine were fixed in code in [pull request 20](https://github.com/tacodong/NuvioPlusIPTV-SmartTV/pull/20), after 1.12.0. Three have been checked on a TV (LG G2, December 29, 2026): the Sports filter (1), a pinned score in a channel (6) and Focus Glow on (7). The rest are untested there. "Before" is how 1.12.0 behaves.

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

- A score pinned from a game page should also show during a film. It works in a channel opened from Sports.
- The player's times with the guide set to 24-hour, and on a 24-hour TV with that switch never changed. With the guide set to 12-hour they match.
- Category and episode numbers in the guide, clearing a guide link, the Tracking Ratings label and the hidden Usenet settings. The Ratings row only appears with Trakt, Simkl or MDBList connected; it was missing on the profile tested.
- Turn Focus Glow off for a collection; its cards should stop glowing. On works.
- MDBList ratings with an account connected and no key typed.

**Testing tips for the LG**

- The app often went to the background (`document.hidden` is true) soon after opening, from 2 seconds to 6 minutes, with nobody using the TV. The cause isn't known. Check `document.hidden` before each step: simulated keys and screen changes stall while it's true. Closing the app and launching it again brings it back, though not always for long. Later that day it opened in the background six times in a row, each time before any key was sent, so the simulated keys aren't the cause. Nothing found in the app's code sends it there. LG's tools (`ares-device`) can't capture this TV's whole screen, so look at the TV to see what's in front.
- Send a simulated key's `keyup` to whatever is focused at that moment. If the `keydown` removed the element, a `keyup` sent to that element is lost and the next Back is ignored. That is the test's fault, not the app's.

### Seen on the LG, not fixed

- Player opened from Sports: the "Games · Multiview" hint covers part of the clock.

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

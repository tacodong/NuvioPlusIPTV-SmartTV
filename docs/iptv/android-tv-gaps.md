# Differences from Android TV: status and handoff

For whoever picks this up next. On December 29, 2026 the Samsung and LG app (1.12.0, `d89964fb`) was compared with every numbered part of the Android TV app, by reading the code.

- **Full results:** [Samsung and LG pages](https://github.com/tacodong/nuvio-fork-features/blob/main/features/app-reference/samsung-lg/README.md) in nuvio-fork-features. They list totals, each part's status and the code behind it.
- **What to follow:** the [Android TV pages](https://github.com/tacodong/nuvio-fork-features/tree/main/features/app-reference/android-tv). Read a screen's page before changing that screen here.
- **When you change something:** update its row in the Samsung and LG pages and the table below.

## Bugs

| #   | Problem                                                                                                         | Status |
| --- | --------------------------------------------------------------------------------------------------------------- | ------ |
| 1   | Sports: "Only Games on My Channels" is saved, but nothing reads it.                                             | Open   |
| 2   | Guide: the Category and Episode numbers switches do nothing, because the guide readers never keep those values. | Open   |
| 3   | Playlists: clearing an M3U playlist's guide link keeps the old link.                                            | Open   |
| 4   | Live TV player: 12-hour times on a 24-hour TV until the clock switch is changed.                                | Open   |
| 5   | Tracking: the Ratings row says "Off" when Trakt is chosen.                                                      | Open   |
| 6   | Sports: scores pinned on the game page and in the player are two separate lists.                                | Open   |
| 7   | Collections: the Focus Glow switch does nothing.                                                                | Open   |
| 8   | Usenet: engine settings are shown on Samsung and LG but never sent to the engine.                               | Open   |
| 9   | MDBList: a connected account gives no ratings; only a typed key does.                                           | Open   |

## Missing features

Not started. The owner decides what to build. The largest are recording and downloads, On Demand from playlists, live pause and rewind, remote button changes, channel order and guide matching, reminders from the guide, settings search, start page and menu choices, Sports catch-up replays and spreads, Home's error messages with Retry, VPN and backups.

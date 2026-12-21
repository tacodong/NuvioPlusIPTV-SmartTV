// Sports (Nuvio + IPTV): the Sports hub's ways into Multiview (Android
// SportsTopBar's grid button "Multiview" and the game page's
// "▦  Multiview" action under YOUR CHANNELS).

import { registerSports } from "../sportsExtensions.js";
import { SportsWatchLaunch, resolveMatch } from "../../../../livetv/sports/sportsWatch.js";
import { openSportsMultiview } from "./sportsMultiviewRoute.js";

// Material "GridView" (24x24).
const GRID_ICON =
  "M3 3v8h8V3H3zm6 6H5V5h4v4zm-6 4v8h8v-8H3zm6 6H5v-4h4v4zm4-16v8h8V3h-8zm6 6h-4V5h4v4zm-6 4v8h8v-8h-8zm6 6h-4v-4h4v4z";

registerSports("topButtons", {
  id: "multiview",
  order: 10,
  buttons: (host) => [
    {
      key: "multiview",
      label: "Multiview",
      icon: GRID_ICON,
      press() {
        // What's playing in the video window starts in P1.
        const playing = host.playing?.();
        SportsWatchLaunch.request(2, playing?.channel?.id || null, playing?.eventId || null);
        openSportsMultiview({});
      }
    }
  ]
});

registerSports("gameActions", {
  id: "multiview",
  order: 40,
  buttons(ev, host) {
    const matches = host.matches().get(ev.id) || [];
    if (!matches.length) return [];
    return [
      {
        key: "multiview",
        label: "▦  Multiview",
        press() {
          const best = resolveMatch(matches, null);
          SportsWatchLaunch.request(2, best ? best.channel.id : null, ev.id);
          openSportsMultiview({});
        }
      }
    ];
  }
});

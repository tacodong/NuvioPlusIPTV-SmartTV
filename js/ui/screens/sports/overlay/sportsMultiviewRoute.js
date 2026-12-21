// Sports (Nuvio + IPTV): opens Multiview as its own route ("sportsMultiview")
// so the player's pipeline is released first (one decoder is the portable
// baseline). The route and its screen element are added the first time
// Multiview opens, so the router and the app shell stay as upstream has
// them. If the coordinator prefers, the same can be a static entry in
// router.js (`sportsMultiview: SportsMultiviewScreen`) and a
// `<div id="sportsMultiview" class="screen">` in renderAppShell.js.

import { Router } from "../../../navigation/routerState.js";
import { SportsMultiviewScreen } from "./sportsMultiviewScreen.js";

export const MULTIVIEW_ROUTE = "sportsMultiview";

export function ensureMultiviewRoute() {
  if (!document.getElementById(MULTIVIEW_ROUTE)) {
    const node = document.createElement("div");
    node.id = MULTIVIEW_ROUTE;
    node.className = "screen";
    (document.getElementById("app") || document.body).appendChild(node);
  }
  if (Router.routes && !Router.routes[MULTIVIEW_ROUTE])
    Router.routes[MULTIVIEW_ROUTE] = SportsMultiviewScreen;
  return Boolean(Router.routes?.[MULTIVIEW_ROUTE]);
}

/**
 * From the player: the player is dropped from history (Back from Multiview
 * plays the highlighted pane full screen again). From Sports: Back returns.
 */
export function openSportsMultiview(params = {}) {
  if (!ensureMultiviewRoute()) return false;
  void Router.navigate(
    MULTIVIEW_ROUTE,
    params,
    params.fromPlayer ? { dropCurrentRoute: true } : {}
  );
  return true;
}

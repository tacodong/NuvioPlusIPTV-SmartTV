// Sports (Nuvio + IPTV): the features plugged into the hub (each registers
// itself; see sportsExtensions.js). One import per feature.

import { SportsFollows } from "../../../livetv/sports/sportsFollows.js";
import "./mysports/mySports.js";
import "./replays/sportsReplaysExtension.js";
import { setTablesFollowsReader } from "./tables/sportsTables.js";
import "./gametabs/gameTabs.js";
import "./overlay/sportsOverlayExtension.js";
import "./channels/sportsChannels.js";

// Tables marks and lists the teams and leagues you follow.
setTablesFollowsReader(() => SportsFollows.get());

// Live TV (Nuvio + IPTV): the channels watched last in a playlist, newest
// first. The guide's Recents group and the player share this list.

import { LiveTvChannelPrefs } from "./liveTvChannelPrefs.js";

const LIMIT = 50;

export const LiveTvRecents = {
  ids(sourceId) {
    return LiveTvChannelPrefs.get(sourceId, "layout", "recents").ids || [];
  },
  note(sourceId, channelId) {
    if (!sourceId || !channelId) return;
    const ids = this.ids(sourceId);
    if (ids[0] === channelId) return;
    LiveTvChannelPrefs.update(sourceId, "layout", "recents", {
      ids: [channelId, ...ids.filter((id) => id !== channelId)].slice(0, LIMIT)
    });
  },
  clear(sourceId) {
    if (this.ids(sourceId).length)
      LiveTvChannelPrefs.update(sourceId, "layout", "recents", { ids: [] });
  }
};

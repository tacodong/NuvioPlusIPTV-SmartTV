// NuTube and Music (fork): fetches YouTube's playlists for hls.js through the
// app's helper service, because YouTube only gives them to its own pages.
import { readThroughHelper } from "./youtubeClient.js";
import { tidyMasterPlaylist } from "./youtubePlaylist.js";

function playlistStats() {
  return {
    aborted: false,
    loaded: 0,
    retry: 0,
    total: 0,
    chunkCount: 0,
    bwEstimate: 0,
    loading: { start: 0, first: 0, end: 0 },
    parsing: { start: 0, end: 0 },
    buffering: { start: 0, first: 0, end: 0 }
  };
}

/** hls.js asks this for playlists. */
export function PlaylistLoader() {
  this.stats = playlistStats();
  this.context = null;
  this.stopped = false;
}
PlaylistLoader.prototype = {
  load(context, _config, callbacks) {
    const stats = this.stats;
    this.context = context;
    stats.loading.start = performance.now();
    readThroughHelper(context.url).then(
      (text) => {
        if (this.stopped) return;
        const data = tidyMasterPlaylist(text);
        stats.loading.first = performance.now();
        stats.loading.end = stats.loading.first;
        stats.loaded = data.length;
        stats.total = data.length;
        callbacks.onSuccess({ url: context.url, data, code: 200 }, stats, context, null);
      },
      (error) => {
        if (this.stopped) return;
        callbacks.onError(
          { code: Number(error?.status || 0), text: String(error?.message || "") },
          context,
          null,
          stats
        );
      }
    );
  },
  abort() {
    this.stopped = true;
    this.stats.aborted = true;
  },
  destroy() {
    this.stopped = true;
  },
  getCacheAge() {
    return null;
  },
  getResponseHeader() {
    return null;
  }
};

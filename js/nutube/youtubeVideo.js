// NuTube and Music (fork): when YouTube refuses the TV's own requests for a video,
// gets it through the app's helper service instead (services/youtube-video.cjs says
// why). Fetching it directly is faster, so that is always tried first.
import { WebOsPluginService } from "../platform/webos/webosPluginService.js";

const RELAY = "http://127.0.0.1:2721/youtube-video?url=";
// The TV stops a helper nobody has called for about 5 seconds, even mid-download.
const AWAKE_MS = 2000;
const IDLE_MS = 30000;

let relaying = false;
let timer = null;
let usedAt = 0;
let awake = null;

function keepAwake() {
  usedAt = Date.now();
  if (timer) return awake;
  awake = WebOsPluginService.health().catch(() => {});
  timer = setInterval(() => {
    if (Date.now() - usedAt > IDLE_MS) {
      clearInterval(timer);
      timer = null;
    } else void WebOsPluginService.health().catch(() => {});
  }, AWAKE_MS);
  return awake;
}

/**
 * For each hls.js error: true when YouTube refused a piece of the video and it should
 * be started again, through the helper from now on. Only once, until the app restarts.
 */
export function switchToHelper(data) {
  if (relaying || data?.type !== "networkError" || !data.frag) return false;
  if (Number(data.response?.code) !== 403) return false;
  relaying = true;
  return true;
}

/** hls.js calls this before each request for video or sound. */
export async function openVideoRequest(xhr, url) {
  if (!relaying || !/^https:\/\/[^/]+\.googlevideo\.com\/videoplayback/.test(url)) return;
  await keepAwake();
  xhr.open("GET", RELAY + encodeURIComponent(url), true);
}

// Live TV (fork): an LG stops a helper service nobody has called for about 5 seconds.
// Requests to the helper's web address don't count, only calls through the TV itself,
// so a phone page would vanish while its QR code was still on screen.
import { WebOsPluginService } from "./webosPluginService.js";

const AWAKE_MS = 2000;

/** Starts the helper if needed and keeps it running until the returned function is called. */
export async function keepHelperAwake() {
  if (!WebOsPluginService.isAvailable()) return () => {};
  const call = () => WebOsPluginService.health().catch(() => {});
  const timer = setInterval(call, AWAKE_MS);
  await call();
  return () => clearInterval(timer);
}

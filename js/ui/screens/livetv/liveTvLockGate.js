// Live TV (fork): every way to start a locked channel ends here. The playback
// params say which channel is locked; they only come back, without the mark,
// once its PIN was entered.
import { requestUnlock } from "./liveTvPinPrompt.js";

export function isLockedParams(params) {
  return Boolean(params?.lockedChannelId);
}

export async function unlockParams(params) {
  if (!isLockedParams(params)) return params;
  const { lockedSourceId, lockedChannelId, lockedChannel, ...open } = params;
  const channel = lockedChannel || { id: lockedChannelId };
  // Without the channel's category its lock can't be checked: stay closed.
  if (!lockedChannel || lockedChannel.id !== lockedChannelId) return null;
  return (await requestUnlock(lockedSourceId, channel)) ? open : null;
}

// Player and Guide use the same archive URL candidates.
import { Router } from "../../ui/navigation/routerState.js";
import { LiveTvRepository } from "./liveTvRepository.js";

export function catchUpAction(source, channel, programme) {
  const now = Date.now();
  const params = LiveTvRepository.archivePlaybackParams(source, channel, programme, { now });
  if (!params) return null;
  return {
    label: programme.end > now ? "Watch from the beginning" : "Watch replay",
    run: () => Router.navigate("player", params)
  };
}

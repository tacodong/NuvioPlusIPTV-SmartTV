// Live TV (fork): NuTube and Music share most of their code, so they load together.
import { MusicScreen } from "../ui/screens/music/musicScreen.js";
import { NuTubeScreen } from "../ui/screens/nutube/nutubeScreen.js";

const registry =
  typeof globalThis !== "undefined" && globalThis.NuvioRouteChunks
    ? globalThis.NuvioRouteChunks
    : null;

if (!registry || typeof registry.register !== "function") {
  throw new Error("Nuvio route chunk runtime is not available");
}

registry.register("nutube", { NuTubeScreen });
registry.register("music", { MusicScreen });

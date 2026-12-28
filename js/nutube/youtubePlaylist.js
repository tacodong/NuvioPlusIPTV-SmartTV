// NuTube (fork): tidies YouTube's list of qualities before hls.js reads it.

const MIN_FRAME_RATE = 10;

function attribute(line, name) {
  const match = new RegExp(`[:,]${name}=("[^"]*"|[^,]*)`).exec(line);
  return match ? match[1].replace(/"/g, "") : "";
}

/**
 * Leaves out the slideshow versions (1 picture a second), which automatic
 * quality would pick, and HDR, which YouTube always offers in SDR as well.
 */
export function tidyMasterPlaylist(text) {
  const lines = String(text || "").split(/\r?\n/);
  if (!lines.some((line) => line.startsWith("#EXT-X-STREAM-INF"))) return String(text || "");
  const out = [];
  let kept = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith("#EXT-X-STREAM-INF")) {
      const rate = Number(attribute(line, "FRAME-RATE") || 30);
      const range = attribute(line, "VIDEO-RANGE") || "SDR";
      if (rate < MIN_FRAME_RATE || range !== "SDR") {
        i += 1; // its address
        continue;
      }
      kept += 1;
    }
    out.push(line);
  }
  return kept ? out.join("\n") : String(text);
}

/**
 * The number YouTube calls a quality by: a wide 1920x960 film is still "1080p",
 * and so is an upright 1080x1920 video.
 */
export function qualityHeight(level) {
  const width = Number(level?.width || 0);
  const height = Number(level?.height || 0);
  if (width && width < height) return width;
  return Math.max(height, Math.round((width * 9) / 16));
}

/** One entry per height, best first: [{ height, level }]. */
export function qualityChoices(levels) {
  const best = {};
  (levels || []).forEach((level, index) => {
    const height = qualityHeight(level);
    if (!height) return;
    if (!best[height] || Number(level.bitrate) > best[height].bitrate)
      best[height] = { height, level: index, bitrate: Number(level.bitrate) || 0 };
  });
  return Object.keys(best)
    .map((height) => best[height])
    .sort((a, b) => b.height - a.height)
    .map(({ height, level }) => ({ height, level }));
}

/** The level for a preferred height: that height, else the best one under it. */
export function levelForHeight(levels, height) {
  if (!height) return -1;
  const choices = qualityChoices(levels);
  const found = choices.find((choice) => choice.height <= height) || choices[choices.length - 1];
  return found ? found.level : -1;
}

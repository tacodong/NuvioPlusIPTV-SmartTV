// NuTube (fork): tidies YouTube's list of qualities before hls.js reads it.

const MIN_FRAME_RATE = 10;

function attribute(line, name) {
  const match = new RegExp(`[:,]${name}=("[^"]*"|[^,]*)`).exec(line);
  return match ? match[1].replace(/"/g, "") : "";
}

function codecOf(line) {
  const match = /(avc1|vp09|av01)/.exec(attribute(line, "CODECS"));
  return match ? match[1] : "";
}

/**
 * Leaves out the slideshow versions (1 picture a second), which automatic
 * quality would pick, and HDR, which YouTube always offers in SDR as well.
 *
 * Also keeps one kind of video only: VP9, or H.264 when that goes higher (live).
 * An LG G2 freezes when a video changes from one to the other, and hls.js never
 * leaves the kind it started with, so H.264 would hold it at 1080p.
 */
export function tidyMasterPlaylist(text) {
  const lines = String(text || "").split(/\r?\n/);
  const top = {};
  const usable = (line) => {
    const rate = Number(attribute(line, "FRAME-RATE") || 30);
    return rate >= MIN_FRAME_RATE && (attribute(line, "VIDEO-RANGE") || "SDR") === "SDR";
  };
  lines.forEach((line) => {
    if (!line.startsWith("#EXT-X-STREAM-INF") || !usable(line)) return;
    const codec = codecOf(line);
    const [width, height] = attribute(line, "RESOLUTION").split("x").map(Number);
    top[codec] = Math.max(top[codec] || 0, width * height || 0);
  });
  if (!Object.keys(top).length) return String(text || "");
  const keep = ["vp09", "avc1", "av01", ""].reduce((best, codec) =>
    (top[codec] || 0) > (top[best] || 0) ? codec : best
  );
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.startsWith("#EXT-X-STREAM-INF") && !(usable(line) && codecOf(line) === keep)) {
      i += 1; // its address
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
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

// Android CatchupUrlBuilder.kt: provider URL templates and replay alternatives.
const DAY = 86400000;
const XTREAM = /^(https?:\/\/[^?#\s]+?)\/(?:live\/)?([^/]+)\/([^/]+)\/(\d+)(\.[a-z0-9]+)?(\?.*)?$/i;
const REPLAY =
  /^(https?:\/\/[^?#\s]+?)\/timeshift\/([^/]+)\/([^/]+)\/(\d+)\/([0-9-]+:[0-9-]+)\/(\d+)(\.[a-z0-9]+)?(\?.*)?$/i;

const pad = (n) => (n < 10 ? `0${n}` : String(n));
function parts(ms, zone) {
  const time = new Date(ms);
  if (zone && zone !== "UTC") {
    try {
      // formatToParts isn't available on the oldest TVs. en-GB with these
      // fields has a fixed numeric order, and a midnight of 00, not 24.
      const text = new Intl.DateTimeFormat("en-GB", {
        timeZone: zone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      }).format(time);
      const n = text.match(/\d+/g);
      if (n?.length === 6) return { Y: n[2], m: n[1], d: n[0], H: n[3], M: n[4], S: n[5] };
    } catch (_) {
      /* Fall back to UTC for unsupported zones, as Android does. */
    }
    zone = "UTC";
  }
  const at = (name) => time[`get${zone === "UTC" ? "UTC" : ""}${name}`]();
  return {
    Y: String(at("FullYear")),
    m: pad(at("Month") + 1),
    d: pad(at("Date")),
    H: pad(at("Hours")),
    M: pad(at("Minutes")),
    S: pad(at("Seconds"))
  };
}

function formatted(pattern, ms, zone) {
  const values = parts(ms, zone);
  return pattern.replace(/[YmdHMS]/g, (token) => values[token]);
}

export function isCatchupAvailable(channel, programme, now = Date.now()) {
  const start = programme?.start;
  return Boolean(
    channel?.catchup &&
    !programme?.channelNameSchedule &&
    Number.isFinite(start) &&
    start < now &&
    now - start <= Math.max(1, Number(channel.catchup.days) || 0) * DAY
  );
}

export function fillCatchupTemplate(template, start, end, now, duration, serverTimezone) {
  const values = {
    utc: start,
    start,
    timestamp: now,
    utcend: end,
    end,
    lutc: now,
    now,
    duration,
    offset: now - start
  };
  const zone = /\/timeshift\/|timeshift\.php/i.test(template) ? serverTimezone || "UTC" : "UTC";
  const bare = parts(start * 1000, serverTimezone);
  return template.replace(/\$?\{([a-z]+|[YmdHMS])(?::([^}]+))?\}/g, (literal, key, pattern) => {
    if (!Object.prototype.hasOwnProperty.call(values, key)) return bare[key] || literal;
    if (!pattern) return String(values[key]);
    if (key === "duration" || key === "offset")
      return /^\d+$/.test(pattern)
        ? String(Math.trunc(values[key] / Math.max(1, Number(pattern))))
        : literal;
    return formatted(pattern, values[key] * 1000, zone);
  });
}

export function buildCatchupUrl(
  liveUrl,
  info,
  startMs,
  endMs,
  { now = Date.now(), preferHls = false, serverTimezone } = {}
) {
  if (!liveUrl || !info) return null;
  const correction = Math.trunc((Number(info.correctionHours) || 0) * 3600000);
  const start = Math.trunc((startMs + correction) / 1000);
  const end = Math.trunc((endMs + correction) / 1000);
  const nowSec = Math.trunc(now / 1000);
  const duration = Math.max(60, end - start);
  const source = info.source || "";
  const fill = (template) =>
    fillCatchupTemplate(template, start, end, nowSec, duration, serverTimezone);
  const shift = () => `${liveUrl}${liveUrl.includes("?") ? "&" : "?"}utc=${start}&lutc=${nowSec}`;
  const xtream = () => {
    const match = XTREAM.exec(liveUrl);
    if (!match) return null;
    const [, host, user, pass, id, ext, query] = match;
    const stamp = formatted("Y-m-d:H-M", start * 1000, serverTimezone);
    return `${host}/timeshift/${user}/${pass}/${Math.max(1, Math.floor(duration / 60))}/${stamp}/${id}${preferHls ? ".m3u8" : ext || ".ts"}${query || ""}`;
  };
  switch (info.type) {
    case "append":
      return source ? liveUrl + fill(source) : null;
    case "default":
      return !source
        ? xtream() || shift()
        : /^http/i.test(source)
          ? fill(source)
          : liveUrl + fill(source);
    case "shift":
    case "timeshift":
      return (!source && xtream()) || shift();
    case "xc":
    case "xtream":
      return xtream();
    case "fs":
    case "flussonic":
    case "flussonic-hls":
    case "flussonic-ts": {
      const match = /^(https?:\/\/[^/]+)\/(.*)\/([^/?]*)(\?.*)?$/i.exec(liveUrl);
      if (!match) return null;
      const [, host, stream, file, query] = match;
      const replay =
        !file || file.endsWith(".m3u8")
          ? `${file.slice(0, -5) || "index"}-${start}-${duration}.m3u8`
          : `timeshift_abs-${start}.ts`;
      return `${host}/${stream}/${replay}${query || ""}`;
    }
    default:
      return source ? fill(source) : null;
  }
}

export function catchupAlternatives(url, { serverTimezone, showMinutes, airedMinutes } = {}) {
  const match = REPLAY.exec(url);
  if (!match)
    return /\/timeshift\/.*\.m3u8(?:\?|$)/i.test(url)
      ? [url.replace(/\.m3u8(?=\?|$)/i, ".ts")]
      : [];
  const [, host, user, pass, minutes, stamp, id, ext, query] = match;
  const same = ext || ".ts";
  const alternate = same.toLowerCase() === ".m3u8" ? ".ts" : ".m3u8";
  const path = (length, time, format) =>
    `${host}/timeshift/${user}/${pass}/${length}/${time}/${id}${format}${query || ""}`;
  const out = new Set([path(minutes, stamp, alternate)]);
  [airedMinutes, showMinutes].forEach((value) => {
    const length = Math.max(1, value);
    if (length < Number(minutes)) {
      out.add(path(length, stamp, same));
      out.add(path(length, stamp, alternate));
    }
  });
  out.add(
    `${host}/streaming/timeshift.php?username=${user}&password=${pass}&stream=${id}&start=${stamp}&duration=${minutes}`
  );
  if (!serverTimezone) {
    const [y, m, d, h, min] = stamp.split(/[:-]/).map(Number);
    const other = formatted("Y-m-d:H-M", +new Date(y, m - 1, d, h, min), "UTC");
    if (other !== stamp) out.add(path(minutes, other, same));
  }
  out.delete(url);
  return Array.from(out);
}

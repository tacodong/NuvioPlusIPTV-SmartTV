// Sports (Nuvio + IPTV): checking one channel's stream on the TV, the web
// version of Android's AndroidSportsChannelProbe.kt (with
// SportsProbeHlsPlaylistParserFactory.kt's one-rendition, one-segment rule).
//
// It asks for the stream the way the player would (the same links and
// headers as LiveTvRepository.playbackParams), reads a little of it and
// stops: an HLS playlist gives its renditions' size and frame rate, then one
// segment is fetched to see that it's really there; an MPEG-TS stream (or
// segment) is read up to 1.5 MB for the picture size (from the H.264 / HEVC /
// MPEG-2 sequence header) and the frame rate (from the video's timestamps).
// HTTP errors and timeouts come back as Unavailable / Unverified. Nothing is
// played, and no link, login or header is ever logged or put in a message.

import {
  PROBE_TIMED_OUT,
  PROBE_UNKNOWN_FORMAT,
  ProbeStatus,
  probeFrameRate,
  probeResult
} from "./sportsProbe.js";

export const PROBE_TIMEOUT_MS = 10000;
export const PROBE_TIMEOUT_RECHECK_MS = 15000;
export const PROBE_MAX_READ_BYTES = 1536 * 1024;
const PLAYLIST_MAX_BYTES = 512 * 1024;
const SEGMENT_PEEK_BYTES = 64 * 1024;
const MAX_ES_BYTES = 512 * 1024;
const WANTED_TIMESTAMPS = 24;
const RATE_LIMIT_FALLBACK_MS = 30000;

export const PROBE_CANCELLED = "SportsProbeCancelled";

// ---- a cancel token ------------------------------------------------------------

export function probeSignal() {
  const listeners = [];
  const signal = {
    cancelled: false,
    onCancel(fn) {
      if (signal.cancelled) fn();
      else listeners.push(fn);
    },
    cancel() {
      if (signal.cancelled) return;
      signal.cancelled = true;
      listeners.splice(0).forEach((fn) => {
        try {
          fn();
        } catch (_) {
          // Cleaning up one request mustn't stop the rest.
        }
      });
    }
  };
  return signal;
}

function cancelled() {
  const error = new Error("Channel check cancelled");
  error.name = PROBE_CANCELLED;
  return error;
}

// ---- reading bytes ----------------------------------------------------------------

function byteAt(text, i) {
  return text.charCodeAt(i) & 0xff;
}

function retryAfterMs(value, now) {
  const text = String(value || "").trim();
  if (/^\d+$/.test(text)) return Math.max(1000, Number(text) * 1000);
  const at = Date.parse(text);
  if (Number.isFinite(at) && at > now) return at - now;
  return RATE_LIMIT_FALLBACK_MS;
}

// GET url, handing each new piece of the body (one byte per character) to
// consume(chunk) until it returns true, the body ends, maxBytes is reached,
// the deadline passes or the check is cancelled. The connection is dropped
// as soon as the check has what it needs.
export function readStream(
  createXhr,
  url,
  headers,
  { deadline, now = Date.now, signal, maxBytes, consume = () => false }
) {
  return new Promise((resolve) => {
    let xhr;
    try {
      xhr = createXhr();
    } catch (_) {
      resolve({ status: 0, error: true });
      return;
    }
    let offset = 0;
    let settled = false;
    let timer = null;
    const out = {
      status: 0,
      retryAfterMs: 0,
      finalUrl: url,
      bytes: 0,
      complete: false,
      stopped: false,
      timedOut: false,
      cancelled: false,
      error: false
    };
    const finish = (how) => {
      if (settled) return;
      settled = true;
      if (timer != null) clearTimeout(timer);
      if (how) out[how] = true;
      out.bytes = offset;
      xhr.onreadystatechange = null;
      xhr.onprogress = null;
      xhr.onerror = null;
      xhr.onload = null;
      if (!out.complete) {
        try {
          xhr.abort();
        } catch (_) {
          // Already closed.
        }
      }
      resolve(out);
    };
    const pump = () => {
      if (settled) return;
      let text = "";
      try {
        text = xhr.responseText || "";
      } catch (_) {
        return;
      }
      if (text.length <= offset) return;
      const end = Math.min(text.length, maxBytes);
      const chunk = text.slice(offset, end);
      offset = end;
      let enough = false;
      try {
        enough = consume(chunk);
      } catch (_) {
        enough = true;
      }
      if (enough) finish("stopped");
      else if (offset >= maxBytes) finish("stopped");
    };
    const readStatus = () => {
      if (out.status) return;
      try {
        out.status = Number(xhr.status) || 0;
        if (xhr.responseURL) out.finalUrl = xhr.responseURL;
        if (out.status === 429)
          out.retryAfterMs = retryAfterMs(xhr.getResponseHeader("Retry-After"), now());
      } catch (_) {
        out.status = 0;
      }
    };
    try {
      xhr.open("GET", url, true);
      if (typeof xhr.overrideMimeType === "function")
        xhr.overrideMimeType("text/plain; charset=x-user-defined");
      Object.keys(headers || {}).forEach((name) => {
        try {
          xhr.setRequestHeader(name, headers[name]);
        } catch (_) {
          // A header this browser won't send (User-Agent on some): the player can't send it either.
        }
      });
    } catch (_) {
      finish("error");
      return;
    }
    xhr.onreadystatechange = () => {
      if (settled) return;
      const state = xhr.readyState;
      if (state >= 2) {
        readStatus();
        if (out.status >= 400) {
          finish(null);
          return;
        }
      }
      if (state === 3) pump();
      if (state === 4) {
        pump();
        if (!settled) {
          if (!out.status) finish("error");
          else {
            out.complete = true;
            finish(null);
          }
        }
      }
    };
    xhr.onprogress = pump;
    xhr.onerror = () => {
      readStatus();
      finish("error");
    };
    signal?.onCancel(() => finish("cancelled"));
    const wait = Math.max(0, deadline - now());
    timer = setTimeout(() => {
      pump();
      finish("timedOut");
    }, wait);
    try {
      xhr.send();
    } catch (_) {
      finish("error");
    }
  });
}

// ---- HLS playlists --------------------------------------------------------------

function attributes(text) {
  const out = {};
  const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g;
  let m = re.exec(text);
  while (m) {
    out[m[1]] = m[2].charAt(0) === '"' ? m[2].slice(1, -1) : m[2];
    m = re.exec(text);
  }
  return out;
}

export function resolveUrl(base, ref) {
  const target = String(ref || "").trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return target;
  const baseText = String(base || "");
  const origin = (/^([a-z][a-z0-9+.-]*:\/\/[^/?#]*)/i.exec(baseText) || [])[1] || "";
  if (target.slice(0, 2) === "//")
    return `${(/^([a-z][a-z0-9+.-]*:)/i.exec(baseText) || [])[1] || "http:"}${target}`;
  if (target.charAt(0) === "/") return origin + target;
  const path = baseText.replace(/[?#].*$/, "");
  const dir = path.slice(0, path.lastIndexOf("/") + 1);
  const parts = (dir.slice(origin.length) + target).split("/");
  const clean = [];
  parts.forEach((part, i) => {
    if (part === "..") {
      if (clean.length > 1) clean.pop();
    } else if (part !== "." || i === parts.length - 1) clean.push(part === "." ? "" : part);
  });
  return origin + clean.join("/");
}

const VIDEO_CODEC = /^(avc|hvc|hev|mp4v|vp0?9|av01|dvh|dva)/i;
const AUDIO_CODEC = /^(mp4a|ac-3|ec-3|opus|mp3|fla)/i;

// A playlist's renditions (master) or its media (media playlist).
export function parsePlaylist(text) {
  const lines = String(text || "")
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);
  const variants = [];
  const segments = [];
  let pendingVariant = null;
  let gap = false;
  let sawInf = false;
  let key = { method: "NONE", format: "" };
  let map = false;
  lines.forEach((raw) => {
    const line = raw.trim();
    if (!line) return;
    if (line.charAt(0) === "#") {
      if (line.indexOf("#EXT-X-STREAM-INF:") === 0) {
        const a = attributes(line.slice(18));
        const res = /^(\d+)x(\d+)$/i.exec(a.RESOLUTION || "");
        const codecs = String(a.CODECS || "")
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean);
        pendingVariant = {
          uri: "",
          width: res ? Number(res[1]) : 0,
          height: res ? Number(res[2]) : 0,
          frameRate: Number(a["FRAME-RATE"]) || 0,
          bandwidth: Number(a.BANDWIDTH) || 0,
          video: codecs.some((c) => VIDEO_CODEC.test(c)),
          audioOnly: codecs.length > 0 && codecs.every((c) => AUDIO_CODEC.test(c))
        };
      } else if (line.indexOf("#EXTINF:") === 0) sawInf = true;
      else if (line.indexOf("#EXT-X-GAP") === 0) gap = true;
      else if (line.indexOf("#EXT-X-MAP:") === 0) map = true;
      else if (line.indexOf("#EXT-X-KEY:") === 0 || line.indexOf("#EXT-X-SESSION-KEY:") === 0) {
        const a = attributes(line.slice(line.indexOf(":") + 1));
        key = {
          method: String(a.METHOD || "NONE").toUpperCase(),
          format: String(a.KEYFORMAT || "")
        };
      }
      return;
    }
    if (pendingVariant) {
      pendingVariant.uri = line;
      variants.push(pendingVariant);
      pendingVariant = null;
    } else if (sawInf) {
      if (!gap) segments.push({ uri: line });
      gap = false;
      sawInf = false;
    }
  });
  return { master: variants.length > 0, variants, segments, key, map };
}

// The rendition to check: the biggest picture (that's what the badge
// promises), then the smoothest, then the most data. Trick-play renditions
// are separate tags, so they never show up here.
export function chooseVariant(variants) {
  let options = variants.filter((v) => v.height > 0 || v.video);
  if (!options.length) options = variants.filter((v) => !v.audioOnly);
  if (!options.length) return null;
  return options
    .slice()
    .sort(
      (a, b) => b.height - a.height || b.frameRate - a.frameRate || b.bandwidth - a.bandwidth
    )[0];
}

function isProtectedKey(key) {
  if (!key || key.method === "NONE") return false;
  if (key.method === "AES-128" && (!key.format || key.format === "identity")) return false;
  return true;
}

// ---- MPEG-TS ---------------------------------------------------------------------

class Bits {
  constructor(bytes) {
    this.bytes = bytes;
    this.pos = 0;
  }

  bit() {
    const byte = this.bytes[this.pos >> 3];
    if (byte === undefined) throw new Error("short");
    const value = (byte >> (7 - (this.pos & 7))) & 1;
    this.pos += 1;
    return value;
  }

  bits(n) {
    let value = 0;
    for (let i = 0; i < n; i += 1) value = value * 2 + this.bit();
    return value;
  }

  skip(n) {
    this.pos += n;
  }

  ue() {
    let zeros = 0;
    while (this.bit() === 0) {
      zeros += 1;
      if (zeros > 31) throw new Error("bad");
    }
    return Math.pow(2, zeros) - 1 + this.bits(zeros);
  }

  se() {
    const k = this.ue();
    return k % 2 ? (k + 1) / 2 : -k / 2;
  }
}

// The NAL unit's body without its emulation prevention bytes.
function rbsp(bytes, start, end) {
  const out = [];
  let zeros = 0;
  for (let i = start; i < end; i += 1) {
    const b = bytes[i];
    if (zeros >= 2 && b === 3) {
      zeros = 0;
      continue;
    }
    out.push(b);
    zeros = b === 0 ? zeros + 1 : 0;
  }
  return out;
}

const HIGH_PROFILES = [100, 110, 122, 244, 44, 83, 86, 118, 128, 138, 139, 134, 135];

export function parseH264Sps(body) {
  const r = new Bits(body);
  const profile = r.bits(8);
  r.skip(16);
  r.ue();
  let chroma = 1;
  if (HIGH_PROFILES.indexOf(profile) !== -1) {
    chroma = r.ue();
    if (chroma === 3) r.skip(1);
    r.ue();
    r.ue();
    r.skip(1);
    if (r.bit()) {
      const lists = chroma !== 3 ? 8 : 12;
      for (let i = 0; i < lists; i += 1) {
        if (!r.bit()) continue;
        const size = i < 6 ? 16 : 64;
        let last = 8;
        let next = 8;
        for (let j = 0; j < size; j += 1) {
          if (next !== 0) next = (last + r.se() + 256) % 256;
          last = next === 0 ? last : next;
        }
      }
    }
  }
  r.ue();
  const pocType = r.ue();
  if (pocType === 0) r.ue();
  else if (pocType === 1) {
    r.skip(1);
    r.se();
    r.se();
    const cycle = r.ue();
    for (let i = 0; i < cycle; i += 1) r.se();
  }
  r.ue();
  r.skip(1);
  const widthMbs = r.ue() + 1;
  const heightMaps = r.ue() + 1;
  const frameMbsOnly = r.bit();
  if (!frameMbsOnly) r.skip(1);
  r.skip(1);
  let left = 0;
  let right = 0;
  let top = 0;
  let bottom = 0;
  if (r.bit()) {
    left = r.ue();
    right = r.ue();
    top = r.ue();
    bottom = r.ue();
  }
  const subW = chroma === 1 || chroma === 2 ? 2 : 1;
  const subH = chroma === 1 ? 2 : 1;
  const cropX = chroma === 0 ? 1 : subW;
  const cropY = (chroma === 0 ? 1 : subH) * (2 - frameMbsOnly);
  return {
    width: widthMbs * 16 - cropX * (left + right),
    height: (2 - frameMbsOnly) * heightMaps * 16 - cropY * (top + bottom)
  };
}

export function parseHevcSps(body) {
  const r = new Bits(body);
  r.skip(4);
  const subLayers = r.bits(3);
  r.skip(1);
  // profile_tier_level
  r.skip(96);
  const profilePresent = [];
  const levelPresent = [];
  for (let i = 0; i < subLayers; i += 1) {
    profilePresent.push(r.bit());
    levelPresent.push(r.bit());
  }
  if (subLayers > 0) for (let i = subLayers; i < 8; i += 1) r.skip(2);
  for (let i = 0; i < subLayers; i += 1) {
    if (profilePresent[i]) r.skip(88);
    if (levelPresent[i]) r.skip(8);
  }
  r.ue();
  const chroma = r.ue();
  if (chroma === 3) r.skip(1);
  let width = r.ue();
  let height = r.ue();
  if (r.bit()) {
    const subW = chroma === 1 || chroma === 2 ? 2 : 1;
    const subH = chroma === 1 ? 2 : 1;
    width -= subW * (r.ue() + r.ue());
    height -= subH * (r.ue() + r.ue());
  }
  return { width, height };
}

const STREAM_TYPES = { 0x01: "mpeg2", 0x02: "mpeg2", 0x1b: "h264", 0x24: "hevc" };

// Reads an MPEG-TS stream as it arrives (one byte per character).
export class TsAnalyzer {
  constructor() {
    this.pending = "";
    this.synced = false;
    this.invalid = false;
    this.packets = 0;
    this.pmtPid = -1;
    this.videoPid = -1;
    this.codec = "";
    this.timestamps = [];
    this.es = [];
    this.scanFrom = 0;
    this.width = 0;
    this.height = 0;
    this.videoPayloads = 0;
  }

  push(chunk) {
    this.pending += chunk;
    if (!this.synced) {
      const at = this.findSync();
      if (at < 0) {
        if (this.pending.length > 188 * 8) this.invalid = true;
        return;
      }
      this.pending = this.pending.slice(at);
      this.synced = true;
    }
    let pos = 0;
    const text = this.pending;
    while (text.length - pos >= 188) {
      if (byteAt(text, pos) !== 0x47) {
        // Lost the packet rhythm: look for it again.
        this.pending = text.slice(pos + 1);
        this.synced = false;
        this.push("");
        return;
      }
      this.packet(text, pos);
      pos += 188;
    }
    this.pending = text.slice(pos);
  }

  findSync() {
    const text = this.pending;
    for (let i = 0; i < 188 && i + 376 < text.length; i += 1) {
      if (
        byteAt(text, i) === 0x47 &&
        byteAt(text, i + 188) === 0x47 &&
        byteAt(text, i + 376) === 0x47
      )
        return i;
    }
    return -1;
  }

  packet(s, p) {
    this.packets += 1;
    const b1 = byteAt(s, p + 1);
    const start = (b1 & 0x40) !== 0;
    const pid = ((b1 & 0x1f) << 8) | byteAt(s, p + 2);
    const control = (byteAt(s, p + 3) >> 4) & 3;
    let off = 4;
    if (control & 2) off += 1 + byteAt(s, p + 4);
    if (!(control & 1) || off >= 188) return;
    const from = p + off;
    const to = p + 188;
    if (pid === 0 && start) this.readPat(s, from, to);
    else if (pid === this.pmtPid && start) this.readPmt(s, from, to);
    else if (pid === this.videoPid) this.readVideo(s, from, to, start);
  }

  section(s, from, to) {
    const at = from + 1 + byteAt(s, from);
    if (at + 3 > to) return null;
    const length = ((byteAt(s, at + 1) & 0x0f) << 8) | byteAt(s, at + 2);
    return { at, end: Math.min(to, at + 3 + length - 4) };
  }

  readPat(s, from, to) {
    const sec = this.section(s, from, to);
    if (!sec) return;
    for (let i = sec.at + 8; i + 4 <= sec.end; i += 4) {
      const program = (byteAt(s, i) << 8) | byteAt(s, i + 1);
      if (program !== 0) {
        this.pmtPid = ((byteAt(s, i + 2) & 0x1f) << 8) | byteAt(s, i + 3);
        return;
      }
    }
  }

  readPmt(s, from, to) {
    const sec = this.section(s, from, to);
    if (!sec || this.videoPid >= 0) return;
    const infoLength = ((byteAt(s, sec.at + 10) & 0x0f) << 8) | byteAt(s, sec.at + 11);
    let i = sec.at + 12 + infoLength;
    while (i + 5 <= sec.end) {
      const type = byteAt(s, i);
      const pid = ((byteAt(s, i + 1) & 0x1f) << 8) | byteAt(s, i + 2);
      const esLength = ((byteAt(s, i + 3) & 0x0f) << 8) | byteAt(s, i + 4);
      if (STREAM_TYPES[type]) {
        this.videoPid = pid;
        this.codec = STREAM_TYPES[type];
        return;
      }
      i += 5 + esLength;
    }
  }

  readVideo(s, from, to, start) {
    let at = from;
    if (start) {
      if (to - at < 9 || byteAt(s, at) !== 0 || byteAt(s, at + 1) !== 0 || byteAt(s, at + 2) !== 1)
        return;
      const flags = byteAt(s, at + 7);
      const headerLength = byteAt(s, at + 8);
      if (flags & 0x80 && at + 14 <= to) {
        const b = (i) => byteAt(s, at + 9 + i);
        const pts =
          ((b(0) >> 1) & 7) * 1073741824 +
          b(1) * 4194304 +
          (b(2) >> 1) * 32768 +
          b(3) * 128 +
          (b(4) >> 1);
        if (this.timestamps.length < 64) this.timestamps.push(Math.round((pts * 100) / 9));
      }
      at += 9 + headerLength;
    }
    this.videoPayloads += 1;
    if (this.height > 0 || this.es.length >= MAX_ES_BYTES) return;
    for (let i = at; i < to; i += 1) this.es.push(byteAt(s, i));
    this.findSequenceHeader();
  }

  findSequenceHeader() {
    const es = this.es;
    for (let i = Math.max(0, this.scanFrom - 3); i + 4 < es.length; i += 1) {
      if (es[i] !== 0 || es[i + 1] !== 0 || es[i + 2] !== 1) continue;
      const head = es[i + 3];
      let end = -1;
      for (let j = i + 4; j + 2 < es.length; j += 1) {
        if (es[j] === 0 && es[j + 1] === 0 && (es[j + 2] === 1 || es[j + 2] === 0)) {
          end = j;
          break;
        }
      }
      // Wait for the rest of it.
      if (end < 0 && es.length - i < 256) {
        this.scanFrom = i;
        return;
      }
      if (end < 0) end = es.length;
      try {
        let size = null;
        if (this.codec === "h264" && (head & 0x1f) === 7) size = parseH264Sps(rbsp(es, i + 4, end));
        else if (this.codec === "hevc" && ((head >> 1) & 0x3f) === 33)
          size = parseHevcSps(rbsp(es, i + 5, end));
        else if (this.codec === "mpeg2" && head === 0xb3 && i + 7 < es.length)
          size = {
            width: (es[i + 4] << 4) | (es[i + 5] >> 4),
            height: ((es[i + 5] & 0x0f) << 8) | es[i + 6]
          };
        if (
          size &&
          size.width > 0 &&
          size.height > 0 &&
          size.width < 16384 &&
          size.height < 16384
        ) {
          this.width = size.width;
          this.height = size.height;
          this.es = [];
          return;
        }
      } catch (_) {
        // A damaged header: the next one may do.
      }
    }
    this.scanFrom = es.length;
  }

  // Enough to tell the picture: its size and a frame rate's worth of times.
  enough() {
    return this.height > 0 && this.timestamps.length >= WANTED_TIMESTAMPS;
  }

  frameRate() {
    return probeFrameRate(this.timestamps);
  }
}

// What a stream's first bytes say it is.
export function sniffFormat(text) {
  const head = String(text || "").replace(/^\uFEFF/, "");
  const trimmed = head.replace(/^\s+/, "");
  if (trimmed.slice(0, 7) === "#EXTM3U") return "hls";
  if (head.length < 4) return "";
  for (let i = 0; i < 188 && i + 376 < head.length; i += 1) {
    if (
      byteAt(head, i) === 0x47 &&
      byteAt(head, i + 188) === 0x47 &&
      byteAt(head, i + 376) === 0x47
    )
      return "ts";
  }
  const box = head.slice(4, 8);
  if (box === "ftyp" || box === "styp" || box === "moof" || box === "sidx") return "mp4";
  if (head.slice(0, 3) === "FLV") return "flv";
  if (head.length < 600) return "";
  return "unknown";
}

// ---- the check ---------------------------------------------------------------------

export function hostOf(url) {
  const m = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(String(url || ""));
  return m ? m[1].replace(/^[^@]*@/, "").toLowerCase() : "";
}

// target: { candidates: [{ url, headers }], protected? }
export function createProbeEngine({
  createXhr = () => new XMLHttpRequest(),
  now = () => Date.now()
} = {}) {
  const cooldowns = new Map(); // provider host -> until (ms)

  function result(status, detail = null, fields = {}) {
    return probeResult(status, { checkedAtMs: now(), detail, ...fields });
  }

  function httpProblem(read) {
    if (read.status === 429)
      return result(ProbeStatus.DEFERRED, "Provider rate limited (HTTP 429)", {
        retryAfterMs: read.retryAfterMs || RATE_LIMIT_FALLBACK_MS
      });
    return result(ProbeStatus.UNAVAILABLE, `HTTP ${read.status}`);
  }

  // A read that didn't give a usable answer.
  function failure(read, sawMedia) {
    if (read.cancelled) throw cancelled();
    if (read.status >= 400) return httpProblem(read);
    if (read.timedOut)
      return result(ProbeStatus.UNVERIFIED, sawMedia ? "Check limit reached" : PROBE_TIMED_OUT);
    return result(ProbeStatus.UNVERIFIED);
  }

  async function readText(url, headers, ctx, maxBytes) {
    let text = "";
    const read = await readStream(createXhr, url, headers, {
      deadline: ctx.deadline,
      now,
      signal: ctx.signal,
      maxBytes,
      consume: (chunk) => {
        text += chunk;
        return false;
      }
    });
    read.text = text;
    return read;
  }

  // Reads media (a TS stream or segment) until the picture is known.
  async function readMedia(url, headers, ctx, first) {
    const ts = new TsAnalyzer();
    let format = first ? first.format : "";
    let head = "";
    const read = await readStream(createXhr, url, headers, {
      deadline: ctx.deadline,
      now,
      signal: ctx.signal,
      maxBytes: ctx.maxBytes,
      consume: (chunk) => {
        if (!format || format === "") {
          head += chunk;
          format = sniffFormat(head);
          if (!format) return false;
          if (format !== "ts") return true;
          ts.push(head);
          head = "";
        } else if (format === "ts") ts.push(chunk);
        return ts.invalid || ts.enough();
      }
    });
    if (!format && head) format = sniffFormat(head) || (read.complete ? "unknown" : "");
    return { read, format, ts };
  }

  function mediaResult(read, format, ts, known) {
    if (format === "ts" && !ts.invalid && ts.packets > 0) {
      const width = ts.width || known?.width || 0;
      const height = ts.height || known?.height || 0;
      const rate = ts.frameRate() || known?.frameRate || 0;
      return result(ProbeStatus.WORKING, null, { width, height, frameRate: rate });
    }
    if (format === "mp4" || format === "flv")
      return result(ProbeStatus.WORKING, null, {
        width: known?.width || 0,
        height: known?.height || 0,
        frameRate: known?.frameRate || 0
      });
    if (read.status >= 400 || read.cancelled) return failure(read, false);
    if (format === "unknown" || format === "hls" || (read.complete && read.bytes > 0))
      return result(ProbeStatus.UNVERIFIED, PROBE_UNKNOWN_FORMAT);
    return failure(read, false);
  }

  async function checkPlaylist(url, headers, ctx, text, depth) {
    const list = parsePlaylist(text);
    if (list.master) {
      const variant = chooseVariant(list.variants);
      if (!variant || depth > 1) return result(ProbeStatus.UNVERIFIED);
      const known = { width: variant.width, height: variant.height, frameRate: variant.frameRate };
      const next = resolveUrl(url, variant.uri);
      const read = await readText(next, headers, ctx, PLAYLIST_MAX_BYTES);
      if (!read.complete) return failure(read, false);
      if (sniffFormat(read.text) !== "hls")
        return result(ProbeStatus.UNVERIFIED, PROBE_UNKNOWN_FORMAT);
      const out = await checkPlaylist(read.finalUrl || next, headers, ctx, read.text, depth + 1);
      if (out.status === ProbeStatus.WORKING && !(out.height > 0) && known.height > 0)
        return {
          ...out,
          width: known.width,
          height: known.height,
          frameRate: out.frameRate || known.frameRate
        };
      if (out.status === ProbeStatus.WORKING && !(out.frameRate > 0) && known.frameRate > 0)
        return { ...out, frameRate: known.frameRate };
      return out;
    }
    if (!list.segments.length) return result(ProbeStatus.UNVERIFIED);
    if (isProtectedKey(list.key)) return result(ProbeStatus.PROTECTED);
    const segment = resolveUrl(url, list.segments[0].uri);
    // Encrypted or fragmented MP4 media: its being there is what can be told.
    if (list.key.method !== "NONE" || list.map) {
      const peek = await readStream(createXhr, segment, headers, {
        deadline: ctx.deadline,
        now,
        signal: ctx.signal,
        maxBytes: SEGMENT_PEEK_BYTES,
        consume: () => true
      });
      if (peek.bytes > 0 && peek.status < 400 && !peek.cancelled)
        return result(ProbeStatus.WORKING);
      return failure(peek, false);
    }
    const media = await readMedia(segment, headers, ctx, null);
    return mediaResult(media.read, media.format, media.ts, null);
  }

  async function checkUrl(url, headers, ctx) {
    let format = "";
    let head = "";
    let playlistText = "";
    const ts = new TsAnalyzer();
    const read = await readStream(createXhr, url, headers, {
      deadline: ctx.deadline,
      now,
      signal: ctx.signal,
      maxBytes: ctx.maxBytes,
      consume: (chunk) => {
        if (format === "hls") {
          playlistText += chunk;
          return playlistText.length >= PLAYLIST_MAX_BYTES;
        }
        if (format === "ts") {
          ts.push(chunk);
          return ts.invalid || ts.enough();
        }
        head += chunk;
        format = sniffFormat(head);
        if (format === "hls") {
          playlistText = head;
          return false;
        }
        if (format === "ts") {
          ts.push(head);
          return ts.invalid || ts.enough();
        }
        return format !== "";
      }
    });
    if (read.cancelled) throw cancelled();
    if (read.status >= 400) return httpProblem(read);
    if (!format && head) format = sniffFormat(head) || (read.complete ? "unknown" : "");
    if (format === "hls") {
      if (!read.complete && !read.stopped) return failure(read, false);
      return checkPlaylist(read.finalUrl || url, headers, ctx, playlistText, 0);
    }
    return mediaResult(read, format, ts, null);
  }

  return {
    // Checks a channel; one call at a time (the queue sees to it).
    async check(target, { retryTimeout = false, signal = probeSignal(), timeoutMs } = {}) {
      if (target?.protected) return result(ProbeStatus.PROTECTED);
      const candidates = (target?.candidates || []).filter((c) => c && c.url);
      if (!candidates.length) return result(ProbeStatus.UNVERIFIED, "Unsupported format");
      const budget = timeoutMs || (retryTimeout ? PROBE_TIMEOUT_RECHECK_MS : PROBE_TIMEOUT_MS);
      const ctx = { deadline: now() + budget, signal, maxBytes: PROBE_MAX_READ_BYTES };
      let first = null;
      // Like the player: the first link, then its fallbacks.
      for (let i = 0; i < candidates.length; i += 1) {
        if (signal.cancelled) throw cancelled();
        const { url, headers } = candidates[i];
        if (!/^https?:\/\//i.test(url)) {
          first = first || result(ProbeStatus.UNVERIFIED, "Unsupported format");
          continue;
        }
        const provider = hostOf(url);
        if ((cooldowns.get(provider) || 0) > now())
          return result(ProbeStatus.DEFERRED, "Provider rate limited");
        if (now() >= ctx.deadline) break;
        const out = await checkUrl(url, headers || {}, ctx);
        if (out.retryAfterMs > 0) cooldowns.set(provider, now() + out.retryAfterMs);
        if (out.status === ProbeStatus.WORKING || out.status === ProbeStatus.DEFERRED) return out;
        first = first || out;
      }
      return first || result(ProbeStatus.UNVERIFIED, PROBE_TIMED_OUT);
    }
  };
}

// How many connections an Xtream account has open, from its login answer.
// fetchText: xtreamClient's (the same request the playlist uses).
export async function readXtreamUsage(source, fetchText, normalizeServer) {
  if (!source || source.type !== "xtream") return null;
  const url = `${normalizeServer(source.server)}/player_api.php?username=${encodeURIComponent(
    source.username
  )}&password=${encodeURIComponent(source.password)}`;
  const text = await fetchText(url, {
    headers: source.userAgent ? { "User-Agent": String(source.userAgent) } : {},
    timeoutMs: 15000
  });
  const info = JSON.parse(text)?.user_info;
  const max = Number(info?.max_connections) || 0;
  if (!max) return null;
  return { active: Number(info.active_cons) || 0, max };
}

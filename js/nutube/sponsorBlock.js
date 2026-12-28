// NuTube (fork): SponsorBlock, after Android's YouTubeSponsorBlock.kt. Only the
// first characters of a hash are sent, so the service can't tell which video it is.
import { sha256 } from "../core/player/subtitleFonts.js";
import { SPONSOR_CATEGORIES } from "./nutubeSettings.js";

const API = "https://sponsor.ajay.app/api/skipSegments/";
const TIMEOUT_MS = 8000;
/** Don't jump for a sliver at the very end of a segment. */
const MIN_REMAINING = 0.4;

export function hashPrefix(videoId) {
  const bytes = new Uint8Array(String(videoId).length);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = String(videoId).charCodeAt(i);
  return Array.from(sha256(bytes).slice(0, 2))
    .map((byte) => (byte < 16 ? "0" : "") + byte.toString(16))
    .join("");
}

/** This video's parts to skip, from a reply that also covers other videos. */
export function segmentsFor(reply, videoId, categories) {
  const entry = (Array.isArray(reply) ? reply : []).find((item) => item?.videoID === videoId);
  return ((entry && entry.segments) || [])
    .filter(
      (part) =>
        (!part.actionType || part.actionType === "skip") &&
        categories.includes(part.category) &&
        Number(part.segment?.[1]) > Number(part.segment?.[0])
    )
    .map((part) => ({
      start: Number(part.segment[0]),
      end: Number(part.segment[1]),
      category: part.category
    }))
    .sort((a, b) => a.start - b.start);
}

export async function loadSegments(videoId, categories) {
  if (!categories.length) return [];
  const query = encodeURIComponent(JSON.stringify(categories));
  let timer = 0;
  const reply = await Promise.race([
    fetch(`${API}${hashPrefix(videoId)}?categories=${query}`),
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("SponsorBlock timed out")), TIMEOUT_MS);
    })
  ]).finally(() => clearTimeout(timer));
  if (reply.status === 404) return []; // nothing marked
  if (!reply.ok) throw new Error(`SponsorBlock ${reply.status}`);
  return segmentsFor(await reply.json(), videoId, categories);
}

/** Skips each part once, so going back into one to watch it isn't fought. */
export function createSkipper(segments) {
  const skipped = new Set();
  return {
    segments,
    /** The part to jump past at this time, or null. */
    at(seconds) {
      const hit = segments.find(
        (part) =>
          seconds >= part.start && seconds < part.end - MIN_REMAINING && !skipped.has(part.start)
      );
      if (hit) skipped.add(hit.start);
      return hit || null;
    }
  };
}

export function categoryName(id) {
  const found = SPONSOR_CATEGORIES.find(([key]) => key === id);
  return found ? found[1] : "Segment";
}

// M3U / M3U Plus playlist parser for Live TV.
// It walks the text without splitting it into a line array, because a
// provider playlist can be tens of MB and a 2019 TV gives the app ~370 MB.
// Movie and series entries (Xtream /movie/ and /series/ links) are skipped:
// they belong to On Demand, not Live TV.

import { createTextPool, ownChannelText } from "./compactText.js";

const VOD_PATH = /\/(movie|series)\//i;

function readAttributes(header) {
  const attributes = {};
  const pattern = /([A-Za-z0-9_-]+)="([^"]*)"/g;
  let match = pattern.exec(header);
  while (match) {
    attributes[match[1].toLowerCase()] = match[2];
    match = pattern.exec(header);
  }
  return attributes;
}

// The display name follows the first comma that is outside quotes.
function readTitle(extinf) {
  let inQuotes = false;
  for (let index = 0; index < extinf.length; index += 1) {
    const char = extinf.charAt(index);
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      return { header: extinf.slice(0, index), title: extinf.slice(index + 1).trim() };
    }
  }
  return { header: extinf, title: "" };
}

export function parseM3u(text, { includeVod = false } = {}) {
  const source = String(text || "");
  const channels = [];
  const keep = createTextPool();
  let pending = null;
  let pendingGroup = "";
  let pendingAt = 0;
  let skipped = 0;
  let position = 0;
  const length = source.length;

  while (position < length) {
    let end = source.indexOf("\n", position);
    if (end === -1) end = length;
    const lineAt = position;
    let line = source.slice(position, end);
    position = end + 1;
    if (line.charCodeAt(line.length - 1) === 13) line = line.slice(0, -1);
    line = line.trim();
    if (!line) continue;

    if (line.charAt(0) === "#") {
      const upper = line.slice(0, 8).toUpperCase();
      if (upper === "#EXTINF:") {
        const { header, title } = readTitle(line.slice(8));
        const attributes = readAttributes(header);
        pending = {
          name: title || attributes["tvg-name"] || "",
          group: attributes["group-title"] || "",
          logo: attributes["tvg-logo"] || "",
          tvgId: attributes["tvg-id"] || "",
          number: attributes["tvg-chno"] || attributes["channel-number"] || "",
          catchup: attributes.catchup || "",
          catchupDays: attributes["catchup-days"] || attributes["tvg-rec"] || "",
          catchupSource: attributes["catchup-source"] || "",
          catchupCorrection: Number(attributes["catchup-correction"]) || 0
        };
        pendingGroup = "";
        pendingAt = lineAt;
      } else if (upper.slice(0, 8) === "#EXTGRP:") {
        pendingGroup = line.slice(8).trim();
      }
      continue;
    }

    // A URL line closes the pending entry.
    if (!pending) continue;
    if (!includeVod && VOD_PATH.test(line)) {
      pending = null;
      skipped += position - pendingAt;
      continue;
    }
    const entry = pending;
    pending = null;
    const channel = {
      id: `m3u:${channels.length}`,
      name: entry.name || `Channel ${channels.length + 1}`,
      group: keep(entry.group || pendingGroup || ""),
      url: line
    };
    if (entry.logo) channel.logo = entry.logo;
    if (entry.tvgId) channel.tvgId = entry.tvgId;
    if (entry.number) channel.number = entry.number;
    if (entry.catchup || entry.catchupDays) {
      channel.catchup = {
        type: entry.catchup || "default",
        days: Number(entry.catchupDays) || 0,
        source: entry.catchupSource || ""
      };
      if (entry.catchupCorrection) channel.catchup.correctionHours = entry.catchupCorrection;
    }
    channels.push(channel);
  }
  // The channels' text is cut from the download, which costs nothing while the
  // channels are most of it. With lots of movies in there too, copy it out so
  // the download can go.
  if (skipped > length / 4) ownChannelText(channels);
  return channels;
}

// The guide (XMLTV) link a playlist names in its #EXTM3U line, if any.
export function readM3uGuideUrl(text) {
  const head = /^\s*#EXTM3U[^\r\n]*/i.exec(String(text || "").slice(0, 4096));
  if (!head) return "";
  const attributes = readAttributes(head[0]);
  const value = attributes["url-tvg"] || attributes["x-tvg-url"] || attributes["tvg-url"] || "";
  return (
    value
      .split(",")
      .map((entry) => entry.trim())
      .find((entry) => /^https?:\/\//i.test(entry)) || ""
  );
}

export function looksLikeM3u(text) {
  return /^\s*#EXTM3U/i.test(String(text || "").slice(0, 256));
}

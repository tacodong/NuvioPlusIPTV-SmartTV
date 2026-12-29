// Streaming XMLTV reader for the Live TV guide.
// Guides can be tens of MB, so text arrives in chunks and only programmes
// for wanted channels inside a time window are kept, in compact form.

import { createTextPool } from "./compactText.js";

const ENTITY = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXmlText(text) {
  const value = String(text || "");
  if (value.indexOf("&") === -1) return value;
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (match, name) => {
    if (name.charAt(0) === "#") {
      const code =
        name.charAt(1).toLowerCase() === "x"
          ? parseInt(name.slice(2), 16)
          : parseInt(name.slice(1), 10);
      try {
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      } catch (_) {
        return match;
      }
    }
    return Object.prototype.hasOwnProperty.call(ENTITY, name.toLowerCase())
      ? ENTITY[name.toLowerCase()]
      : match;
  });
}

// "20261220013000 +0100" -> epoch ms. A missing offset means UTC.
export function parseXmltvDate(value) {
  const match = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?(?:\s*([+-]\d{2}):?(\d{2})?)?/.exec(
    String(value || "").trim()
  );
  if (!match) return null;
  const utc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    Number(match[6] || 0)
  );
  const sign = match[7] && match[7].charAt(0) === "-" ? -1 : 1;
  const offsetMinutes = match[7]
    ? sign * (Math.abs(Number(match[7])) * 60 + Number(match[8] || 0))
    : 0;
  return utc - offsetMinutes * 60000;
}

function attribute(tag, name) {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(tag);
  return match ? decodeXmlText(match[2] != null ? match[2] : match[3]) : "";
}

function firstElementText(block, name) {
  const open = block.indexOf(`<${name}`);
  if (open === -1) return "";
  const close = block.indexOf(">", open);
  if (close === -1 || block.charAt(close - 1) === "/") return "";
  const end = block.indexOf(`</${name}>`, close);
  if (end === -1) return "";
  let text = block.slice(close + 1, end);
  if (text.indexOf("<![CDATA[") !== -1) text = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  return decodeXmlText(text.trim());
}

/**
 * An episode label worth showing ("S2 E5", "Ep. 12"), or "" for the ids and
 * year-based numbers some guides put there (Android XmltvParser.cleanEpisode).
 */
export function cleanEpisode(raw) {
  const text = String(raw || "").trim();
  if (!text || text.length > 24) return "";
  const digits = text.replace(/[^0-9]/g, "").length;
  if (!digits) return text;
  if (digits > 4 && !/[a-z\u00c0-\uffff]/i.test(text)) return "";
  if (/\d{5,}/.test(text)) return "";
  const season = /\bS(?:eason)?\s*(\d+)/i.exec(text);
  return season && Number(season[1]) >= 100 ? "" : text;
}

function formatEpisode(system, raw) {
  const text = String(raw || "").trim();
  if (system === "xmltv_ns") {
    // Counted from zero: "1.4.0/1" is season 2, episode 5.
    const [season, episode] = text.split(".").map((part) => {
      const value = part.split("/")[0].trim();
      return /^\d+$/.test(value) ? Number(value) : null;
    });
    if (episode == null || (season != null && season >= 100)) return "";
    return season != null ? `S${season + 1} E${episode + 1}` : `E${episode + 1}`;
  }
  // Other systems are database ids.
  return !system || system === "onscreen" ? cleanEpisode(text) : "";
}

// The on-screen form wins over the others.
function episodeOf(block) {
  if (block.indexOf("<episode-num") === -1) return "";
  const pattern = /<episode-num\b([^>]*)>([\s\S]*?)<\/episode-num>/gi;
  let label = "";
  let match = pattern.exec(block);
  while (match) {
    const system = attribute(match[1], "system");
    if (system === "onscreen" || !label)
      label = formatEpisode(system, decodeXmlText(match[2])) || label;
    match = pattern.exec(block);
  }
  return label;
}

export function normalizeGuideKey(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/\b(hd|fhd|uhd|4k|sd|hevc)\b/g, "")
    .replace(/[^a-z0-9]+/g, "");
}

// wantedIds: Set of lower-case tvg-ids. wantedNames: Map normalized display
// name -> lower-case key to file programmes under (for playlists without ids).
export function createXmltvReader({
  wantedIds = null,
  wantedNames = null,
  from = -Infinity,
  to = Infinity,
  maxDescription = 280
} = {}) {
  let buffer = "";
  const programmes = new Map();
  const nameToKey = new Map(); // xmltv channel id -> key we file under
  let programmeCount = 0;
  const keep = createTextPool();

  function keyFor(channelId) {
    const id = String(channelId || "").toLowerCase();
    if (!id) return "";
    if (nameToKey.has(id)) return nameToKey.get(id);
    if (!wantedIds || wantedIds.has(id)) return id;
    return "";
  }

  function handleChannel(block) {
    if (!wantedNames || !wantedNames.size) return;
    const id = attribute(block, "id").toLowerCase();
    if (!id || (wantedIds && wantedIds.has(id))) return;
    const pattern = /<display-name[^>]*>([\s\S]*?)<\/display-name>/gi;
    let match = pattern.exec(block);
    while (match) {
      const key = wantedNames.get(normalizeGuideKey(decodeXmlText(match[1])));
      if (key) {
        nameToKey.set(keep(id), key);
        return;
      }
      match = pattern.exec(block);
    }
  }

  function handleProgramme(block) {
    const tagEnd = block.indexOf(">");
    const tag = block.slice(0, tagEnd + 1);
    const key = keyFor(attribute(tag, "channel"));
    if (!key) return;
    const start = parseXmltvDate(attribute(tag, "start"));
    const end = parseXmltvDate(attribute(tag, "stop"));
    if (start == null || end == null || end <= from || start >= to) return;
    const title = firstElementText(block, "title");
    if (!title) return;
    const iconTag = /<icon\b[^>]*>/i.exec(block);
    const icon = iconTag && attribute(iconTag[0], "src");
    const subtitle = firstElementText(block, "sub-title");
    const description = firstElementText(block, "desc");
    // Made in one go: fields added later are stored apart, which costs a third
    // more memory over a big guide.
    const entry = {
      start,
      end,
      title: keep(title),
      subtitle: keep(subtitle),
      category: keep(firstElementText(block, "category")),
      episode: keep(episodeOf(block)),
      // Three dots, not "…": one such character doubles the text's size in memory.
      description: keep(
        description.length > maxDescription
          ? `${description.slice(0, maxDescription - 3)}...`
          : description
      )
    };
    if (/^https?:\/\//i.test(icon || "")) entry.icon = keep(decodeXmlText(icon));
    let list = programmes.get(key);
    if (!list) {
      list = [];
      programmes.set(keep(key), list);
    }
    list.push(entry);
    programmeCount += 1;
  }

  function drain(final) {
    let position = 0;
    for (;;) {
      const open = buffer.indexOf("<", position);
      if (open === -1) {
        position = buffer.length;
        break;
      }
      if (buffer.startsWith("<programme", open)) {
        const close = buffer.indexOf("</programme>", open);
        if (close === -1) {
          position = open;
          break;
        }
        handleProgramme(buffer.slice(open, close));
        position = close + 12;
      } else if (buffer.startsWith("<channel", open)) {
        const close = buffer.indexOf("</channel>", open);
        if (close === -1) {
          position = open;
          break;
        }
        handleChannel(buffer.slice(open, close));
        position = close + 10;
      } else {
        const close = buffer.indexOf(">", open);
        if (close === -1) {
          position = open;
          break;
        }
        position = close + 1;
      }
    }
    buffer = final ? "" : buffer.slice(position);
  }

  return {
    push(text) {
      buffer += text;
      drain(false);
    },
    finish() {
      drain(true);
      programmes.forEach((list) => list.sort((a, b) => a.start - b.start));
      return { programmes, programmeCount };
    }
  };
}

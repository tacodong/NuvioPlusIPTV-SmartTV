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

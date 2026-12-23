// LIVE / NEW marks in programme titles, as the Android app reads them
// (LiveTvComponents.kt titleMarks, LiveTvSearch.kt smallWords): "LIVE: …",
// "NEW: …", "(NEW)", and the small raised letters some providers add
// ("Squawk Box ᴸᶦᵛᵉ"). Returns the title without them, plus what they said.

// Superscript and small-capital letters, and the plain letter each one is.
const SMALL = "ᴬᴮᴰᴱᴳᴴᴵᴶᴷᴸᴹᴺᴼᴾᴿᵀᵁⱽᵂᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖʳˢᵗᵘᵛʷˣʸᶻᶦᶫᶰᶸᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘʀꜱᴛᴜᴠᴡʏᴢ⁰¹²³⁴⁵⁶⁷⁸⁹⁺";
const PLAIN = "abdeghijklmnoprtuvwabcdefghijklmnoprstuvwxyzilnuabcdefghijklmnoprstuvwyz0123456789+";
const SMALL_RUN = new RegExp(`[${SMALL}]+(?:\\s*[${SMALL}]+)*`, "g");
const LIVE_MARK = /^\s*live\s*[:\-–|]\s*/i;
const NEW_MARK = /^\s*new\s*[:\-–|]\s*|\s*[([]\s*new\s*[)\]]\s*/i;
// Every NEW mark comes off ("NEW: Show (NEW)" -> "Show"), as on Android.
const NEW_MARKS = new RegExp(NEW_MARK.source, "gi");
const CACHE_LIMIT = 4096;

const cache = new Map();

function hasSmall(text) {
  for (let index = 0; index < text.length; index += 1) {
    if (SMALL.indexOf(text[index]) >= 0) return true;
  }
  return false;
}

function plainOf(run) {
  let out = "";
  for (let index = 0; index < run.length; index += 1) {
    const at = SMALL.indexOf(run[index]);
    if (at >= 0) out += PLAIN[at];
  }
  return out;
}

function tidy(text) {
  return text.replace(/\s+/g, " ").trim();
}

// The small raised words in a title, as plain words ("ᴸᴵⱽᴱ" -> "live").
export function smallWords(raw) {
  const text = String(raw || "");
  if (!hasSmall(text)) return [];
  return (text.match(SMALL_RUN) || []).map(plainOf);
}

// The title without any small raised letters.
export function withoutSmallMarks(raw) {
  const text = String(raw || "");
  return hasSmall(text) ? tidy(text.replace(SMALL_RUN, " ")) : text;
}

function workOut(title) {
  let text = title;
  let smallLive = false;
  let smallNew = false;
  if (hasSmall(text)) {
    text = text.replace(SMALL_RUN, (run) => {
      const words = run.split(/\s+/).map(plainOf);
      if (!words.every((word) => word === "live" || word === "new")) return run;
      smallLive = smallLive || words.includes("live");
      smallNew = smallNew || words.includes("new");
      return " ";
    });
    if (smallLive || smallNew) text = tidy(text);
  }
  const live = LIVE_MARK.test(text) || smallLive;
  if (live) text = text.replace(LIVE_MARK, "");
  const isNew = NEW_MARK.test(text) || smallNew;
  if (isNew) text = tidy(text.replace(NEW_MARKS, " "));
  return { title: text || title, live, isNew };
}

// { title, live, isNew } for a programme title.
export function titleMarks(raw) {
  const title = String(raw || "");
  let marks = cache.get(title);
  if (!marks) {
    marks = workOut(title);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(title, marks);
  }
  return marks;
}

// NuTube (fork): YouTube captions (its json3 form) as timed lines.

/** [{ start, end, text }] in seconds, in order, never overlapping. */
export function parseCaptions(json) {
  const cues = [];
  ((json && json.events) || []).forEach((event) => {
    const text = (event?.segs || [])
      .map((segment) => segment?.utf8 || "")
      .join("")
      .trim();
    if (!text) return;
    const start = Number(event.tStartMs || 0) / 1000;
    cues.push({ start, end: start + Number(event.dDurationMs || 0) / 1000, text });
  });
  cues.sort((a, b) => a.start - b.start);
  // Automatic captions keep a line up while the next is spoken; show one at a time.
  for (let i = 0; i + 1 < cues.length; i += 1) {
    if (cues[i].start === cues[i + 1].start) {
      cues[i + 1].text = `${cues[i].text}\n${cues[i + 1].text}`;
      cues[i].end = cues[i].start;
    } else cues[i].end = Math.min(cues[i].end, cues[i + 1].start);
  }
  return cues.filter((cue) => cue.end > cue.start);
}

export function captionAt(cues, seconds) {
  let low = 0;
  let high = (cues || []).length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const cue = cues[middle];
    if (seconds < cue.start) high = middle - 1;
    else if (seconds >= cue.end) low = middle + 1;
    else return cue.text;
  }
  return "";
}

/** The track for a language ("en" also takes "en-GB"); written ones before automatic. */
export function pickCaptionTrack(tracks, language) {
  const wanted = String(language || "").toLowerCase();
  if (!wanted) return null;
  const base = wanted.split("-")[0];
  const same = (tracks || []).filter(
    (track) => String(track.language).toLowerCase().split("-")[0] === base
  );
  return (
    same.find((track) => !track.automatic && track.language.toLowerCase() === wanted) ||
    same.find((track) => !track.automatic) ||
    same[0] ||
    null
  );
}

/** The list to choose from, with the TV's language and English at the top. */
export function orderCaptionTracks(tracks, language) {
  const base = (value) =>
    String(value || "")
      .toLowerCase()
      .split("-")[0];
  const first = [base(language), "en"];
  const rank = (track) => {
    const at = first.indexOf(base(track.language));
    return at < 0 ? first.length : at;
  };
  return (tracks || [])
    .map((track, index) => ({ track, index }))
    .sort((a, b) => rank(a.track) - rank(b.track) || a.index - b.index)
    .map((entry) => entry.track);
}

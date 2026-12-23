import { escapeHtml, escapeAttribute } from "../../home/homeUtils.js";
import { channelLogo, icon } from "../sportsParts.js";

const WINDOW = 12;
const ROW = 109;
const HEADING = 50;

export function channelWindow(rows, cursor, sourceOf) {
  const start = Math.max(0, Math.min(rows.length - WINDOW, cursor - 4));
  const end = Math.min(rows.length, start + WINDOW);
  const sources = rows.map((group) => sourceOf(group[0].channel));
  const grouped = new Set(sources).size > 1;
  const heading = (i) => grouped && (i === 0 || sources[i] !== sources[i - 1]);
  let before = ROW * start;
  let after = ROW * (rows.length - end);
  for (let i = 0; i < rows.length; i += 1) {
    if (i < start && heading(i)) before += HEADING;
    if (i >= end && heading(i)) after += HEADING;
  }
  return { start, end, before, after, heading, sources };
}

export function feedRow(group, index, source, guide, info, playing, focused) {
  const match = group[0];
  const { channel, quality, best } = match;
  const q = quality || {};
  const qualityLabel = q.tier || q.label;
  const badge = (text, cls) => `<span class="sports-feed-badge mui-strong ${cls}">${text}</span>`;
  const chips = [
    playing
      ? badge(`${icon("play")} PLAYING`, "is-playing")
      : match.score < 55
        ? badge("MAYBE", "is-maybe")
        : "",
    best && !info.dim ? badge("BEST", "is-best") : "",
    qualityLabel
      ? badge(
          escapeHtml(qualityLabel),
          `is-tier is-${escapeAttribute(qualityLabel.toLowerCase())}${q.sizeMeasured ? " is-measured" : ""}`
        )
      : "",
    q.rateBadge
      ? badge(escapeHtml(q.rateBadge), `is-rate${q.rateMeasured ? " is-measured" : ""}`)
      : ""
  ].join("");
  const copy = group.length > 1 ? ` · +${group.length - 1}` : "";
  const text =
    info.line?.text ||
    (guide?.kind !== "none" && guide?.text) ||
    source ||
    guide?.text ||
    "No guide info";
  const progress =
    !info.dim && guide?.progress > 0
      ? `<span class="sports-feed-progress"><i style="width:${guide.progress}%"></i></span>`
      : "";
  return `<div class="sports-feed focusable${playing ? " is-playing" : ""}${info.dim ? " is-dim" : ""}${focused ? " focused" : ""}" data-zone="channels" data-pos="${index}"><span class="sports-feed-logo">${channelLogo(channel)}</span><span class="sports-feed-text"><span class="sports-feed-name mui-strong mui-ellipsis">${escapeHtml(channel.name + copy)}</span><span class="sports-feed-detail mui-ellipsis tone-${escapeAttribute(info.line?.tone || "dim")}">${escapeHtml(text)}</span></span><span class="sports-feed-badges">${chips}</span>${progress}</div>`;
}

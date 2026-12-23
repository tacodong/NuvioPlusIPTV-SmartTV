import { escapeHtml } from "../home/homeUtils.js";
import { LiveTvGuideDisplay } from "../../../livetv/data/liveTvGuideDisplay.js";
import { guideLanguages, listingModes } from "../../../livetv/data/guideChannelFilters.js";
import { MUI_BACKGROUNDS, MuiLook } from "../../mui/muiLook.js";

export const DISPLAY_TABS = ["Groups & channels", "Guide", "Look & filters"];
const LANGUAGES = [["", "All"], ["unknown", "Unknown language"], ...guideLanguages];
const PARTS = [
  ["channel", "Channel name & logo"],
  ["tags", "Tags", "Live, catch-up"],
  ["title", "Show title"],
  ["time", "Start – end time"],
  ["left", "Time left"],
  ["category", "Category"],
  ["progress", "Progress bar"],
  ["description", "Description"]
];
const labelFor = (choices, key) => choices.find(([id]) => id === key)?.[1] || choices[0][1];
const builtIns = [
  ["showFavorites", "Favorites"],
  ["showRecents", "Recents"],
  ["showAll", "All channels"]
];
const pairs = (items) =>
  items.reduce((rows, item, index) => {
    if (index % 2) rows[rows.length - 1].push(item);
    else rows.push([item]);
    return rows;
  }, []);

export function displaySections(tab, page, clock24) {
  const d = LiveTvGuideDisplay.get();
  const toggle = ([id, label, note]) => ({ id, label, note, on: d[id] });
  const section = (heading, items) => ({ heading, rows: pairs(items) });
  const cycle = (id, label, choices) => ({ id, label, choices, value: labelFor(choices, d[id]) });
  const opening = section("", [
    cycle("openTab", "Open Live TV on tab", [
      ["guide", "Guide"],
      ["channels", "Channels"],
      ["last", "Last used"]
    ]),
    cycle("openGroup", "Open on group", [
      ["last", "Last group"],
      ["favorites", "Favorites"],
      ["default", "Default group"]
    ])
  ]);
  if (page === "builtIns") return [section("Built-in groups", builtIns.map(toggle))];
  if (page === "parts")
    return [
      section(
        "Info panel parts",
        PARTS.map(([id, label, note]) => ({
          id: `part:${id}`,
          label,
          note,
          on: LiveTvGuideDisplay.showsPart(id)
        }))
      )
    ];
  if (tab === 0)
    return [
      opening,
      section("Group list · both tabs", [
        ...[
          ["groupIcons", "Group icons", "Flags and icons on the left"],
          ["groupCounts", "Channel counts", "The number beside each group"],
          ["groupByPlaylist", "Group by playlist", "When you have several"]
        ].map(toggle),
        {
          id: "builtIns",
          label: "Built-in groups",
          value:
            builtIns
              .filter(([key]) => d[key])
              .map(([, label]) => (label === "All channels" ? "All" : label))
              .join(", ") || "None"
        }
      ]),
      section(
        "Channel rows · both tabs",
        [
          ["showNumbers", "Channel numbers"],
          ["sequentialNumbers", "Number 1, 2, 3…", "In each group's order"],
          ["showLogos", "Channel logos"],
          ["showNames", "Channel names", "Off: numbers and logos"],
          ["twoLineNames", "Two-line names", "Long names wrap"],
          ["showQuality", "Quality badges", "FHD, 4K, 50fps"],
          ["showFlags", "Country flags"]
        ].map(toggle)
      )
    ];
  if (tab === 1)
    return [
      opening,
      section("Info panel", [
        toggle(["showInfo", "Show info panel", "Off: more channels fit"]),
        toggle(["showArtwork", "Info panel artwork", "Turn off for a larger preview"]),
        { id: "use24HourClock", label: "24-hour clock", on: clock24 },
        toggle(["showPoster", "Poster", "Off: channel logo"]),
        toggle(["smallHeader", "Smaller top", "More channels fit"]),
        {
          id: "parts",
          label: "Info panel parts",
          value: d.hiddenParts.length
            ? `${PARTS.length - d.hiddenParts.length} / ${PARTS.length}`
            : "All 8"
        }
      ]),
      section(
        "Layout",
        [
          ["showPreview", "Preview window", "Guide and Channels tab"],
          ["detailedRows", "Detailed rows", "Matchup above the feed name"],
          ["showEpisodes", "Episode numbers", "S2 E5"],
          ["showPlaylist", "Playlist name"],
          ["showTimes", "Show program times"],
          ["showNowLine", "Show now line"],
          ["browseNames", "Browse by channel name"],
          ["showPlayingOutline", "Highlight playing channel"]
        ].map(toggle)
      )
    ];
  return [
    section("Look · both tabs", [
      {
        id: "background",
        label: "Background color",
        value: labelFor(MUI_BACKGROUNDS, MuiLook.background())
      }
    ]),
    section("Channel filters · both tabs", [
      { ...cycle("guideLanguage", "Language", LANGUAGES), dropdown: true },
      {
        ...cycle(
          "guideListingMode",
          "Provider listings",
          listingModes.map((label, id) => [id, label])
        ),
        dropdown: true
      },
      toggle(["guideIncludeUnknown", "Include unknown languages", "Channels with no language"]),
      {
        id: "clearFilters",
        label: "Clear filters",
        value: d.guideLanguage || d.guideListingMode || !d.guideIncludeUnknown ? "On" : ""
      }
    ]),
    section("", [{ id: "settings", label: "All Live TV settings" }])
  ];
}

export function renderDisplayPanel(sections, tab, page) {
  let index = 0;
  const tabs = page
    ? ""
    : `<div class="livetv-display-tabs">${DISPLAY_TABS.map((label, col) => `<button class="mui-pill focusable${tab === col ? " is-selected mui-strong" : ""}" data-zone="gear" data-row="-1" data-col="${col}">${label}</button>`).join("")}</div>`;
  const tiles = sections
    .map(
      ({ heading, rows }) =>
        `${heading ? `<div class="livetv-gear-heading">${escapeHtml(heading)}</div>` : ""}${rows
          .map((row) => {
            const rowIndex = index++;
            return `<div class="livetv-gear-row">${row.map(({ label, note, on, value }, col) => `<button class="livetv-gear-item focusable${row.length === 1 && label !== "All Live TV settings" ? " is-half" : ""}" data-zone="gear" data-row="${rowIndex}" data-col="${col}"><span class="livetv-gear-text"><span class="livetv-gear-label">${escapeHtml(label)}</span>${note ? `<span class="livetv-gear-note">${escapeHtml(note)}</span>` : ""}</span>${typeof on === "boolean" ? `<span class="livetv-gear-switch${on ? " is-on" : ""}"><span></span></span>` : `<span class="livetv-gear-value">${escapeHtml(value || "")} ›</span>`}</button>`).join("")}</div>`;
          })
          .join("")}`
    )
    .join("");
  return `<div class="livetv-gear mui-drawer" id="liveTvGear" role="dialog" aria-label="Live TV display"><div class="livetv-gear-head"><span class="livetv-gear-title">Live TV display</span><span class="livetv-gear-hint">Changes show behind as you go</span><button class="mui-round livetv-drawer-close focusable" data-zone="gear" data-row="-2" data-col="0" aria-label="Close">×</button></div>${tabs}<div class="livetv-gear-list">${tiles}</div></div>`;
}

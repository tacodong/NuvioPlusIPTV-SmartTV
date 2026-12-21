// Sports (Nuvio + IPTV): Multiview's layouts and remote rules, ported from
// Android MultiviewUiPolicy.kt / MultiviewPicker.kt (layout choices). Pane
// bounds are fractions of the screen; ids are the visible slots.

export const LAYOUTS = {
  ONE: [[0, 0, 1, 1]],
  TWO: [
    [0, 0, 0.5, 1],
    [0.5, 0, 1, 1]
  ],
  TWO_STACKED: [
    [0, 0, 1, 0.5],
    [0, 0.5, 1, 1]
  ],
  THREE: [
    [0, 0, 0.5, 0.5],
    [0.5, 0, 1, 0.5],
    [0, 0.5, 1, 1]
  ],
  // One wide pane on top, two below.
  THREE_WIDE_TOP: [
    [0, 0, 1, 0.6],
    [0, 0.6, 0.5, 1],
    [0.5, 0.6, 1, 1]
  ],
  // One big pane on the left, two stacked on the right.
  THREE_BIG_LEFT: [
    [0, 0, 0.6, 1],
    [0.6, 0, 1, 0.5],
    [0.6, 0.5, 1, 1]
  ],
  FOUR: [
    [0, 0, 0.5, 0.5],
    [0.5, 0, 1, 0.5],
    [0, 0.5, 0.5, 1],
    [0.5, 0.5, 1, 1]
  ],
  // One wide pane on top, three in a row below.
  FOUR_WIDE_TOP: [
    [0, 0, 1, 0.6],
    [0, 0.6, 1 / 3, 1],
    [1 / 3, 0.6, 2 / 3, 1],
    [2 / 3, 0.6, 1, 1]
  ]
};

/** The layout picker's list, in Android's order. */
export const LAYOUT_CHOICES = [
  { id: "ONE", title: "1 screen", detail: "Full screen" },
  { id: "TWO", title: "2 screens", detail: "Side by side" },
  { id: "TWO_STACKED", title: "2 screens", detail: "Stacked" },
  { id: "THREE", title: "3 screens", detail: "2 on top, 1 wide below" },
  { id: "THREE_WIDE_TOP", title: "3 screens", detail: "1 wide on top, 2 below" },
  { id: "THREE_BIG_LEFT", title: "3 screens", detail: "1 big on the left, 2 right" },
  { id: "FOUR", title: "4 screens", detail: "2 × 2" },
  { id: "FOUR_WIDE_TOP", title: "4 screens", detail: "1 wide on top, 3 below" }
];

export function paneCount(layout) {
  return (LAYOUTS[layout] || LAYOUTS.TWO).length;
}

/** The first layout with this many panes (Android: entries.first { paneCount == n }). */
export function layoutFor(count) {
  const n = Math.max(1, Math.min(4, Number(count) || 2));
  return ["ONE", "TWO", "THREE", "FOUR"][n - 1];
}

export function layoutTitle(layout) {
  for (let i = 0; i < LAYOUT_CHOICES.length; i += 1)
    if (LAYOUT_CHOICES[i].id === layout) return LAYOUT_CHOICES[i].title;
  return "Layout";
}

/** Pane rectangles in px on a width x height area, with `gap` px around each pane. */
export function paneRects(layout, width, height, gap = 0) {
  return (LAYOUTS[layout] || LAYOUTS.TWO).map((b, id) => {
    const x = Math.round(b[0] * width) + gap;
    const y = Math.round(b[1] * height) + gap;
    return {
      id,
      x,
      y,
      width: Math.max(1, Math.round(b[2] * width) - gap - x),
      height: Math.max(1, Math.round(b[3] * height) - gap - y)
    };
  });
}

/** Remote navigation can't leave the video area or wrap at its edges. */
export function nextPane(layout, from, direction) {
  const count = paneCount(layout);
  const pane = Math.max(0, Math.min(count - 1, from));
  const L = direction === "left";
  const R = direction === "right";
  const U = direction === "up";
  const D = direction === "down";
  switch (layout) {
    case "ONE":
      return pane;
    case "TWO":
      return L ? 0 : R ? 1 : pane;
    case "THREE":
      if (L) return pane === 1 ? 0 : pane;
      if (R) return pane === 0 ? 1 : pane;
      if (U) return pane === 2 ? 0 : pane;
      return 2;
    case "FOUR":
      if (L) return pane % 2 === 1 ? pane - 1 : pane;
      if (R) return pane % 2 === 0 ? pane + 1 : pane;
      if (U) return pane >= 2 ? pane - 2 : pane;
      return pane < 2 ? pane + 2 : pane;
    case "TWO_STACKED":
      return U ? 0 : D ? 1 : pane;
    case "THREE_WIDE_TOP":
      if (L) return pane === 2 ? 1 : pane;
      if (R) return pane === 1 ? 2 : pane;
      if (U) return 0;
      return pane === 0 ? 1 : pane;
    case "THREE_BIG_LEFT":
      if (L) return 0;
      if (R) return pane === 0 ? 1 : pane;
      if (U) return pane === 2 ? 1 : pane;
      return pane === 1 ? 2 : pane;
    case "FOUR_WIDE_TOP":
      if (L) return pane >= 2 ? pane - 1 : pane;
      if (R) return pane === 1 || pane === 2 ? pane + 1 : pane;
      if (U) return 0;
      return pane === 0 ? 2 : pane;
    default:
      return pane;
  }
}

/** Left/Right in full screen: the next pane with something in it, going round. */
export function nextFullPane(filled, from, forward) {
  if (!filled.length) return from;
  const at = filled.indexOf(from);
  if (at < 0) return filled[0];
  return filled[(at + (forward ? 1 : -1) + filled.length) % filled.length];
}

/** How long the top bar, pane names and edges stay up after the last press. */
export const OVERLAY_MS = 5000;

/**
 * Back steps out one level at a time: the picker, a full-screen pane back to
 * all panes, the overlays, and only then leaves Multiview.
 */
export function backAction(pickerOpen, overlaysShown, fullScreen) {
  if (pickerOpen) return "closePicker";
  if (fullScreen) return "allPanes";
  if (overlaysShown) return "hideOverlays";
  return "leave";
}

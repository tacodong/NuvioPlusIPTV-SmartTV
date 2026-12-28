import assert from "node:assert/strict";
import test from "node:test";
import {
  MUSIC_SIDEBAR_ITEM,
  NUTUBE_SIDEBAR_ITEM,
  ROOT_SIDEBAR_ITEMS,
  getItemForAction,
  getSelectedItem,
  sidebarItems
} from "./sidebarNavigationHelpers-01-root-sidebar-items.js";

test("calendar sits between Library and Settings", () => {
  assert.deepEqual(
    ROOT_SIDEBAR_ITEMS.map((item) => item.action),
    [
      "gotoHome",
      "gotoSearch",
      "gotoLibrary",
      "gotoCalendar",
      "gotoLiveTv",
      "gotoSports",
      "gotoSettings"
    ]
  );
});

test("hiding the calendar removes only its sidebar entry", () => {
  assert.deepEqual(
    sidebarItems({ hideCalendar: true }).map((item) => item.action),
    ["gotoHome", "gotoSearch", "gotoLibrary", "gotoLiveTv", "gotoSports", "gotoSettings"]
  );
});

test("discover keeps its sidebar slot when enabled", () => {
  assert.deepEqual(
    sidebarItems({ discoverLocation: "in_sidebar" }).map((item) => item.action),
    [
      "gotoHome",
      "gotoSearch",
      "gotoDiscover",
      "gotoLibrary",
      "gotoCalendar",
      "gotoLiveTv",
      "gotoSports",
      "gotoSettings"
    ]
  );
});

// Live TV (fork)
test("NuTube and Music can be opened from the menu and shown as the open page", () => {
  [NUTUBE_SIDEBAR_ITEM, MUSIC_SIDEBAR_ITEM].forEach((item) => {
    assert.equal(getItemForAction(item.action), item);
    assert.equal(getSelectedItem(item.route), item);
  });
});

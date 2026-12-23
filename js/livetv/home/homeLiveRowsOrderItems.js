// Live TV on Home: the rows as Reorder Home Catalogs lists them.

import { HomeLiveRows, t } from "./homeLiveRowsController.js";
import { homeLiveRowKey } from "./homeLiveRowsKeys.js";
import { rowTitle } from "./homeLiveRowsModel.js";
import { HomeLiveRowsStore, KIND_SPORTS } from "./homeLiveRowsStore.js";

export function liveCatalogOrderItems() {
  return HomeLiveRowsStore.list().map((row) => {
    const key = homeLiveRowKey(row.id);
    const kind =
      row.kind === KIND_SPORTS
        ? t("home_rows_sports_row", "Sports row")
        : t("home_rows_live_row", "Live TV row");
    return {
      key,
      isLive: true,
      liveId: row.id,
      type: "livetv",
      catalogId: key,
      catalogName: rowTitle(row, t),
      originalCatalogName: rowTitle(row, t),
      addonId: "livetv",
      addonBaseUrl: "",
      addonName: HomeLiveRows.isEmpty(key)
        ? `${kind} • ${t("home_rows_nothing", "Nothing to show right now – hidden on Home")}`
        : kind
    };
  });
}

// Live TV on Home: "Add a row" and a row's own settings, opened from Reorder
// Home Catalogs (Android: HomeRowDialogs.kt). Looks like Nuvio's dialogs; long
// lists (a playlist's groups) only have the lines you can see in the page.

import { LiveTvChannelPrefs } from "../data/liveTvChannelPrefs.js";
import { LiveTvRepository } from "../data/liveTvRepository.js";
import { LiveTvSources } from "../data/liveTvSources.js";
import { SPORTS, orderedLeagues, sportOf } from "../sports/sportsCatalog.js";
import { SportsRepository } from "../sports/sportsRepository.js";
import { t } from "./homeLiveRowsController.js";
import {
  GROUP_PREFIX,
  HomeLiveRowsStore,
  KIND_CHANNELS,
  KIND_SPORTS,
  SOURCE_FAVORITES,
  SOURCE_RECENTS
} from "./homeLiveRowsStore.js";
import { ownRowTitle, rowTitle } from "./homeLiveRowsModel.js";

const LINES = 7;
const BACK_KEYS = [27, 461, 10009];

/** One dialog that moves from step to step; [onClose] once it's gone. */
function openPanel(onClose) {
  const layer = document.createElement("div");
  layer.className = "nuvio-dialog-backdrop nuvio-dialog-backdrop-enter home-live-dialog";
  layer.setAttribute("role", "dialog");
  layer.setAttribute("aria-modal", "true");
  const panel = document.createElement("div");
  panel.className = "nuvio-dialog-panel nuvio-dialog-panel-enter";
  layer.appendChild(panel);
  document.body.appendChild(layer);
  document.body.classList.add("nuvio-modal-open");
  let step = null;
  let index = 0;
  let top = 0;
  let input = null;
  // The press that opened the dialog mustn't also choose its first line.
  let armed = false;
  let closed = false;

  const element = (className, text) => {
    const node = document.createElement("div");
    node.className = className;
    node.textContent = text;
    return node;
  };

  const draw = () => {
    const { title, subtitle, options } = step;
    index = Math.max(0, Math.min(index, options.length - 1));
    if (index < top) top = index;
    if (index >= top + LINES) top = index - LINES + 1;
    top = Math.max(0, Math.min(top, options.length - LINES));
    const text = input?.value;
    panel.textContent = "";
    input = null;
    panel.appendChild(element("nuvio-dialog-title", title));
    if (subtitle) panel.appendChild(element("nuvio-dialog-subtitle", subtitle));
    if (step.input) {
      input = document.createElement("input");
      input.type = "text";
      input.className = "home-live-input";
      input.placeholder = step.input.placeholder || "";
      input.value = text == null ? step.input.value : text;
      panel.appendChild(input);
    }
    const list = element("home-live-options", "");
    options.slice(top, top + LINES).forEach((option, offset) => {
      const at = top + offset;
      const button = document.createElement("button");
      button.className = `nuvio-dialog-button home-live-option${at === index ? " focused" : ""}${option.danger ? " nuvio-dialog-button-danger" : ""}`;
      button.tabIndex = -1;
      button.appendChild(element("home-live-option-label", option.label));
      if (option.detail) button.appendChild(element("home-live-option-detail", option.detail));
      button.addEventListener("click", () => {
        index = at;
        choose();
      });
      button.addEventListener("mouseenter", () => {
        if (index === at) return;
        index = at;
        mark();
      });
      list.appendChild(button);
    });
    panel.appendChild(list);
    if (options.length > LINES)
      panel.appendChild(element("home-live-count", `${index + 1} / ${options.length}`));
    list.children[index - top]?.focus?.();
  };

  const mark = () => {
    const buttons = panel.querySelectorAll(".home-live-option");
    for (let i = 0; i < buttons.length; i += 1)
      buttons[i].classList.toggle("focused", i === index - top);
    buttons[index - top]?.focus?.();
  };

  const move = (by) => {
    const next = Math.max(0, Math.min(step.options.length - 1, index + by));
    if (next === index) return;
    index = next;
    if (step.options.length > LINES) draw();
    else mark();
  };

  const choose = () => step.options[index]?.run(input ? input.value.trim() : "");

  const back = () => {
    if (step.back) step.back();
    else close();
  };

  const onKeyDown = (event) => {
    const code = Number(event.keyCode || 0);
    const typing = input && document.activeElement === input;
    event.stopPropagation();
    if (typing && BACK_KEYS.indexOf(code) < 0 && code !== 13 && code !== 40) return;
    event.preventDefault();
    if (typing && code !== 27 && code !== 461 && code !== 10009) {
      mark();
      return;
    }
    if (BACK_KEYS.indexOf(code) >= 0 || code === 8) back();
    else if (code === 38 && index === 0 && input) {
      panel
        .querySelectorAll(".home-live-option")
        .forEach((node) => node.classList.remove("focused"));
      input.focus();
    } else if (code === 38) move(-1);
    else if (code === 40) move(1);
    else if (code === 13 && armed && !event.repeat) choose();
  };
  const onKeyUp = (event) => {
    event.stopPropagation();
    if (Number(event.keyCode || 0) === 13) armed = true;
  };

  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("keyup", onKeyUp, true);
    layer.remove();
    // As with Nuvio's dialogs: a Back that also reaches the screen a moment
    // later still belongs to the dialog.
    setTimeout(() => {
      if (!document.querySelector(".nuvio-dialog-backdrop"))
        document.body.classList.remove("nuvio-modal-open");
    }, 220);
    onClose();
  };

  window.addEventListener("keydown", onKeyDown, true);
  window.addEventListener("keyup", onKeyUp, true);
  // Opened with the pointer, or a remote that sends no key-up.
  setTimeout(() => {
    armed = true;
  }, 600);

  return {
    show(next) {
      step = next;
      index = next.selected || 0;
      top = 0;
      input = null;
      draw();
    },
    close,
    isOpen: () => !closed
  };
}

function groupOptions(source, data, pick) {
  const prefs = (id) => LiveTvChannelPrefs.get(source.id, "groups", id);
  const custom = LiveTvChannelPrefs.get(source.id, "layout", "customGroups").groups || [];
  return custom
    .concat((data?.groups || []).filter((group) => !prefs(group.id).hidden))
    .map((group) => {
      const name = prefs(group.id).name || group.name;
      return {
        label: name,
        detail: group.count == null ? "" : String(group.count),
        run: () => pick({ source: `${GROUP_PREFIX}${group.id}`, sourceName: name })
      };
    });
}

function sportOptions(pick) {
  const leagues = orderedLeagues(SportsRepository.settings()).filter(
    (league) => !league.guideOnly && league.feed !== "tsdb"
  );
  const seen = new Set();
  const sports = [];
  leagues.forEach((league) => {
    const id = sportOf(league.id);
    if (seen.has(id) || !SPORTS[id]) return;
    seen.add(id);
    const name = SPORTS[id].label;
    sports.push({
      label: name,
      detail: t("home_rows_whole_sport", "All leagues"),
      run: () => pick({ source: `sport:${id}`, sourceName: name })
    });
  });
  return sports.concat(
    leagues.map((league) => ({
      label: league.name,
      detail: SPORTS[sportOf(league.id)]?.label || "",
      run: () => pick({ source: `league:${league.id}`, sourceName: league.short || league.name })
    }))
  );
}

async function showGroups(panel, back, pick) {
  const source = LiveTvSources.getActive();
  const title = t("home_rows_pick_group", "Pick a playlist group");
  const wait = (subtitle) =>
    panel.show({
      title,
      subtitle,
      back,
      options: [{ label: t("common.back", "Back"), run: back }]
    });
  let data = LiveTvRepository.getLoaded(source.id);
  if (!data) {
    let left = false;
    const leave = () => {
      left = true;
      back();
    };
    panel.show({
      title,
      subtitle: t("common.loading", "Loading..."),
      back: leave,
      options: [{ label: t("common.back", "Back"), run: leave }]
    });
    data = await LiveTvRepository.load(source).catch(() => null);
    if (left || !panel.isOpen()) return;
  }
  const options = groupOptions(source, data, pick);
  if (!options.length) {
    wait(t("home_rows_no_playlist", "Couldn't load your playlist."));
    return;
  }
  panel.show({ title, back, options });
}

/** "Add a row". [onDone] gets the new row, or null. */
export function openAddLiveRow(onDone) {
  let added = null;
  const panel = openPanel(() => onDone(added));
  const add = (kind) => (fields) => {
    added = HomeLiveRowsStore.add({ kind, ...fields });
    panel.close();
  };
  const channels = add(KIND_CHANNELS);
  const sports = add(KIND_SPORTS);
  const first = (selected = 0) => {
    const options = [];
    if (LiveTvSources.getActive()) {
      options.push(
        {
          label: t("home_rows_kind_favorites", "Favorites"),
          detail: t("home_rows_kind_favorites_sub", "Your favorite channels with what's on now."),
          run: () => channels({ source: SOURCE_FAVORITES })
        },
        {
          label: t("home_rows_kind_recents", "Recently watched"),
          detail: t("home_rows_kind_recents_sub", "The channels you watched last, newest first."),
          run: () => channels({ source: SOURCE_RECENTS })
        },
        {
          label: t("home_rows_kind_group", "A playlist group"),
          detail: t("home_rows_pick_group", "Pick a playlist group"),
          run: () => void showGroups(panel, () => first(2), channels)
        }
      );
    }
    options.push(
      {
        label: t("home_rows_kind_sports", "Live now: all sports"),
        detail: t("home_rows_kind_sports_sub", "On now, then starting soon"),
        run: () => sports({ source: "" })
      },
      {
        label: t("home_rows_kind_league", "Live now: one league or sport"),
        detail: t("home_rows_pick_league", "Pick a sport or league"),
        run: () =>
          panel.show({
            title: t("home_rows_pick_league", "Pick a sport or league"),
            back: () => first(options.length - 1),
            options: sportOptions(sports)
          })
      }
    );
    panel.show({
      title: t("home_rows_add", "Add a row"),
      subtitle: t(
        "home_rows_add_sub",
        "It goes at the top of Home. Move it from this list like any other row."
      ),
      options,
      selected
    });
  };
  first();
}

/** A row's settings: name, order, what the cards say, remove. */
export function openEditLiveRow(id, onDone) {
  const panel = openPanel(onDone);
  const change = (fields, selected) => {
    HomeLiveRowsStore.update(id, fields);
    menu(selected);
  };
  const sorts = {
    yours: t("home_rows_sort_yours", "Same as the guide"),
    number: t("home_rows_sort_number", "Channel number"),
    ending: t("home_rows_sort_ending", "Ending soonest")
  };
  const onOff = (on) => (on ? t("common.on", "On") : t("common.off", "Off"));

  const rename = (row) =>
    panel.show({
      title: t("home_rows_name", "Row name"),
      input: { value: row.title, placeholder: ownRowTitle(row, t) },
      back: () => menu(0),
      options: [
        { label: t("common.save", "Save"), run: (title) => change({ title }, 0) },
        {
          label: t("home_rows_own_name", "Use its own name"),
          run: () => change({ title: "" }, 0)
        }
      ]
    });

  const menu = (selected = 0) => {
    const row = HomeLiveRowsStore.get(id);
    if (!row) {
      panel.close();
      return;
    }
    const options = [
      {
        label: t("home_rows_name", "Row name"),
        detail: rowTitle(row, t),
        run: () => rename(row)
      }
    ];
    if (row.kind === KIND_CHANNELS) {
      if (row.source !== SOURCE_RECENTS || row.sort !== "yours")
        options.push({
          label: t("home_rows_order", "Order"),
          detail: sorts[row.sort],
          run: () => {
            const keys = Object.keys(sorts);
            change({ sort: keys[(keys.indexOf(row.sort) + 1) % keys.length] }, 1);
          }
        });
      const next = options.length;
      options.push(
        {
          label: t("home_rows_show_next", "Show what's on next"),
          detail: onOff(row.showNext),
          run: () => change({ showNext: !row.showNext }, next)
        },
        {
          label: t("home_rows_hide_empty", "Hide channels with no guide"),
          detail: onOff(row.hidePlaceholders),
          run: () => change({ hidePlaceholders: !row.hidePlaceholders }, next + 1)
        }
      );
    }
    options.push(
      {
        label: t("home_rows_remove", "Remove this row"),
        danger: true,
        run: () => {
          HomeLiveRowsStore.remove(id);
          panel.close();
        }
      },
      { label: t("common.done", "Done"), run: () => panel.close() }
    );
    panel.show({ title: rowTitle(row, t), options, selected });
  };
  menu();
}

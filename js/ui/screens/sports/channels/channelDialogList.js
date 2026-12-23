import { pageIcon } from "../mysports/sportsPageIcons.js";
// Sports (Nuvio + IPTV): a scrolling list of rows for the channel dialogs
// (Fix channel, the channel picker, Channel Order, Channels from), on the
// screen's dialog contract (sportsExtensions.js "dialogs").
//
// A dialog def made here asks spec.rows(host, state) for its rows:
//   { heading: "TEXT" }                                   a heading line
//   { key, cells: [{ label, detail?, logo?, check?, disabled?, wide?, press() }],
//     className? }                                        a line you can move to
//   { key, search: "placeholder" }                        a search box (state.query)
// Up/Down move between lines, Left/Right between a line's cells, OK presses.
// OK on a search box puts the TV's keyboard in it; Up, Down and OK leave it
// (the screen hands every other key typed in an input to the input). Keys
// typed while the box isn't being edited go in it too.
// spec.head(host, state) -> html above the list; spec.onKey(host, code, state)
// -> true to take a key first.

import { escapeAttribute, escapeHtml } from "../../home/homeUtils.js";
import { channelLogo } from "../sportsParts.js";

const KEY = { ENTER: 13, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };

function lines(rows) {
  const out = [];
  rows.forEach((row, at) => {
    if (row.cells && row.cells.length) out.push(at);
  });
  return out;
}

function cellHtml(cell, pos, focused, query) {
  const classes = [
    "sports-chan-cell",
    "mui-focusable",
    cell.search != null ? "sports-chan-search" : "",
    "focusable",
    cell.wide ? "is-wide" : "",
    cell.disabled ? "is-disabled" : "",
    cell.selected ? "is-selected" : "",
    focused ? "focused" : ""
  ]
    .filter(Boolean)
    .join(" ");
  if (cell.search != null)
    return `<div class="${classes}" data-zone="dialog" data-pos="${escapeAttribute(pos)}"><input class="sports-chan-input" type="text" maxlength="60" autocomplete="off" spellcheck="false" aria-label="${escapeAttribute(cell.search)}" placeholder="${escapeAttribute(cell.search)}" value="${escapeAttribute(query || "")}"></div>`;
  const logo = cell.logo ? `<span class="sports-chan-logo">${channelLogo(cell.logo)}</span>` : "";
  const check =
    cell.check != null
      ? `<span class="sports-chan-check">${cell.check ? pageIcon("check") : ""}</span>`
      : "";
  return `<div class="${classes}" data-zone="dialog" data-pos="${escapeAttribute(pos)}">${check}${logo}<span class="sports-chan-label">${cell.icon ? pageIcon(cell.icon) : escapeHtml(cell.label)}</span>${cell.detail ? `<span class="sports-chan-detail">${escapeHtml(cell.detail)}</span>` : ""}</div>`;
}

function searchLine(rows) {
  for (let at = 0; at < rows.length; at += 1) if (rows[at].search != null) return at;
  return -1;
}

// A keyboard's letters, digits, space and Backspace (or the remote's number
// keys) when they reach the dialog rather than the box.
function typed(code) {
  if (code >= 65 && code <= 90) return String.fromCharCode(code + 32);
  if (code >= 48 && code <= 57) return String.fromCharCode(code);
  if (code >= 96 && code <= 105) return String.fromCharCode(code - 48);
  if (code === 32) return " ";
  return "";
}

function inputOf(state) {
  const input = state.input;
  return input && document.body && document.body.contains(input) ? input : null;
}

export function listDialog(spec) {
  const def = {
    className: "sports-channel-dialog",
    drawer: spec.drawer,
    rows(host, state) {
      try {
        const rows = (spec.rows(host, state) || []).slice();
        // A search box is a line with one cell.
        return rows.map((row) =>
          row.search != null
            ? {
                key: row.key || "search",
                search: row.search,
                className: "is-search",
                cells: [{ search: row.search, label: "", press: () => def.edit(host, state) }]
              }
            : row
        );
      } catch (error) {
        console.warn("Sports dialog failed", error);
        return [];
      }
    },

    body(rows, state) {
      return rows
        .map((row, at) => {
          if (!row.cells || !row.cells.length)
            return `<div class="sports-chan-heading">${escapeHtml(row.heading || "")}</div>`;
          const cells = row.cells
            .map((cell, c) =>
              cellHtml(cell, `${at}.${c}`, at === state.line && c === state.col, state.query)
            )
            .join("");
          return `<div class="sports-chan-line${row.className ? ` ${escapeAttribute(row.className)}` : ""}${row.cells.length > 1 ? " is-cells" : ""}" data-line="${at}">${cells}</div>`;
        })
        .join("");
    },

    // Typing in the box: redraw the lines under it, but keep the box itself
    // (a full redraw would take the TV's keyboard away).
    refresh(host, state, input) {
      const line = input.parentNode && input.parentNode.parentNode;
      const list = line && line.parentNode;
      if (!list || !list.classList || !list.classList.contains("sports-chan-list")) {
        host.render();
        return;
      }
      const rows = def.rows(host, state);
      const at = searchLine(rows);
      if (at === -1) {
        host.render();
        return;
      }
      state.line = at;
      state.col = 0;
      state.index = `${at}.0`;
      // The box's line never leaves the page, so it keeps the TV's focus.
      const made = document.createElement("div");
      made.innerHTML = def.body(rows, state);
      Array.prototype.slice.call(list.childNodes).forEach((node) => {
        if (node !== line) list.removeChild(node);
      });
      let before = true;
      Array.prototype.slice.call(made.childNodes).forEach((node) => {
        if (node.nodeType === 1 && node.getAttribute("data-line") === String(at)) before = false;
        else if (before) list.insertBefore(node, line);
        else list.appendChild(node);
      });
      state.top = 0;
      list.style.webkitTransform = "translateY(0px)";
      list.style.transform = "translateY(0px)";
    },

    edit(host, state) {
      state.editing = true;
    },

    stopEditing(state) {
      state.editing = false;
      const input = inputOf(state);
      if (input && document.activeElement === input) input.blur();
    },

    bind(host, state, root) {
      const input = root.querySelector(".sports-chan-input");
      state.input = input || null;
      if (!input) return;
      if (!input.sportsChanBound) {
        input.sportsChanBound = true;
        input.addEventListener("input", () => {
          state.query = String(input.value || "").slice(0, 60);
          def.refresh(host, state, input);
        });
        // The TV's keyboard closed (Back on it, say): the box stops editing.
        input.addEventListener("blur", () => {
          setTimeout(() => {
            if (state.input === input && inputOf(state) && document.activeElement !== input)
              state.editing = false;
          }, 0);
        });
      }
      if (state.editing && document.activeElement !== input) {
        input.focus();
        const end = String(input.value || "").length;
        try {
          input.setSelectionRange(end, end);
        } catch (_error) {
          // Some inputs refuse a selection; the caret stays where it was.
        }
      } else if (!state.editing && document.activeElement === input) input.blur();
    },

    // Keeps the highlight on a line that exists.
    settle(host, state) {
      const rows = def.rows(host, state);
      const focusable = lines(rows);
      if (state.line == null || focusable.indexOf(state.line) === -1) {
        const wanted = spec.firstLine ? spec.firstLine(host, state, rows) : null;
        state.line = wanted != null && focusable.indexOf(wanted) !== -1 ? wanted : focusable[0];
        state.col = 0;
      }
      const row = rows[state.line];
      const count = row?.cells?.length || 1;
      state.col = Math.max(0, Math.min(count - 1, state.col || 0));
      state.index = `${state.line}.${state.col}`;
      return rows;
    },

    render(host, state) {
      const rows = def.settle(host, state);
      const body = def.body(rows, state);
      const top = state.top || 0;
      return `
        <div class="sports-chan-dialog${spec.className ? ` ${escapeAttribute(spec.className)}` : ""}">
          ${spec.head ? spec.head(host, state) : ""}
          <div class="sports-chan-viewport">
            <div class="sports-chan-list" style="-webkit-transform:translateY(${-top}px);transform:translateY(${-top}px)">${body}</div>
          </div>
        </div>`;
    },

    focus(host, state, root) {
      if (!root) return;
      const el = root.querySelector(`[data-pos="${state.index}"]`);
      if (el) {
        host.mark(el);
        def.keepInView(state, root, el);
      }
      def.bind(host, state, root);
    },

    keepInView(state, root, el) {
      const viewport = root.querySelector(".sports-chan-viewport");
      const list = root.querySelector(".sports-chan-list");
      const line = el.parentNode;
      if (!viewport || !list || !line) return;
      const height = viewport.clientHeight;
      let next = state.top || 0;
      if (line.offsetTop - 60 < next) next = Math.max(0, line.offsetTop - 60);
      if (line.offsetTop + line.offsetHeight + 24 > next + height)
        next = line.offsetTop + line.offsetHeight + 24 - height;
      if (next !== state.top) {
        state.top = next;
        list.style.webkitTransform = `translateY(${-next}px)`;
        list.style.transform = `translateY(${-next}px)`;
      }
    },

    move(host, state, delta) {
      const rows = def.rows(host, state);
      const focusable = lines(rows);
      const at = focusable.indexOf(state.line);
      const next = focusable[Math.max(0, Math.min(focusable.length - 1, at + delta))];
      if (next == null || next === state.line) return;
      const from = rows[state.line]?.cells?.length || 1;
      const to = rows[next].cells.length;
      // Keyboard rows line up by position; other lines start on their first cell.
      state.col =
        to > 1 && from > 1 ? Math.round(((state.col || 0) * (to - 1)) / Math.max(1, from - 1)) : 0;
      state.line = next;
      state.index = `${state.line}.${state.col}`;
      host.render();
    },

    press(host, state) {
      const rows = def.rows(host, state);
      const cell = rows[state.line]?.cells?.[state.col];
      if (!cell || cell.disabled || !cell.press) return;
      if (cell.search == null) def.stopEditing(state);
      cell.press();
      if (!host.isLeaving()) host.render();
    },

    onKey(host, code, state) {
      if (state.editing) {
        // Up, Down and OK leave the box (OK and Down to what it found).
        if (code === KEY.UP || code === KEY.DOWN || code === KEY.ENTER) {
          def.stopEditing(state);
          const line = state.line;
          def.move(host, state, code === KEY.UP ? -1 : 1);
          if (state.line === line) host.render();
          return true;
        }
        // A key the box didn't take (the screen keeps them on old builds).
        def.type(host, state, code);
        return true;
      }
      if (spec.onKey && spec.onKey(host, code, state)) return true;
      if (def.type(host, state, code)) return true;
      if (code === KEY.UP || code === KEY.DOWN) {
        def.move(host, state, code === KEY.UP ? -1 : 1);
        return true;
      }
      if (code === KEY.LEFT || code === KEY.RIGHT) {
        const rows = def.rows(host, state);
        const count = rows[state.line]?.cells?.length || 1;
        const col = Math.max(
          0,
          Math.min(count - 1, (state.col || 0) + (code === KEY.LEFT ? -1 : 1))
        );
        if (col !== state.col) {
          state.col = col;
          state.index = `${state.line}.${state.col}`;
          host.render();
        }
        return true;
      }
      if (code === KEY.ENTER) {
        def.press(host, state);
        return true;
      }
      return true;
    },

    // Letters typed with the box not being edited start editing it.
    type(host, state, code) {
      const text = typed(code);
      if (!text && code !== 8) return false;
      const rows = def.rows(host, state);
      const at = searchLine(rows);
      if (at === -1) return false;
      state.query =
        code === 8 ? (state.query || "").slice(0, -1) : `${state.query || ""}${text}`.slice(0, 60);
      state.line = at;
      state.col = 0;
      state.top = 0;
      state.editing = true;
      host.render();
      return true;
    },

    onClick(host, el, state) {
      const pos = String(el?.dataset?.pos || "").split(".");
      if (pos.length !== 2) return;
      state.line = Number(pos[0]);
      state.col = Number(pos[1]);
      state.index = `${state.line}.${state.col}`;
      def.press(host, state);
    },

    onClose(host, state) {
      def.stopEditing(state);
      state.input = null;
      if (spec.onClose) spec.onClose(host, state);
    }
  };
  return def;
}

export { KEY };

// Sports (Nuvio + IPTV): the parts of Brian's Sports hub that plug into the
// screen (sportsScreen.js). The screen draws the top bar, All Events, the
// game page and the dialogs; a feature adds itself here by calling
// registerSports(kind, def) when its module loads, and gets listed in
// sportsExtensionList.js.
//
// Every callback gets `host`, the screen's API for features:
//   host.now()                 current time (ms)
//   host.settings()            Sports settings (SportsRepository.settings())
//   host.repo                  SportsRepository
//   host.events()              every game known (see sportsFeeds.js parseEvent)
//   host.matches()             Map: event id -> channel matches, best first
//   host.channelGroups(ev)     the game's matches with copies folded: [[match, ...], ...]
//   host.day()                 the day All Events shows (offset from today)
//   host.render()              redraw now; host.scheduleRender() redraw soon
//   host.mark(el)              highlight and focus `el` (clears other highlights)
//   host.openGame(ev)          open the game page; Back comes back where you were
//   host.play(channel)         watch a channel full screen (Back returns to Sports)
//   host.watchGame(ev)         Hold OK: the game's best channel
//   host.openPage(id)          switch page ("allEvents" or a registered page id)
//   host.toTopBar()            highlight this page's top-bar pill (returns true)
//   host.openDialog(def, args) show a dialog (see "dialogs" below)
//   host.closeDialog()
//   host.notice(text)          a short message at the bottom of the screen
//   host.gameEvent()           the game on the game page (or null)
//   host.isLeaving()           true once the screen is going away
// Drawing helpers (team bands, logos, times…) are in sportsParts.js.
//
// Focus: anything focusable is `class="focusable"` with `data-zone` set to
// your def's zone (below) and your own `data-pos`; call host.mark(el) to
// highlight it. Keys arrive as key codes (13 OK, 37 Left, 38 Up, 39 Right,
// 40 Down). Back is handled by the screen and asks you first where noted.
//
// Kinds:
//
// "pages": a top-bar page (My Sports, Tables, League Networks).
//   { id, label, icon: "<svg path d, 24x24 viewBox>", order (All Events is 20),
//     zone: "page:<id>",
//     enter(host, state)                 opened (state persists for the session)
//     render(host, state) -> html        the area under the top bar
//     focus(host, state, root)           after a redraw while the page has focus:
//                                        host.mark() the element you're on
//     onKey(host, code, state, event) -> bool    Up from your top row: return host.toTopBar()
//     onBack(host, state) -> bool        optional: Back inside the page (else the top bar)
//     onClick(host, el, state)           optional: pointer on one of your focusables }
//
// "topButtons": round buttons in the top bar, before the scores button.
//   { id, order, buttons(host) -> [{ key, label, icon?: "<svg path d>", emoji?,
//     selected?, press() }] }
//
// "gameTabs": game page tabs after Overview (highlighting a tab shows it).
//   A def with id "overview" replaces the built-in Overview panel.
//   { id, order, label(ev, host) -> text, available(ev, host) -> bool,
//     render(ev, host, state) -> html,
//     focusable(ev, host, state) -> bool   optional: Down from the tab enters the body
//     onKey(ev, host, code, state) -> bool optional: keys while in the body
//     onOk(ev, host, state)                optional: OK on the tab itself }
//
// "gameActions": buttons in the game page's button row (Android SportsAction).
//   { id, order, buttons(ev, host) -> [{ key, label, selected?, disabled?,
//     dot?: true (Record's red dot), team?: team (follow tint), press() }] }
//
// "channelInfo": what a feature adds to YOUR CHANNELS on the game page.
//   { id, order,
//     sort(groups, ev, host) -> groups        optional: your channel order
//     cardLine(match, ev, host) -> { text, tone: "good"|"warn"|"bad"|"dim" } | null
//                                            optional: replaces the guide line
//     cardDim(match, ev, host) -> bool        optional: drawn faded (broken)
//     summary(ev, host) -> { text, tone } | null   optional: the line under the heading
//     headButtons(ev, host) -> [{ key, label, disabled?, selected?, press() }]
//     recheck(ev, host)                       optional: Recheck was pressed }
//
// "gameColumns": what takes YOUR CHANNELS' place on the game page (Android:
//   a finished game shows REPLAYS & HIGHLIGHTS there). The first available wins.
//   { id, order, zone: "<data-zone of its focusables>",
//     available(ev, host) -> bool, render(ev, host) -> html,
//     replacesTab?: "<a gameTabs id it makes redundant>",
//     focus(ev, host, state, root) -> bool (false: nothing to highlight),
//     onKey(ev, host, code, state) -> bool (unhandled Left/Up go back to the
//       left column / the strip), onClick?(ev, host, el, state) }
//
// dialogs: host.openDialog(def, args) with
//   { render(host, state) -> html (inside the dialog box; state.args = args),
//     onKey(host, code, state) -> bool, onClick?(host, el, state),
//     onClose?(host, state), className?: "<extra class on .sports-dialog>" }
//   Focusables use data-zone="dialog"; Back closes the dialog.

export const SportsExtensions = {
  pages: [],
  topButtons: [],
  gameTabs: [],
  gameActions: [],
  channelInfo: [],
  gameColumns: []
};

export function registerSports(kind, def) {
  const list = SportsExtensions[kind];
  if (!list || !def) return;
  const at = list.findIndex((item) => item.id === def.id);
  if (at >= 0) list.splice(at, 1);
  list.push(def);
  list.sort((a, b) => (a.order || 0) - (b.order || 0));
}

// Asks each feature; one that fails doesn't take the page down with it.
export function ask(fn, fallback) {
  try {
    const value = fn();
    return value === undefined ? fallback : value;
  } catch (error) {
    console.warn("Sports feature failed", error);
    return fallback;
  }
}

// Sports (Nuvio + IPTV): the teams and leagues you follow, your reminders and
// score alert picks, kept on the TV the way sportsRepository.js keeps the
// Sports settings, apart from them (Android SportsRepository.updateFollows /
// SportsLive.pins). The rules are in sportsFollowsModel.js.
//
// SportsFollows.get() is Brian's SportsFollows with his field names:
//   { teams: [{ leagueId, teamId, name, abbr, color, logo }], leagues: [id],
//     words: [name], reminders: [{ eventId, title, startMs, autoSwitch }],
//     setUp, pins: [id], unpinned: [id], order: ["t:league:team" | "l:id" | "w:name"],
//     alertGames: [{ eventId, leagueId, startMs }] }
// A team's key is `${leagueId}:${teamId}`. Other features read it with
// get(), followsTeam(leagueId, teamId), followsLeague(leagueId), subscribe(fn).

import { LocalStore } from "../../core/storage/localStore.js";
import * as Model from "./sportsFollowsModel.js";

const FOLLOWS_KEY = "nuvioIptv.sportsFollows.v1";
const listeners = new Set();
// Pinned scores are kept in memory only (Android): a new start clears them.
let pinnedScores = [];

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (_) {
      // One listener going wrong shouldn't stop the rest.
    }
  });
}

export const SportsFollows = {
  get() {
    return Model.normalizeFollows(LocalStore.get(FOLLOWS_KEY, null));
  },

  // update(patch): a change to merge ({ pins: [...] }), or a function
  // follows -> follows. Saved, and every listener told.
  update(patch) {
    const before = this.get();
    const next =
      typeof patch === "function" ? patch(before) : patch ? { ...before, ...patch } : null;
    if (!next || next === before) return before;
    LocalStore.set(FOLLOWS_KEY, Model.normalizeFollows(next));
    notify();
    return this.get();
  },

  subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  followsTeam(leagueId, teamId) {
    return Model.followsTeam(this.get(), leagueId, teamId);
  },

  followsLeague(leagueId) {
    return Model.followsLeague(this.get(), leagueId);
  },

  toggleTeam(team) {
    return this.update((f) => Model.toggleTeam(f, team));
  },

  togglePin(leagueId) {
    return this.update((f) => Model.togglePin(f, leagueId));
  },

  toggleReminder(ev, now = Date.now()) {
    return this.update((f) => Model.toggleReminder(f, ev, now));
  },

  setAutoSwitch(ev, on) {
    return this.update((f) => Model.setAutoSwitch(f, ev, on));
  },

  dropReminder(eventId) {
    return this.update((f) => (Model.reminderFor(f, eventId) ? Model.dropReminder(f, eventId) : f));
  },

  toggleGameAlerts(ev, now = Date.now()) {
    return this.update((f) => Model.toggleGameAlerts(f, ev, now));
  },

  // ---- pinned scores (memory only) ----

  pinnedScores() {
    return pinnedScores.slice();
  },

  isPinned(eventId) {
    return pinnedScores.indexOf(eventId) !== -1;
  },

  /** Pins or unpins; true = it's pinned now. */
  togglePinnedScore(eventId) {
    pinnedScores = Model.togglePinnedScore(pinnedScores, eventId);
    notify();
    return this.isPinned(eventId);
  },

  unpinScores(ids) {
    if (!ids.length) return;
    pinnedScores = pinnedScores.filter((id) => ids.indexOf(id) === -1);
    notify();
  }
};

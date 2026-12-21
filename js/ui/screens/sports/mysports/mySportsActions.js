// Sports (Nuvio + IPTV): the game page's buttons for what you follow and what
// you asked about (Android SportsScreen.kt `actions`): Remind me, Auto-switch,
// Score alerts, Pin score and a follow button per team, each only when Brian's
// app shows it, with the same words and notices.

import { registerSports } from "../sportsExtensions.js";
import { orderedSides } from "../../../../livetv/sports/sportsCatalog.js";
import { SportsFollows } from "../../../../livetv/sports/sportsFollows.js";
import { SportsMyFeed } from "../../../../livetv/sports/sportsTeams.js";
import { hasScore } from "../../../../livetv/sports/sportsAlerts.js";
import {
  alertsFromFollows,
  followsTeam,
  reminderFor,
  sportsSetting,
  switchesFor
} from "../../../../livetv/sports/sportsFollowsModel.js";
import { keepHost } from "./mySportsParts.js";

// Remind me, Auto-switch, Score alerts (before Record).
registerSports("gameActions", {
  id: "mySportsReminders",
  order: 10,
  buttons(ev, host) {
    keepHost(host);
    const f = SportsFollows.get();
    const settings = host.settings();
    const out = [];
    if (ev.state === "PRE" && ev.hasTime) {
      const on = Boolean(reminderFor(f, ev.id));
      out.push({
        key: "remind",
        label: on ? "🔔  Reminder set" : "🔔  Remind me",
        selected: on,
        press: () => {
          SportsFollows.toggleReminder(ev, host.now());
          host.notice(on ? "Reminder cancelled" : "We'll remind you before it starts");
        }
      });
      // With a reminder: switch to the game by itself just before it starts.
      if (on) {
        const auto = switchesFor(f, settings, ev.id);
        out.push({
          key: "autoSwitch",
          label: auto ? "⏩  Auto-switch on" : "⏩  Auto-switch",
          selected: auto,
          press: () => {
            SportsFollows.setAutoSwitch(ev, !auto);
            host.notice(
              auto
                ? "It'll ask before switching"
                : "It'll switch to the game a minute before it starts"
            );
          }
        });
      }
    }
    // Score alerts for just this game, when its teams' scores don't come already.
    if (
      (ev.state === "PRE" || ev.state === "LIVE") &&
      orderedSides(ev).length === 2 &&
      !settings.hideScores &&
      !alertsFromFollows(f, settings, ev)
    ) {
      const on = f.alertGames.some((g) => g.eventId === ev.id);
      out.push({
        key: "alerts",
        label: on ? "📣  Score alerts on" : "📣  Score alerts",
        selected: on,
        press: () => {
          SportsFollows.toggleGameAlerts(ev, host.now());
          host.notice(
            on
              ? "Score alerts off for this game"
              : "You'll see this game's scores and the final result wherever you are"
          );
        }
      });
    }
    return out;
  }
});

// Pin the live score to the corner (up to three games; shows while something plays).
registerSports("gameActions", {
  id: "mySportsPin",
  order: 30,
  buttons(ev, host) {
    const settings = host.settings();
    if (
      ev.state !== "LIVE" ||
      orderedSides(ev).length !== 2 ||
      !hasScore(ev) ||
      settings.hideScores ||
      !sportsSetting(settings, "pinnedScores")
    )
      return [];
    const pinned = SportsFollows.isPinned(ev.id);
    return [
      {
        key: "pin",
        label: pinned ? "📌  Pinned" : "📌  Pin score",
        selected: pinned,
        press: () => {
          const now = SportsFollows.togglePinnedScore(ev.id);
          host.notice(now ? "Score pinned to the corner while you watch" : "Score unpinned");
        }
      }
    ];
  }
});

// ☆ Team / ★ Team, in the team's colour: follow or unfollow it.
registerSports("gameActions", {
  id: "mySportsFollow",
  order: 40,
  buttons(ev) {
    const f = SportsFollows.get();
    return orderedSides(ev).map((side) => {
      const following = followsTeam(f, ev.leagueId, side.team.id);
      return {
        key: `follow:${side.team.id}`,
        label: following ? `★  ${side.team.name}` : `☆  ${side.team.name}`,
        selected: following,
        team: side.team,
        press: () => {
          const next = SportsFollows.toggleTeam({
            ...side.team,
            leagueId: side.team.leagueId || ev.leagueId
          });
          void SportsMyFeed.load(next);
        }
      };
    });
  }
});

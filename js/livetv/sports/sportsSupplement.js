import { fetchText } from "../data/xtreamClient.js";
import { allLeagues, setScheduleLeagues } from "./sportsCatalog.js";
import { createFeedCache, HOUR, MINUTE } from "./sportsFeedPolicy.js";
import {
  DATA_URL,
  parseFixtures,
  parseFootballIndex,
  parseFootballLeague,
  parseWrestling
} from "./sportsSchedules.js";
import { createTvListingOverlay, countriesFor, parseTvListings } from "./sportsListings.js";
import { createTeamColors } from "./sportsTeamColors.js";
import { fixRugbyLive, parseRugbyLive, rugbyLiveApplies } from "./sportsRugbyLive.js";

export const getPublicJson = createFeedCache(async (url) =>
  JSON.parse(await fetchText(url, { headers: { Accept: "application/json" }, timeoutMs: 20000 }))
);
const readSchedule = async (url, age) => {
  const root = await getPublicJson(url, age);
  if (!Array.isArray(root?.events)) throw new Error("Invalid sports schedule");
  return root;
};
const overlayTv = createTvListingOverlay(),
  colors = createTeamColors();
let index = [],
  indexAt = 0,
  folder = "sportsdb/",
  tv = null,
  rugby = null,
  colorsAt = 0,
  tvAt = 0,
  rugbyAt = 0;
let inFlight = null;
const schedules = new Map();
const busy = (events, now) =>
  events.some(
    (e) =>
      e.state === "LIVE" ||
      (e.state === "PRE" && e.startMs >= now - 20 * MINUTE && e.startMs <= now + 15 * MINUTE)
  );

export function supplementEvents() {
  const all = [];
  const aliased = new Set(
    index
      .filter((e) => e.alias && schedules.get(`tsdb|${e.league.id}`)?.good)
      .map((e) => e.league.id)
  );
  schedules.forEach((row, key) =>
    row.events.forEach((ev) => {
      if (key.indexOf("tsdb|") === 0 || !aliased.has(ev.leagueId)) all.push(ev);
    })
  );
  return all;
}
export function decorateSports(events, settings, now) {
  return overlayTv(
    colors.paint(events.map((e) => fixRugbyLive(e, rugby, now))),
    tv,
    countriesFor(settings)
  );
}
export function refreshSupplement({ now, force, events, runLimited, onChange }) {
  if (inFlight) return inFlight;
  const attempt = async (read) => {
    try {
      await read();
    } catch (_) {
      /* Last good data remains visible. */
    }
  };
  const run = async () => {
    const updateIndex = attempt(async () => {
      if (now - indexAt < (force ? 30 * MINUTE : 12 * HOUR)) return;
      let root;
      for (const path of [folder, folder === "sportsdb/" ? "football/" : "sportsdb/"]) {
        try {
          root = await getPublicJson(DATA_URL + path + "index.json", 30 * MINUTE);
          const parsed = parseFootballIndex(root);
          if (!parsed.length) continue;
          folder = path;
          index = parsed;
          indexAt = now;
          setScheduleLeagues(index.filter((e) => !e.alias).map((e) => e.league));
          onChange();
          return;
        } catch (_) {
          /* Try the older export layout. */
        }
      }
      indexAt = now - 11 * HOUR;
    });
    const overlays = runLimited(
      [
        async () => {
          if (now - tvAt >= 6 * HOUR) {
            tvAt = now - 6 * HOUR + 5 * MINUTE;
            const next = parseTvListings(
              await readSchedule(DATA_URL + "sportsdb/tv.json", 30 * MINUTE)
            );
            if (next.size) {
              tv = next;
              tvAt = now;
              onChange();
            }
          }
        },
        async () => {
          if (now - colorsAt >= 12 * HOUR) {
            colorsAt = now - 12 * HOUR + 5 * MINUTE;
            await updateIndex;
            if (colors.load(await getPublicJson(DATA_URL + "sportsdb/colors.json", 30 * MINUTE))) {
              colorsAt = now;
              onChange();
            }
          }
        },
        async () => {
          if (now - rugbyAt >= 3 * MINUTE && events.some(rugbyLiveApplies)) {
            rugbyAt = now;
            const root = await getPublicJson(DATA_URL + "sportsdb/rugby-live.json", 3 * MINUTE);
            if (Array.isArray(root?.games)) {
              rugby = parseRugbyLive(root);
              onChange();
            }
          }
        }
      ],
      2,
      attempt
    );
    await updateIndex;
    const read = async (key, age, fetch) => {
      const old = schedules.get(key);
      if (old && now - old.at < age) return;
      try {
        schedules.set(key, { at: now, events: await fetch(), good: true });
        onChange();
      } catch (_) {
        schedules.set(key, {
          at: now - age + 5 * MINUTE,
          events: old?.events || [],
          good: old?.good || false
        });
      }
    };
    await Promise.all([
      overlays,
      runLimited(
        [
          ...index.map((entry) => async () => {
            const key = `tsdb|${entry.league.id}`,
              old = schedules.get(key);
            const age = busy(old?.events || [], now) ? 4 * MINUTE : force ? 30 * MINUTE : 3 * HOUR;
            await read(key, age, async () => {
              const file = `${entry.tsdbId}.json`;
              let root;
              try {
                root = await readSchedule(DATA_URL + folder + file, MINUTE);
              } catch (e) {
                if (e.status !== 404) throw e;
                root = await readSchedule(
                  DATA_URL + (folder === "sportsdb/" ? "football/" : "sportsdb/") + file,
                  MINUTE
                );
              }
              return parseFootballLeague(entry, root, now);
            });
          }),
          ...allLeagues()
            .filter(
              (l) =>
                l.fixtureSlug &&
                !index.some(
                  (entry) =>
                    entry.alias && entry.league.id === l.id && schedules.get(`tsdb|${l.id}`)?.good
                )
            )
            .map(
              (l) => () =>
                read(`fx|${l.id}`, force ? 30 * MINUTE : 12 * HOUR, async () =>
                  parseFixtures(
                    l,
                    await readSchedule(
                      `https://sporting-events.org/data/${l.fixtureSlug}.json`,
                      30 * MINUTE
                    )
                  )
                )
            ),
          () =>
            read("wrestling", force ? 30 * MINUTE : 12 * HOUR, async () =>
              parseWrestling(await readSchedule(DATA_URL + "wrestling.json", 30 * MINUTE), now)
            )
        ],
        4,
        attempt
      )
    ]);
  };
  inFlight = run().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

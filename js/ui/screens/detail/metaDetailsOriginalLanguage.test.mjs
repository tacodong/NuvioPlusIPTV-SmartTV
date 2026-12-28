// The globe on a title's page (feature multi-language).
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const source = (
  await readFile(
    new URL("./metaDetailsScreenMethods-29-original-language.js", import.meta.url),
    "utf8"
  )
)
  .replace(/^import .*$/gm, "")
  .replace("export function", "function");

function createScreen({ enrichMeta }) {
  let switchedBack = false;
  const context = {
    internals: {
      t: (key) => key,
      escapeAttribute: String,
      normalizeEpisodes: (videos) => videos.map((video) => ({ ...video })),
      Router: { captureCurrentRouteState() {} }
    },
    pickedOriginalLanguages: () => [],
    isSwitchedBack: () => switchedBack,
    toggleOriginalLanguage: () => {
      switchedBack = !switchedBack;
    }
  };
  vm.runInNewContext(`${source}\nglobalThis.api = createMetaDetailsScreenMethods29();`, context);
  const base = { id: "tt1", name: "Addon name", videos: [{ id: "e1", title: "One" }] };
  return Object.assign(
    {
      detailLoadToken: 1,
      params: {},
      meta: {
        id: "tt1",
        name: "오징어 게임",
        mdbListRatings: { imdb: 8 },
        videos: [{ id: "e1", title: "하나" }],
        originalLanguageKey: "tv:1",
        untranslatedMeta: base
      },
      nextEpisodeToWatch: { id: "e1", title: "하나" },
      updateRenderedDetailSections() {},
      enrichMeta
    },
    context.api
  );
}

test("the globe is there only when the option applies to the title", () => {
  const screen = createScreen({});
  assert.match(screen.renderOriginalLanguageButton(), /is-selected.*hero_show_display_language/);
  delete screen.meta.originalLanguageKey;
  assert.equal(screen.renderOriginalLanguageButton(), "");
});

test("pressing it replaces the text from the add-on's title and keeps the rest", async () => {
  let start = null;
  const screen = createScreen({
    enrichMeta: async (meta) => {
      start = meta;
      return { ...meta, originalLanguageKey: "tv:1" };
    }
  });
  await screen.toggleOriginalLanguageFromHero();
  assert.equal(start.name, "Addon name");
  assert.equal(screen.meta.name, "Addon name");
  assert.equal(screen.meta.mdbListRatings.imdb, 8);
  assert.equal(screen.nextEpisodeToWatch.title, "One");
  assert.match(screen.renderOriginalLanguageButton(), /hero_show_original_language/);
  assert.doesNotMatch(screen.renderOriginalLanguageButton(), /is-selected/);
});

test("without an answer from TMDB the text and the globe stay", async () => {
  const screen = createScreen({ enrichMeta: async (meta) => meta });
  await screen.toggleOriginalLanguageFromHero();
  assert.equal(screen.meta.name, "오징어 게임");
  assert.match(screen.renderOriginalLanguageButton(), /is-selected/);
});

test("the resume line names the episode in the language on the page", async () => {
  const screen = createScreen({
    enrichMeta: async (meta) => ({ ...meta, originalLanguageKey: "tv:1" })
  });
  screen.meta.untranslatedMeta.videos = [{ id: "e1", season: 1, episode: 1, title: "One" }];
  screen.episodes = [{ id: "e1", season: 1, episode: 1, title: "하나" }];
  assert.equal(screen.shownEpisodeTitle(1, 1), "하나");
  await screen.toggleOriginalLanguageFromHero();
  assert.equal(screen.shownEpisodeTitle(1, 1), "One");
  assert.equal(screen.shownEpisodeTitle(1, 2), "");
  assert.equal(screen.shownEpisodeTitle(0, 0), "");
});

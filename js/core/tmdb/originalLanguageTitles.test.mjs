// Original-language titles in TMDB requests, results and saved text (feature multi-language).
import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";

const rows = new Map();
globalThis.localStorage = {
  get length() {
    return rows.size;
  },
  key: (index) => [...rows.keys()][index] ?? null,
  getItem: (key) => (rows.has(key) ? rows.get(key) : null),
  setItem: (key, value) => rows.set(key, String(value)),
  removeItem: (key) => rows.delete(key),
  clear: () => rows.clear()
};
globalThis.__NUVIO_ENV__ = { TMDB_API_KEY: "test" };

const { TmdbMetadataService } = await import("./tmdbMetadataService.js");
const { TmdbSettingsStore } = await import("../../data/local/tmdbSettingsStore.js");
const { originalTextTag, toggleOriginalLanguage } = await import("./originalLanguagePreference.js");
const { getCachedContinueWatchingEnrichment, saveContinueWatchingEnrichment } =
  await import("../../ui/screens/home/homeScreenHelpers-10-get-cached-continue-watching-enrichment.js");
const { readLibraryPremiereCache, writeLibraryPremiereCache } =
  await import("../../ui/screens/home/libraryPremieres.js");

let calls = [];
let nextId = 1000;
let seasonFails = false;
let madeInEnglish = false;

const logo = (code, path) => ({
  iso_639_1: code,
  iso_3166_1: null,
  file_path: path,
  vote_average: 5
});
const details = () => ({
  name: "Squid Game",
  original_name: "오징어 게임",
  original_language: "ko",
  origin_country: ["KR"],
  overview: "English overview",
  images: { logos: [logo("en", "/en.png")] },
  videos: { results: [{ key: "x", site: "YouTube", type: "Trailer", official: true }] },
  translations: {
    translations: [
      {
        iso_639_1: "ko",
        iso_3166_1: "KR",
        data: { name: "오징어 게임", overview: "한국어 줄거리" }
      }
    ]
  }
});
const season = (language) => ({
  episodes: language.startsWith("ko")
    ? [
        { episode_number: 1, name: "무궁화 꽃이 피던 날", overview: " " },
        { episode_number: 2, name: "", overview: "지옥" }
      ]
    : [
        { episode_number: 1, name: "Red Light", overview: "One" },
        { episode_number: 2, name: "Hell", overview: "Two" }
      ]
});

globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  calls.push(url);
  const language = url.searchParams.get("language") || "";
  const failed = seasonFails && url.pathname.includes("/season/") && language.startsWith("ko");
  const body = url.pathname.includes("/season/")
    ? season(language)
    : url.pathname.endsWith("/images")
      ? { logos: [logo("ko", "/ko.png")] }
      : madeInEnglish
        ? {
            ...details(),
            original_name: "Squid Game",
            original_language: "en",
            origin_country: ["US"]
          }
        : details();
  const text = JSON.stringify(body);
  return {
    ok: !failed,
    status: failed ? 500 : 200,
    headers: { get: () => null },
    json: async () => body,
    text: async () => text
  };
};

const show = (tmdbId) =>
  TmdbMetadataService.fetchEnrichment({
    tmdbId,
    contentType: "series",
    language: "en",
    includeCredits: false
  });
const episodes = (tmdbId) =>
  TmdbMetadataService.fetchEpisodeEnrichment({ tmdbId, seasonNumbers: [1], language: "en" });
const paths = () => calls.map((url) => url.pathname.replace(/^\/3/, ""));

beforeEach(() => {
  rows.clear();
  calls = [];
  seasonFails = false;
  madeInEnglish = false;
  nextId += 1;
  TmdbSettingsStore.set({ enabled: true, language: "en" });
});

test("with the option off, requests and text are as before", async () => {
  const [result, map] = await Promise.all([show(nextId), episodes(nextId)]);
  assert.equal(calls.length, 2);
  assert.equal(
    calls[0].search,
    "?api_key=test&language=en&append_to_response=images,release_dates,content_ratings,videos,external_ids&include_image_language=en%2Cnull"
  );
  assert.equal(result.localizedTitle, "Squid Game");
  assert.equal(result.description, "English overview");
  assert.match(result.logo, /en\.png$/);
  assert.equal("originalLanguageKey" in result, false);
  assert.equal(map.get("1:1").title, "Red Light");
});

test("with it on, title, description, logo and episodes use the original language", async () => {
  TmdbSettingsStore.set({ preferOriginalLanguage: true });
  const [result, map] = await Promise.all([show(nextId), episodes(nextId)]);
  assert.equal(result.localizedTitle, "오징어 게임");
  assert.equal(result.description, "한국어 줄거리");
  assert.match(result.logo, /ko\.png$/);
  assert.equal(result.originalLanguageKey, `tv:${nextId}`);
  // Each part of an episode falls back on its own.
  assert.equal(map.get("1:1").title, "무궁화 꽃이 피던 날");
  assert.equal(map.get("1:1").overview, "One");
  assert.equal(map.get("1:2").title, "Hell");
  assert.equal(map.get("1:2").overview, "지옥");
  // The episodes read the show's language from the title's request: no second details request.
  assert.deepEqual(paths().sort(), [
    `/tv/${nextId}`,
    `/tv/${nextId}/images`,
    `/tv/${nextId}/season/1`,
    `/tv/${nextId}/season/1`
  ]);
  assert.ok(calls.some((url) => url.searchParams.get("language") === "ko-KR"));
});

test("a few picked languages get their logo without another request", async () => {
  TmdbSettingsStore.set({ preferOriginalLanguage: true, originalLanguages: ["ja", "zh"] });
  const [result] = await Promise.all([show(nextId), episodes(nextId)]);
  assert.equal(calls[0].searchParams.get("include_image_language"), "en,null,ja,zh,cn");
  assert.equal(result.localizedTitle, "Squid Game", "Korean isn't picked");
  assert.equal("originalLanguageKey" in result, false);
  assert.equal(calls.length, 2, "no extra season for a show the option doesn't apply to");

  TmdbSettingsStore.set({ originalLanguages: ["ko"] });
  calls = [];
  assert.equal((await show(nextId + 5000)).localizedTitle, "오징어 게임");
  assert.equal(calls[0].searchParams.get("include_image_language"), "en,null,ko");
});

test("the globe switches one title back and keeps its key", async () => {
  TmdbSettingsStore.set({ preferOriginalLanguage: true });
  toggleOriginalLanguage(`tv:${nextId}`);
  toggleOriginalLanguage(`movie:${nextId}`);
  toggleOriginalLanguage(`movie:${nextId}`);
  assert.deepEqual(TmdbSettingsStore.get().originalLanguageOptOut, [`tv:${nextId}`]);
  const [result, map] = await Promise.all([show(nextId), episodes(nextId)]);
  assert.equal(result.localizedTitle, "Squid Game");
  assert.equal(result.originalLanguageKey, `tv:${nextId}`);
  assert.equal(map.get("1:1").title, "Red Light");
  assert.equal(calls.length, 2);
});

test("episodes keep the metadata language when the original season fails", async () => {
  TmdbSettingsStore.set({ preferOriginalLanguage: true });
  seasonFails = true;
  const map = await episodes(nextId);
  assert.equal(map.get("1:1").title, "Red Light");
  assert.equal(map.get("1:2").overview, "Two");
});

test("text saved for Home is dropped when the option, the languages or the globe change", () => {
  const item = { contentId: "tt1", contentType: "movie", title: "T", poster: "p.jpg" };
  const saved = () => Boolean(getCachedContinueWatchingEnrichment(item));
  const save = () => {
    const tag = originalTextTag();
    saveContinueWatchingEnrichment(tag ? { ...item, originalTextTag: tag } : item);
    writeLibraryPremiereCache([{ id: "tt2", ...(tag ? { originalTextTag: tag } : {}) }]);
  };
  const premieres = () => readLibraryPremiereCache().length;

  save();
  assert.equal(originalTextTag(), "");
  assert.equal(JSON.stringify([...rows.values()]).includes("originalTextTag"), false);
  assert.ok(saved() && premieres() === 1);

  const changes = [
    { preferOriginalLanguage: true },
    { originalLanguages: ["ko"] },
    { originalLanguageOptOut: ["tv:1"] },
    { preferOriginalLanguage: false }
  ];
  changes.forEach((change) => {
    TmdbSettingsStore.set(change);
    assert.ok(!saved() && premieres() === 0, JSON.stringify(change));
    save();
    assert.ok(saved() && premieres() === 1, JSON.stringify(change));
  });
});

test("a title made in the metadata language has no globe", async () => {
  TmdbSettingsStore.set({ preferOriginalLanguage: true });
  madeInEnglish = true;
  const [result, map] = await Promise.all([show(nextId), episodes(nextId)]);
  assert.equal(result.localizedTitle, "Squid Game");
  assert.equal("originalLanguageKey" in result, false);
  assert.equal(map.get("1:1").title, "Red Light");
});

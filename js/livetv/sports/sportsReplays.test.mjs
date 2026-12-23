import assert from "node:assert/strict";
import test from "node:test";
import {
  findMlbGame,
  mergeReplays,
  parseEspnReplays,
  parseMlbReplays,
  replayDetail,
  youtubeId
} from "./sportsReplays.js";

const HLS = "https://media.example/clip.m3u8";
const MP4 = "https://media.example/clip.mp4";

test("ESPN summary prioritizes HLS and labels coverage", () => {
  const rows = parseEspnReplays({
    videos: [
      null,
      {
        id: 12,
        headline: "The comeback",
        duration: 125,
        tracking: { coverageType: "Game Highlight" },
        links: { source: { HLS: { href: HLS }, HD: { href: MP4 }, href: MP4 } }
      },
      { headline: "Bad link", links: { source: { href: "http://media.example/clip.mp4" } } }
    ]
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, "espn:12");
  assert.deepEqual(rows[0].urls, [HLS, MP4]);
  assert.equal(replayDetail(rows[0]), "Highlights · ESPN · 2:05");
});

test("ESPN thumbnail accepts HTTPS text and objects and prefers TV-sized pictures", () => {
  const small = "https://images.example/440.jpg";
  const large = "https://images.example/1920.jpg";
  const sources = [
    small,
    { href: small },
    "http://images.example/440.jpg",
    undefined,
    [
      { href: large, width: 1920, height: 1080 },
      { href: small, width: 440, height: 248 }
    ]
  ];
  const videos = sources.map((thumbnail, id) => ({
    id,
    headline: `Clip ${id}`,
    thumbnail,
    links: { source: { href: MP4 } }
  }));
  assert.deepEqual(
    parseEspnReplays({ videos }).map((row) => row.thumbnail),
    [small, small, "", "", small]
  );
});

const event = {
  startMs: Date.parse("2026-08-04T22:00Z"),
  away: { team: { name: "Blue Jays", fullName: "Toronto Blue Jays" } },
  home: { team: { name: "Yankees", fullName: "New York Yankees" } }
};

function game(gamePk, gameDate, away = "Toronto Blue Jays", home = "New York Yankees") {
  return {
    gamePk,
    gameDate,
    teams: { away: { team: { name: away } }, home: { team: { name: home } } }
  };
}

test("MLB pairs teams and chooses the closest scheduled start in a doubleheader", () => {
  const games = [
    game(1, "2026-08-04T22:00Z", "New York Yankees", "Toronto Blue Jays"),
    game(2, "2026-08-04T18:30Z"),
    game(3, "2026-08-04T22:01Z"),
    game(4, "2026-08-05T04:00Z")
  ];
  assert.equal(findMlbGame(event, { dates: [null, { games }] }), 3);
  assert.equal(findMlbGame(event, { dates: [{ games: [games[0], games[3]] }] }), null);
});

test("MLB clip selection and merge follow Brian's labels, priorities, deduplication and play cap", () => {
  const rows = parseMlbReplays({
    highlights: {
      highlights: {
        items: [
          {
            id: "a",
            title: "Condensed Game",
            duration: "00:09:14",
            playbacks: [{ name: "mp4Avc", url: MP4 }, { url: HLS }]
          },
          {
            id: "b",
            headline: "A close game",
            keywordsAll: [{ value: "GAME-RECAP" }],
            playbacks: [{ url: `${MP4}?v=2` }]
          }
        ]
      }
    }
  });
  assert.deepEqual(rows[0].urls, [HLS, MP4]);
  assert.equal(replayDetail(rows[0]), "Condensed game · MLB · 9:14");
  assert.equal(rows[1].kind, "recap");
  const plays = Array.from({ length: 33 }, (_, i) => ({
    id: `play:${i}`,
    kind: "play",
    from: "ESPN",
    url: `${HLS}?id=${i}`
  }));
  const merged = mergeReplays(plays.concat(rows[1], rows[0], rows[0]));
  assert.equal(merged.length, 32);
  assert.deepEqual(merged.map((row) => row.kind).slice(0, 3), ["condensed", "recap", "play"]);
});

test("YouTube playback IDs are accepted only from supported YouTube URLs", () => {
  assert.equal(youtubeId("https://www.youtube.com/watch?feature=x&v=AbcD-Ef_123"), "AbcD-Ef_123");
  assert.equal(youtubeId("https://youtu.be/AbcD-Ef_123?t=1"), "AbcD-Ef_123");
  assert.equal(youtubeId("https://www.youtube.com.evil.example/watch?v=AbcD-Ef_123"), "");
  assert.equal(youtubeId("https://www.youtube.com/embed/AbcD-Ef_123X"), "");
});

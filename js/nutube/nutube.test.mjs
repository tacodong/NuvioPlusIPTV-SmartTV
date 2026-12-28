import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createSkipper, hashPrefix, segmentsFor } from "./sponsorBlock.js";
import {
  captionAt,
  orderCaptionTracks,
  parseCaptions,
  pickCaptionTrack
} from "./youtubeCaptions.js";
import { continuationOf, parseItems, parsePlayback, parseShelves } from "./youtubeParse.js";
import {
  levelForHeight,
  qualityChoices,
  soundRank,
  tidyMasterPlaylist
} from "./youtubePlaylist.js";

const runs = (text) => ({ runs: [{ text }] });
const owner = (name, browseId) => ({
  runs: [{ text: name, navigationEndpoint: { browseEndpoint: { browseId } } }]
});
const video = (videoId, extra = {}) => ({
  videoRenderer: {
    videoId,
    title: runs(`Video ${videoId}`),
    ownerText: owner("NASA", "UC1"),
    shortViewCountText: { simpleText: "2M views" },
    publishedTimeText: { simpleText: "1 day ago" },
    lengthText: { simpleText: "2:25" },
    ...extra
  }
});

test("search results become videos and channels, each once and in order", () => {
  const items = parseItems([
    {
      channelRenderer: {
        channelId: "UC1",
        title: { simpleText: "NASA" },
        videoCountText: { simpleText: "15M subscribers" },
        thumbnail: { thumbnails: [{ url: "//yt3.example/a", width: 176 }] }
      }
    },
    video("a"),
    video("a"),
    video("b", {
      lengthText: undefined,
      badges: [{ metadataBadgeRenderer: { style: "BADGE_STYLE_TYPE_LIVE_NOW" } }]
    }),
    video("c", {
      lengthText: undefined,
      thumbnailOverlays: [{ thumbnailOverlayTimeStatusRenderer: { style: "LIVE" } }]
    }),
    video("soon", { upcomingEventData: { startTime: "1" } })
  ]);
  assert.deepEqual(
    items.map((item) => [item.kind, item.id, item.live || false]),
    [
      ["channel", "UC1", false],
      ["video", "a", false],
      ["video", "b", true],
      ["video", "c", true]
    ]
  );
  assert.equal(items[0].image, "https://yt3.example/a");
  assert.equal(items[1].meta, "2M views · 1 day ago");
  assert.equal(items[1].channelId, "UC1");
  assert.equal(items[1].length, "2:25");
});

const lockup = (type, id, rows) => ({
  lockupViewModel: {
    contentType: `LOCKUP_CONTENT_TYPE_${type}`,
    contentId: id,
    contentImage: {
      thumbnailViewModel: { overlays: [{ thumbnailBadgeViewModel: { text: "3:10" } }] }
    },
    metadata: {
      lockupMetadataViewModel: {
        title: { content: `Lockup ${id}` },
        metadata: {
          contentMetadataViewModel: {
            metadataRows: rows.map((row) => ({
              metadataParts: row.map((content) => ({ text: { content } }))
            }))
          }
        }
      }
    }
  }
});

test("shelves keep only videos, and drop out when they have none", () => {
  const shelf = (title, contents) => ({ richShelfRenderer: { title: runs(title), contents } });
  const shelves = parseShelves([
    shelf("Hits", [
      lockup("VIDEO", "v1", [["Artist"], ["5M views", "2 days ago"]]),
      lockup("PLAYLIST", "p1", [["YouTube Music"]])
    ]),
    shelf("Mixes", [lockup("PLAYLIST", "p2", [["YouTube Music"]])])
  ]);
  assert.equal(shelves.length, 1);
  assert.equal(shelves[0].items.length, 1);
  assert.equal(shelves[0].items[0].channel, "Artist");
  assert.equal(shelves[0].items[0].meta, "5M views · 2 days ago");
  assert.equal(shelves[0].items[0].length, "3:10");
});

test("a channel page's videos don't take the views for the channel's name", () => {
  const [item] = parseItems(lockup("VIDEO", "v1", [["5M views", "2 days ago"]]));
  assert.equal(item.channel, "");
  assert.equal(item.meta, "5M views · 2 days ago");
});

test("the next page is the one that loads on scroll", () => {
  const next = (trigger, token) => ({
    continuationItemRenderer: {
      trigger,
      continuationEndpoint: { continuationCommand: { token } }
    }
  });
  const reply = [
    next("CONTINUATION_TRIGGER_ON_CLICK", "x"),
    next("CONTINUATION_TRIGGER_ON_ITEM_SHOWN", "y")
  ];
  assert.equal(continuationOf(reply), "y");
  assert.equal(continuationOf([]), "");
});

test("a video that can't play gives YouTube's reason", () => {
  const refuse = (status, reason) => () => parsePlayback({ playabilityStatus: { status, reason } });
  assert.throws(refuse("ERROR", "Video unavailable"), {
    message: "Video unavailable",
    botCheck: false
  });
  assert.throws(refuse("LOGIN_REQUIRED", "Sign in to confirm you’re not a bot"), {
    botCheck: true
  });
  assert.throws(refuse("LOGIN_REQUIRED", "Sign in to confirm your age"), { botCheck: false });
  const info = parsePlayback({
    streamingData: { hlsManifestUrl: "https://m.example/x" },
    videoDetails: { title: "T", isLive: true },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          { baseUrl: "https://c.example/", languageCode: "en", kind: "asr", name: runs("English") }
        ]
      }
    }
  });
  assert.equal(info.live, true);
  assert.deepEqual(info.captions, [
    { url: "https://c.example/", language: "en", automatic: true, name: "English" }
  ]);
});

const variant = (codec, size, name, extra = "FRAME-RATE=30,VIDEO-RANGE=SDR") =>
  `#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="${codec},mp4a.40.2",RESOLUTION=${size},${extra}\n${name}`;
const master = (...variants) =>
  ["#EXTM3U", '#EXT-X-MEDIA:URI="a",TYPE=AUDIO,GROUP-ID="233"', ...variants].join("\n");
const names = (text) =>
  tidyMasterPlaylist(text)
    .split("\n")
    .filter((line) => !line.startsWith("#"));

test("slideshow and HDR versions are left out of the qualities", () => {
  const list = master(
    variant("vp09.00.40.08", "1920x1080", "good"),
    variant("vp09.00.40.08", "1920x1080", "slides", "FRAME-RATE=1,VIDEO-RANGE=SDR"),
    variant("vp09.02.51.10", "3840x2160", "hdr", "FRAME-RATE=60,VIDEO-RANGE=PQ")
  );
  assert.deepEqual(names(list), ["good"]);
  assert.match(tidyMasterPlaylist(list), /GROUP-ID/);
  const segments = "#EXTM3U\n#EXTINF:5,\nseg";
  assert.equal(tidyMasterPlaylist(segments), segments);
  const onlyHdr = master(variant("vp09.02.51.10", "3840x2160", "hdr", "VIDEO-RANGE=PQ"));
  assert.equal(tidyMasterPlaylist(onlyHdr), onlyHdr);
});

test("a video keeps one kind of picture, so changing quality never changes codec", () => {
  const h264 = variant("avc1.640028", "1920x1080", "h264");
  const vp9 = variant("vp09.00.40.08", "1920x1080", "vp9");
  assert.deepEqual(names(master(h264, vp9)), ["vp9"]);
  assert.deepEqual(names(master(h264, variant("vp09.00.50.08", "3840x2160", "4k"))), ["4k"]);
  assert.deepEqual(names(master(h264, variant("vp09.00.10.08", "640x360", "low"))), ["h264"]);
  assert.deepEqual(names(master(h264)), ["h264"]);
});

test("one quality per height, and the nearest one below a preference", () => {
  const levels = [
    { height: 360, bitrate: 1 },
    { height: 1080, bitrate: 5 },
    { height: 1080, bitrate: 9 },
    { height: 720, bitrate: 3 }
  ];
  assert.deepEqual(qualityChoices(levels), [
    { height: 1080, level: 2 },
    { height: 720, level: 3 },
    { height: 360, level: 0 }
  ]);
  assert.deepEqual(
    qualityChoices([
      { width: 1920, height: 960 },
      { width: 720, height: 1280 },
      { width: 480, height: 360 }
    ]).map((choice) => choice.height),
    [1080, 720, 360]
  );
  assert.equal(levelForHeight(levels, 0), -1);
  assert.equal(levelForHeight(levels, 2160), 2);
  assert.equal(levelForHeight(levels, 480), 0);
  assert.equal(levelForHeight(levels, 100), 0);
});

test("captions show one line at a time", () => {
  const cues = parseCaptions({
    events: [
      { tStartMs: 0, dDurationMs: 5000 },
      { tStartMs: 1000, dDurationMs: 4000, segs: [{ utf8: "one " }, { utf8: "two" }] },
      { tStartMs: 2000, dDurationMs: 500, segs: [{ utf8: "\n" }] },
      { tStartMs: 3000, dDurationMs: 2000, segs: [{ utf8: "three" }] }
    ]
  });
  assert.equal(captionAt(cues, 0.5), "");
  assert.equal(captionAt(cues, 2.5), "one two");
  assert.equal(captionAt(cues, 3), "three");
  assert.equal(captionAt(cues, 5), "");
  assert.equal(captionAt([], 5), "");
});

test("written captions win over automatic ones", () => {
  const tracks = [
    { language: "en", automatic: true },
    { language: "en-GB", automatic: false },
    { language: "de", automatic: false }
  ];
  assert.equal(pickCaptionTrack(tracks, "en"), tracks[1]);
  assert.equal(pickCaptionTrack(tracks, "de-DE"), tracks[2]);
  assert.equal(pickCaptionTrack(tracks, "fr"), null);
  assert.equal(pickCaptionTrack(tracks, ""), null);
  const list = ["ar", "de", "en-US", "fr"].map((language) => ({ language }));
  assert.deepEqual(
    orderCaptionTracks(list, "fr-FR").map((track) => track.language),
    ["fr", "en-US", "ar", "de"]
  );
});

test("SponsorBlock takes this video's skippable parts and skips each once", () => {
  assert.equal(
    hashPrefix("dQw4w9WgXcQ"),
    createHash("sha256").update("dQw4w9WgXcQ").digest("hex").slice(0, 4)
  );
  const part = (start, end, category = "sponsor", actionType = "skip") => ({
    segment: [start, end],
    category,
    actionType
  });
  const parts = segmentsFor(
    [
      { videoID: "other", segments: [part(0, 9)] },
      {
        videoID: "mine",
        segments: [part(50, 60), part(10, 20), part(1, 2, "sponsor", "mute"), part(3, 4, "filler")]
      }
    ],
    "mine",
    ["sponsor"]
  );
  assert.deepEqual(
    parts.map(({ start, end }) => [start, end]),
    [
      [10, 20],
      [50, 60]
    ]
  );
  const skipper = createSkipper(parts);
  assert.equal(skipper.at(5), null);
  assert.equal(skipper.at(19.8), null);
  assert.equal(skipper.at(12).end, 20);
  assert.equal(skipper.at(12), null);
  assert.equal(skipper.at(55).end, 60);
  assert.deepEqual(segmentsFor(null, "mine", ["sponsor"]), []);
});

test("a dubbed video plays its own sound, not the first dub in the list", () => {
  const track = (group, id, name, extra = "DEFAULT=NO") =>
    `#EXT-X-MEDIA:URI="https://x/${group}/${id}",TYPE=AUDIO,GROUP-ID="${group}",LANGUAGE="${id.split(".")[0]}",NAME="${name}",YT-EXT-AUDIO-CONTENT-ID="${id}",${extra},AUTOSELECT=YES`;
  const tidied = tidyMasterPlaylist(
    [
      "#EXTM3U",
      track("233", "ar.10", "Arabic - dubbed-auto"),
      track("233", "en-US.4", "English (US) - original"),
      track("234", "ar.10", "Arabic - dubbed-auto"),
      track("234", "en-US.4", "English (US) - original"),
      '#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="vp09.00,mp4a.40.2",RESOLUTION=1920x1080,AUDIO="234"',
      "https://x/v"
    ].join("\n")
  );
  const sounds = tidied.split("\n").filter((line) => line.startsWith("#EXT-X-MEDIA"));
  assert.equal(sounds.length, 4);
  ["233", "234"].forEach((group) => {
    const own = sounds.filter((line) => line.includes(`GROUP-ID="${group}"`));
    assert.match(own[0], /en-US\.4/);
    assert.deepEqual(
      own.map((line) => /DEFAULT=YES/.test(line)),
      [true, false]
    );
  });
  assert.ok(tidied.includes("https://x/v"));
  // A video from elsewhere keeps its own language, even with an English dub.
  assert.ok(
    soundRank(track("233", "ko.4", "Korean - original")) <
      soundRank(track("233", "en.3", "English - dubbed"))
  );
  // Without a marked original: a person's English dub, then an AI one, then the rest.
  const ranks = [
    track("233", "en.3", "English - dubbed"),
    track("233", "en.10", "English - dubbed-auto"),
    track("233", "ar.3", "Arabic - dubbed"),
    track("233", "en.2", "English - descriptive")
  ].map(soundRank);
  assert.deepEqual([...ranks].sort(), ranks);
});

test("Gaming's page, a plain shelf of videos, is read like the other topics", () => {
  const reply = {
    shelfRenderer: {
      title: { runs: [{ text: "Trending videos" }] },
      content: {
        gridRenderer: {
          items: [
            {
              gridVideoRenderer: {
                videoId: "abc",
                title: { runs: [{ text: "A game" }] },
                shortBylineText: { runs: [{ text: "Someone" }] },
                shortViewCountText: { simpleText: "1.2M views" },
                publishedTimeText: { simpleText: "16 hours ago" },
                thumbnailOverlays: [
                  {
                    thumbnailOverlayTimeStatusRenderer: {
                      text: { simpleText: "10:16" },
                      style: "DEFAULT"
                    }
                  }
                ]
              }
            }
          ]
        }
      }
    }
  };
  const [shelf] = parseShelves(reply);
  assert.equal(shelf.title, "Trending videos");
  assert.equal(shelf.items[0].channel, "Someone");
  assert.equal(shelf.items[0].meta, "1.2M views · 16 hours ago");
  assert.equal(shelf.items[0].length, "10:16");
});

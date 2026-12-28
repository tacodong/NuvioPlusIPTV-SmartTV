import assert from "node:assert/strict";
import test from "node:test";
import { cleanArtist, cleanTitle, closestLyrics, lineAt, parseLrc } from "./musicLyrics.js";
import {
  lyricsPageOf,
  parseMusicItems,
  parseMusicList,
  parseMusicShelves,
  parseRadio
} from "./musicParse.js";
import { nextIndex, shuffled } from "./musicPlayer.js";
import { soundOnlyPlaylist } from "./musicSound.js";
import { sized } from "../ui/screens/music/musicPicture.js";

const link = (text, browseId) => ({
  text,
  ...(browseId ? { navigationEndpoint: { browseEndpoint: { browseId } } } : {})
});
const watch = (text, videoId) => ({
  text,
  navigationEndpoint: { watchEndpoint: { videoId } }
});
const thumbnail = (url) => ({ thumbnails: [{ url: "//small" }, { url }] });
const songRow = (id, title, credits, length) => ({
  musicResponsiveListItemRenderer: {
    playlistItemData: { videoId: id },
    flexColumns: [
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: [watch(title, id)] } } },
      { musicResponsiveListItemFlexColumnRenderer: { text: { runs: credits } } }
    ],
    fixedColumns: length
      ? [{ musicResponsiveListItemFixedColumnRenderer: { text: { runs: [{ text: length }] } } }]
      : undefined
  }
});

test("a page's rows hold albums, playlists, artists and moods", () => {
  const card = (title, browseId) => ({
    musicTwoRowItemRenderer: {
      title: { runs: [{ text: title }] },
      subtitle: { runs: [{ text: "By someone" }] },
      navigationEndpoint: { browseEndpoint: { browseId } },
      thumbnailRenderer: { musicThumbnailRenderer: { thumbnail: thumbnail("//pic/a=w226-h226") } }
    }
  });
  const shelves = parseMusicShelves({
    contents: [
      {
        musicCarouselShelfRenderer: {
          header: {
            musicCarouselShelfBasicHeaderRenderer: { title: { runs: [{ text: "For you" }] } }
          },
          contents: [
            card("Album", "MPREb_1"),
            card("Album again", "MPREb_1"),
            card("List", "VLRD1"),
            card("Band", "UC1"),
            card("Podcast", "MPSP1")
          ]
        }
      },
      {
        gridRenderer: {
          header: { gridHeaderRenderer: { title: { runs: [{ text: "Moods" }] } } },
          items: [
            {
              musicNavigationButtonRenderer: {
                buttonText: { runs: [{ text: "Chill" }] },
                solid: { leftStripeColor: 0xff0000ff },
                clickCommand: { browseEndpoint: { browseId: "FEmood", params: "p" } }
              }
            }
          ]
        }
      }
    ]
  });
  assert.deepEqual(
    shelves.map(({ title, items }) => [title, items.map((item) => item.kind)]),
    [
      ["For you", ["album", "playlist", "artist"]],
      ["Moods", ["mood"]]
    ]
  );
  assert.equal(shelves[0].items[0].image, "https://pic/a=w226-h226");
  assert.equal(shelves[1].items[0].color, "#0000ff");
});

test("an album's songs take the artist and cover from it", () => {
  const { header, items } = parseMusicList({
    musicResponsiveHeaderRenderer: {
      title: { runs: [{ text: "Discovery" }] },
      straplineTextOne: { runs: [link("Daft Punk", "UC1")] },
      subtitle: { runs: [{ text: "Album • 2001" }] },
      thumbnail: thumbnail("https://pic/cover")
    },
    musicShelfRenderer: { contents: [songRow("a", "One More Time", [], "5:21")] }
  });
  assert.equal(header.title, "Discovery");
  const [song] = items;
  assert.deepEqual(
    [song.id, song.title, song.artist, song.artistId, song.length, song.image],
    ["a", "One More Time", "Daft Punk", "UC1", "5:21", "https://pic/cover"]
  );
});

test("songs under an artist at the top of a search get that artist", () => {
  const items = parseMusicItems({
    musicCardShelfRenderer: {
      title: { runs: [link("Daft Punk", "UC1")] },
      subtitle: { runs: [{ text: "Artist" }] },
      contents: [songRow("a", "One More Time", [])]
    }
  });
  assert.deepEqual(
    items.map((item) => [item.kind, item.artist]),
    [
      ["artist", "Artist"],
      ["song", "Daft Punk"]
    ]
  );
});

test("radio gives each song once, and the page with the words is found", () => {
  const song = {
    playlistPanelVideoRenderer: {
      videoId: "a",
      title: { runs: [{ text: "Song" }] },
      longBylineText: { runs: [link("Band", "UC1"), { text: " • " }, link("LP", "MPREb_1")] },
      lengthText: { runs: [{ text: "3:00" }] }
    }
  };
  const songs = parseRadio([song, song]);
  assert.equal(songs.length, 1);
  assert.deepEqual([songs[0].artist, songs[0].artistId, songs[0].album], ["Band", "UC1", "LP"]);
  assert.equal(lyricsPageOf({ x: { browseId: "UC1" }, y: { browseId: "MPLYt_1" } }), "MPLYt_1");
  assert.equal(lyricsPageOf({}), "");
});

test("timed words are read in order and only from a version of the same length", () => {
  const lines = parseLrc("[ar:Band]\n[00:10.50]Two\n[00:02.00][01:00.00]One\n\nno time");
  assert.deepEqual(lines, [
    { at: 2, text: "One" },
    { at: 10.5, text: "Two" },
    { at: 60, text: "One" }
  ]);
  assert.equal(lineAt(lines, 0), -1);
  assert.equal(lineAt(lines, 10.4), 1);
  assert.equal(lineAt(lines, 999), 2);
  const hits = [
    { duration: 240, syncedLyrics: "long" },
    { duration: 201, syncedLyrics: null },
    { duration: 203, syncedLyrics: "right" }
  ];
  assert.equal(closestLyrics(hits, 201), "right");
  assert.equal(closestLyrics(hits, 180), "");
  assert.equal(closestLyrics(null, 180), "");
});

test("titles and artists are looked up without YouTube's extras", () => {
  assert.equal(cleanTitle("Going, Going, Gone (Official Video)"), "Going, Going, Gone");
  assert.equal(cleanTitle("Hello [Official Audio] | Label"), "Hello");
  assert.equal(cleanTitle("Around the World (Live)"), "Around the World (Live)");
  assert.equal(cleanArtist("Daft Punk, Pharrell Williams"), "Daft Punk");
  assert.equal(cleanArtist("Queen - Topic"), "Queen");
});

test("the best sound is picked, or the smallest to save data, never a dub", () => {
  const master = `#EXTM3U
#EXT-X-MEDIA:URI="https://x/small",TYPE=AUDIO,GROUP-ID="233",NAME="Default",DEFAULT=YES
#EXT-X-MEDIA:URI="https://x/dub",TYPE=AUDIO,GROUP-ID="234",NAME="Spanish",DEFAULT=NO
#EXT-X-MEDIA:URI="https://x/best",TYPE=AUDIO,GROUP-ID="234",NAME="Default",DEFAULT=YES
#EXT-X-STREAM-INF:BANDWIDTH=1,CODECS="avc1.4d400c,mp4a.40.5",AUDIO="233"
https://x/v1
#EXT-X-STREAM-INF:BANDWIDTH=2,CODECS="avc1.4d400c,mp4a.40.2",AUDIO="234"
https://x/v2`;
  assert.equal(soundOnlyPlaylist(master), "https://x/best");
  assert.equal(soundOnlyPlaylist(master, true), "https://x/small");
  assert.equal(soundOnlyPlaylist("#EXTM3U"), "");
  const dubbed = `#EXTM3U
#EXT-X-MEDIA:URI="https://x/ar",TYPE=AUDIO,GROUP-ID="234",LANGUAGE="ar",NAME="Arabic - dubbed",YT-EXT-AUDIO-CONTENT-ID="ar.3",DEFAULT=NO
#EXT-X-MEDIA:URI="https://x/en",TYPE=AUDIO,GROUP-ID="234",LANGUAGE="en",NAME="English - original",YT-EXT-AUDIO-CONTENT-ID="en.4",DEFAULT=NO`;
  assert.equal(soundOnlyPlaylist(dubbed), "https://x/en");
});

test("the queue goes on, repeats and shuffles without losing the song that's on", () => {
  const at = (index, repeat, byHand = false) => nextIndex({ index, length: 3, repeat, byHand });
  assert.equal(at(0, "off"), 1);
  assert.equal(at(2, "off"), -1);
  assert.equal(at(2, "all"), 0);
  assert.equal(at(1, "one"), 1);
  assert.equal(at(1, "one", true), 2);
  assert.equal(nextIndex({ index: 0, length: 0, repeat: "all" }), -1);
  const mixed = shuffled(["a", "b", "c", "d"], 2, () => 0);
  assert.equal(mixed[0], "c");
  assert.deepEqual([...mixed].sort(), ["a", "b", "c", "d"]);
  assert.equal(shuffled(["a", "b"], -1).length, 2);
});

test("covers are asked for in the size they're shown", () => {
  assert.equal(sized("https://p/a=w60-h60-l90-rj", 120), "https://p/a=w120-h120-l90-rj");
  assert.equal(sized("https://i.ytimg.com/vi/x/hq.jpg", 120), "https://i.ytimg.com/vi/x/hq.jpg");
});

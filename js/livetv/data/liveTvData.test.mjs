import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { parseM3u, looksLikeM3u, readM3uGuideUrl } from "./m3uParser.js";
import {
  cleanEpisode,
  createXmltvReader,
  parseXmltvDate,
  normalizeGuideKey
} from "./xmltvParser.js";
import { LiveTvGuide, guideKeyFor } from "./liveTvGuide.js";
import { normalizeServer, xtreamFromPlaylistUrl, xtreamLiveUrl } from "./xtreamClient.js";
import { ALL_CHANNELS_GROUP, LiveTvRepository } from "./liveTvRepository.js";

const USER = "tv user";
const PASS = "p@ss/word";

test("parseM3u reads names, groups, logos and catch-up, and skips movies and series", () => {
  const text = [
    "#EXTM3U",
    '#EXTINF:-1 tvg-id="bbc1.uk" tvg-name="BBC One" tvg-logo="http://l/bbc.png" group-title="UK, News" catchup="default" catchup-days="7",BBC One HD',
    "http://p/live/u/p/1.ts",
    "#EXTINF:-1,No Attributes",
    "#EXTGRP:Sports",
    "http://p/live/u/p/2.ts\r",
    '#EXTINF:-1 group-title="Movies",A Film',
    "http://p/movie/u/p/3.mkv",
    '#EXTINF:-1 tvg-chno="42" group-title="Kids",Toons, "the channel"',
    "",
    "http://p/live/u/p/4.m3u8"
  ].join("\n");
  const channels = parseM3u(text);
  assert.equal(channels.length, 3);
  assert.deepEqual(channels[0], {
    id: "m3u:0",
    name: "BBC One HD",
    group: "UK, News",
    url: "http://p/live/u/p/1.ts",
    logo: "http://l/bbc.png",
    tvgId: "bbc1.uk",
    catchup: { type: "default", days: 7, source: "" }
  });
  assert.equal(channels[1].name, "No Attributes");
  assert.equal(channels[1].group, "Sports");
  assert.equal(channels[1].url, "http://p/live/u/p/2.ts");
  assert.equal(channels[2].name, 'Toons, "the channel"');
  assert.equal(channels[2].number, "42");
  assert.equal(parseM3u(text, { includeVod: true }).length, 4);
  assert.ok(looksLikeM3u('\n#EXTM3U x-tvg-url="a"'));
  assert.ok(!looksLikeM3u("<html>"));
});

test("Xtream addresses are cleaned up and playlist links become logins", () => {
  assert.equal(normalizeServer("example.com:8080/"), "http://example.com:8080");
  assert.equal(normalizeServer("https://e.com/player_api.php?x=1"), "https://e.com");
  assert.deepEqual(
    xtreamFromPlaylistUrl("http://e.com:80/get.php?username=a%20b&password=c%2Fd&type=m3u_plus"),
    {
      server: "http://e.com:80",
      username: "a b",
      password: "c/d"
    }
  );
  assert.equal(xtreamFromPlaylistUrl("http://e.com/list.m3u"), null);
  assert.equal(
    xtreamLiveUrl({ server: "e.com", username: USER, password: PASS }, 7, "m3u8"),
    "http://e.com/live/tv%20user/p%40ss%2Fword/7.m3u8"
  );
});

async function withProvider(run) {
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    const authed =
      url.searchParams.get("username") === USER && url.searchParams.get("password") === PASS;
    response.setHeader("Content-Type", "application/json");
    if (url.pathname === "/list.m3u") {
      response.end(
        '#EXTM3U\n#EXTINF:-1 group-title="News",One\nhttp://x/1.ts\n#EXTINF:-1,Two\nhttp://x/2.ts\n'
      );
      return;
    }
    if (url.pathname !== "/player_api.php") {
      response.writeHead(404).end("");
      return;
    }
    if (!authed) {
      response.end(JSON.stringify({ user_info: { auth: 0 } }));
      return;
    }
    const action = url.searchParams.get("action");
    if (!action) {
      response.end(
        JSON.stringify({
          user_info: { auth: 1, status: "Active", allowed_output_formats: ["m3u8", "ts"] }
        })
      );
    } else if (action === "get_live_categories") {
      response.end(
        JSON.stringify([
          { category_id: "2", category_name: "Sports" },
          { category_id: "1", category_name: "News" }
        ])
      );
    } else if (action === "get_live_streams") {
      response.end(
        JSON.stringify([
          {
            stream_id: 101,
            name: "News 1",
            category_id: "1",
            epg_channel_id: "n1",
            tv_archive: 1,
            tv_archive_duration: 3
          },
          { stream_id: 102, name: "Sport 1", category_id: "2", stream_icon: "http://l/s.png" },
          { stream_id: 103, name: "Loose", category_id: "9" }
        ])
      );
    } else if (action === "get_short_epg") {
      const now = Math.floor(Date.now() / 1000);
      const b64 = (text) => Buffer.from(text, "utf8").toString("base64");
      response.end(
        JSON.stringify({
          epg_listings: [
            { title: b64("Later Show"), start_timestamp: now + 1800, stop_timestamp: now + 3600 },
            {
              title: b64("Café News"),
              description: b64("Headlines"),
              start_timestamp: now - 600,
              stop_timestamp: now + 1800
            }
          ]
        })
      );
    } else {
      response.end("[]");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run(base);
  } finally {
    LiveTvRepository.forget();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("an Xtream playlist loads channels, groups in provider order, playback and now/next", async () => {
  await withProvider(async (base) => {
    const source = { id: "s1", type: "xtream", server: base, username: USER, password: PASS };
    const loaded = await LiveTvRepository.load(source);
    assert.deepEqual(
      loaded.groups.map((group) => [group.id, group.count]),
      [
        [ALL_CHANNELS_GROUP, 3],
        ["Sports", 1],
        ["News", 1],
        ["Other", 1]
      ]
    );
    assert.deepEqual(
      LiveTvRepository.channelsInGroup("News").map((c) => c.name),
      ["News 1"]
    );
    const news = loaded.channels[0];
    assert.deepEqual(news.catchup, { type: "xtream", days: 3 });

    const params = LiveTvRepository.playbackParams(source, news);
    assert.equal(params.itemType, "channel");
    assert.deepEqual(
      params.streamCandidates.map((candidate) => candidate.url),
      [
        `${base}/live/tv%20user/p%40ss%2Fword/101.ts`,
        `${base}/live/tv%20user/p%40ss%2Fword/101.m3u8`
      ]
    );

    const epg = await LiveTvRepository.nowNext(source, news);
    assert.equal(epg.now.title, "Café News");
    assert.equal(epg.now.description, "Headlines");
    assert.equal(epg.next.title, "Later Show");
  });
});

test("a wrong Xtream login is reported without the password", async () => {
  await withProvider(async (base) => {
    const source = {
      id: "s2",
      type: "xtream",
      server: base,
      username: USER,
      password: "wrong-secret"
    };
    await assert.rejects(LiveTvRepository.verify(source), (error) => {
      assert.match(error.message, /didn't accept/);
      assert.ok(!error.message.includes("wrong-secret"));
      return true;
    });
  });
});

test("an M3U link loads its channels and plays the playlist's own links", async () => {
  await withProvider(async (base) => {
    const source = { id: "s3", type: "m3u", url: `${base}/list.m3u` };
    assert.deepEqual(await LiveTvRepository.verify(source), { channelCount: 2 });
    const loaded = await LiveTvRepository.load(source);
    assert.deepEqual(
      loaded.groups.map((group) => group.id),
      [ALL_CHANNELS_GROUP, "News", "Other"]
    );
    const params = LiveTvRepository.playbackParams(source, loaded.channels[1]);
    assert.equal(params.streamUrl, "http://x/2.ts");
    assert.equal(await LiveTvRepository.nowNext(source, loaded.channels[1]), null);
  });
});

test("XMLTV dates read their time zone, and a missing zone means UTC", () => {
  assert.equal(parseXmltvDate("20261221013000 +0000"), Date.UTC(2026, 11, 21, 1, 30));
  assert.equal(parseXmltvDate("20261221013000 +0130"), Date.UTC(2026, 11, 21, 0, 0));
  assert.equal(parseXmltvDate("20261221013000 -0500"), Date.UTC(2026, 11, 21, 6, 30));
  assert.equal(parseXmltvDate("202612210130"), Date.UTC(2026, 11, 21, 1, 30));
  assert.equal(parseXmltvDate("soon"), null);
});

test("the XMLTV reader keeps wanted channels inside the window, across chunk breaks", () => {
  const xml = [
    '<?xml version="1.0"?><tv>',
    '<channel id="other.id"><display-name>BBC One HD</display-name></channel>',
    '<programme start="20261221010000 +0000" stop="20261221020000 +0000" channel="CNN.us">',
    '<title lang="en">Night &amp; Day</title><sub-title>Part 2</sub-title><desc>News &#8212; live</desc></programme>',
    '<programme start="20261221020000 +0000" stop="20261221030000 +0000" channel="cnn.us"><title><![CDATA[Later <b>]]></title></programme>',
    '<programme start="20261221010000 +0000" stop="20261221020000 +0000" channel="nobody"><title>Skip</title></programme>',
    '<programme start="20261220010000 +0000" stop="20261220020000 +0000" channel="cnn.us"><title>Too early</title></programme>',
    '<programme start="20261221013000 +0000" stop="20261221020000 +0000" channel="other.id"><title>By name</title></programme>',
    "</tv>"
  ].join("\n");
  const reader = createXmltvReader({
    wantedIds: new Set(["cnn.us"]),
    wantedNames: new Map([[normalizeGuideKey("BBC One"), "n:bbcone"]]),
    from: Date.UTC(2026, 11, 21, 0, 0),
    to: Date.UTC(2026, 11, 21, 12, 0)
  });
  for (let index = 0; index < xml.length; index += 7) reader.push(xml.slice(index, index + 7));
  const { programmes, programmeCount } = reader.finish();
  assert.equal(programmeCount, 3);
  assert.deepEqual(
    programmes.get("cnn.us").map((entry) => entry.title),
    ["Night & Day", "Later <b>"]
  );
  assert.equal(programmes.get("cnn.us")[0].subtitle, "Part 2");
  assert.equal(programmes.get("cnn.us")[0].description, "News \u2014 live");
  assert.equal(programmes.get("n:bbcone")[0].title, "By name");
});

test("the XMLTV reader keeps the category and an episode number worth showing", () => {
  const read = (inside) => {
    const reader = createXmltvReader({ wantedIds: new Set(["a"]) });
    reader.push(
      `<tv><programme start="20261221010000 +0000" stop="20261221020000 +0000" channel="a"><title>T</title>${inside}</programme></tv>`
    );
    const { category, episode } = reader.finish().programmes.get("a")[0];
    return [category, episode];
  };
  const number = (system, text) => `<episode-num system="${system}">${text}</episode-num>`;
  assert.deepEqual(
    read('<category lang="en">News &amp; Talk</category><category>Other</category>'),
    ["News & Talk", ""]
  );
  assert.equal(read(number("xmltv_ns", "1 . 4/10 . 0/1"))[1], "S2 E5");
  assert.equal(read(number("xmltv_ns", ".11."))[1], "E12");
  assert.equal(read(number("xmltv_ns", "2025.608."))[1], "");
  assert.equal(read(number("onscreen", "S01E02") + number("xmltv_ns", "4.4."))[1], "S01E02");
  assert.equal(read(number("dd_progid", "EP01234567.0001"))[1], "");
  assert.equal(cleanEpisode("609178259"), "");
  assert.equal(cleanEpisode("S2026E609"), "");
  assert.equal(cleanEpisode("Part One"), "Part One");
});

test("a playlist's own guide link is read from its first line", () => {
  assert.equal(
    readM3uGuideUrl(
      '#EXTM3U url-tvg="ftp://no,https://g/a.xml.gz, https://g/b.xml" x="1"\n#EXTINF:-1,A'
    ),
    "https://g/a.xml.gz"
  );
  assert.equal(readM3uGuideUrl('#EXTM3U x-tvg-url="http://g/c.xml"'), "http://g/c.xml");
  assert.equal(readM3uGuideUrl("#EXTM3U\n#EXTINF:-1,A"), "");
});

test("an M3U playlist's guide fills the grid by channel id and by name", async () => {
  const now = Date.now();
  const stamp = (ms) => {
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}00 +0000`;
  };
  const guide = `<tv><channel id="x"><display-name>Plain Name</display-name></channel>
    <programme start="${stamp(now - 600000)}" stop="${stamp(now + 600000)}" channel="ID.ONE"><title>On now</title></programme>
    <programme start="${stamp(now + 600000)}" stop="${stamp(now + 1200000)}" channel="x"><title>Named</title></programme></tv>`;
  const server = http.createServer((request, response) => {
    if (request.url === "/guide.xml") {
      response.writeHead(200, { "Content-Type": "text/xml" });
      response.end(guide);
      return;
    }
    response.writeHead(200, { "Content-Type": "audio/x-mpegurl" });
    response.end(
      `#EXTM3U url-tvg="http://127.0.0.1:${server.address().port}/guide.xml"\n` +
        '#EXTINF:-1 tvg-id="id.one",One\nhttp://x/1.ts\n#EXTINF:-1,Plain Name HD\nhttp://x/2.ts\n'
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const source = {
      id: "g1",
      type: "m3u",
      url: `http://127.0.0.1:${server.address().port}/list.m3u`
    };
    const loaded = await LiveTvRepository.load(source, { force: true });
    assert.match(loaded.epgUrl, /guide\.xml$/);
    const ready = new Promise((resolve) => {
      const stop = LiveTvGuide.subscribe((state) => {
        if (state && state.status !== "loading") {
          stop();
          resolve(state);
        }
      });
    });
    LiveTvGuide.attach(source, loaded);
    assert.equal(LiveTvGuide.programmesFor(loaded.channels[0]), null);
    const state = await ready;
    assert.equal(state.status, "ready");
    assert.equal(guideKeyFor(loaded.channels[0]), "id.one");
    assert.deepEqual(
      LiveTvGuide.programmesFor(loaded.channels[0]).map((entry) => entry.title),
      ["On now"]
    );
    assert.deepEqual(
      LiveTvGuide.programmesFor(loaded.channels[1]).map((entry) => entry.title),
      ["Named"]
    );
  } finally {
    LiveTvGuide.forget();
    LiveTvRepository.forget();
    server.close();
  }
});

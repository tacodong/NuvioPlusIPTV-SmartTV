import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { parseM3u, looksLikeM3u } from "./m3uParser.js";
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

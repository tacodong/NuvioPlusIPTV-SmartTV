import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import zlib from "node:zlib";
import {
  buildLivePlaybackParams,
  buildProbeTargets,
  redactUrl,
  runGuideTest,
  runProviderTests
} from "./liveTvProbeRunner.js";

const USER = "probe-user";
const PASS = "s3cret pass";

function guideXml(channels, programmesPerChannel) {
  let xml = '<?xml version="1.0"?><tv>';
  for (let c = 0; c < channels; c += 1)
    xml += `<channel id="c${c}"><display-name>C${c}</display-name></channel>`;
  for (let c = 0; c < channels; c += 1) {
    for (let p = 0; p < programmesPerChannel; p += 1) {
      xml += `<programme start="20261220${String(p).padStart(2, "0")}0000 +0000" channel="c${c}"><title>Show ${p}</title></programme>`;
    }
  }
  return `${xml}</tv>`;
}

async function withProvider(run) {
  const seen = [];
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    seen.push(url.pathname + url.search);
    const authed =
      url.searchParams.get("username") === USER && url.searchParams.get("password") === PASS;
    if (!authed) {
      response.writeHead(401).end("{}");
      return;
    }
    if (url.pathname === "/player_api.php") {
      const action = url.searchParams.get("action");
      response.setHeader("Content-Type", "application/json");
      if (!action) {
        response.end(
          JSON.stringify({
            user_info: { status: "Active", allowed_output_formats: ["m3u8", "ts"] },
            server_info: { timezone: "Europe/London" }
          })
        );
      } else if (action === "get_live_categories") {
        response.end(JSON.stringify([{ category_id: "1" }, { category_id: "2" }]));
      } else if (action === "get_live_streams") {
        response.end(JSON.stringify([{ stream_id: 101 }, { stream_id: 102 }, { stream_id: 103 }]));
      } else {
        response.writeHead(400).end("[]");
      }
      return;
    }
    if (url.pathname === "/get.php") {
      response.end("#EXTM3U\n#EXTINF:-1,One\nhttp://x/1.ts\n#EXTINF:-1,Two\nhttp://x/2.ts\n");
      return;
    }
    if (url.pathname === "/xmltv.php") {
      response.setHeader("Content-Type", "application/gzip");
      response.end(zlib.gzipSync(guideXml(40, 30)));
      return;
    }
    response.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`, seen);
  } finally {
    server.close();
  }
}

test("targets build Xtream URLs and redact the login", () => {
  const targets = buildProbeTargets({
    xtream: { server: "http://p.example:8080/", username: USER, password: PASS }
  });
  assert.equal(
    targets.login,
    `http://p.example:8080/player_api.php?username=probe-user&password=s3cret%20pass`
  );
  assert.equal(
    targets.liveUrl(7, "ts"),
    "http://p.example:8080/live/probe-user/s3cret%20pass/7.ts"
  );
  assert.equal(
    redactUrl(targets.login, targets.secrets),
    "http://p.example:8080/player_api.php?username=***&password=***"
  );
});

test("provider tests reach the fake provider and never print the login", async () => {
  // Node has no XMLHttpRequest; the XHR line must fail cleanly, not throw.
  await withProvider(async (server) => {
    const lines = [];
    const outcome = await runProviderTests(
      { xtream: { server, username: USER, password: PASS } },
      (line) => lines.push(line)
    );
    const byLabel = Object.fromEntries(lines.map((line) => [line.label, line]));
    assert.equal(byLabel["Xtream login (fetch)"].ok, true);
    assert.match(
      byLabel["Xtream login (fetch)"].detail,
      /account Active, formats m3u8\/ts, server time zone Europe\/London/
    );
    assert.equal(byLabel["Xtream login (XMLHttpRequest)"].ok, false);
    assert.match(byLabel["Live groups"].detail, /2 groups/);
    assert.match(byLabel["Live channel list"].detail, /3 channels/);
    assert.match(byLabel["M3U playlist"].detail, /2 entries/);
    assert.equal(outcome.firstStreamId, "101");
    const text = JSON.stringify(lines);
    assert.equal(text.includes(PASS), false);
    assert.equal(text.includes(USER), false);
  });
});

test("guide test unzips and counts channels and programmes", async () => {
  await withProvider(async (server) => {
    const lines = [];
    await runGuideTest({ xtream: { server, username: USER, password: PASS } }, (line) =>
      lines.push(line)
    );
    const read = lines.find((line) => line.label === "Guide read");
    assert.equal(read.ok, true, read.detail);
    assert.match(read.detail, /^gzip, .* 40 channels, 1200 programmes/);
  });
});

test("playback parameters open the player as a live channel", () => {
  const params = buildLivePlaybackParams(
    { xtream: { server: "http://p.example", username: USER, password: PASS }, userAgent: "UA/1" },
    "101",
    "m3u8"
  );
  assert.equal(params.itemType, "channel");
  assert.equal(params.streamUrl, "http://p.example/live/probe-user/s3cret%20pass/101.m3u8");
  assert.deepEqual(params.streamCandidates[0].behaviorHints, {
    proxyHeaders: { request: { "User-Agent": "UA/1" } }
  });
  assert.equal(params.playerTitle.includes(PASS), false);
});

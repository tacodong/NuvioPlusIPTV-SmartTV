import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { WebOsPluginService } from "../platform/webos/webosPluginService.js";
import { openVideoRequest, switchToHelper } from "./youtubeVideo.js";

const video = "https://rr1---sn-a.googlevideo.com/videoplayback/id/1/file/seg.ts";
const refused = { type: "networkError", frag: {}, response: { code: 403 } };

test("video is fetched directly until YouTube refuses it, then through the helper", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  let calls = 0;
  WebOsPluginService.health = async () => (calls += 1);
  const open = async (url) => {
    let opened = "";
    await openVideoRequest({ open: (_method, address) => (opened = address) }, url);
    return opened;
  };
  assert.equal(await open(video), "");
  assert.equal(switchToHelper({ ...refused, response: { code: 404 } }), false);
  assert.equal(switchToHelper({ ...refused, frag: undefined }), false);
  assert.equal(switchToHelper(refused), true);
  assert.equal(switchToHelper(refused), false);
  assert.equal(
    await open(video),
    `http://127.0.0.1:2721/youtube-video?url=${encodeURIComponent(video)}`
  );
  assert.equal(calls, 1);
  t.mock.timers.tick(2000);
  assert.equal(calls, 2);
  assert.equal(await open("https://example.com/videoplayback"), "");
});

test("the helper passes on YouTube's video only, over IPv4", async () => {
  const require = createRequire(import.meta.url);
  const { PassThrough } = require("node:stream");
  const { handle } = require("../../services/youtube-video.cjs");
  const asked = [];
  const get = (options, answer) => {
    asked.push(options);
    const reply = new PassThrough();
    reply.statusCode = 206;
    reply.headers = { "content-type": "video/mp2t", "set-cookie": "no" };
    setImmediate(() => {
      answer(reply);
      reply.end("piece");
    });
    return { setTimeout() {}, on() {}, abort() {} };
  };
  const ask = async (path, method = "GET") => {
    const response = new PassThrough();
    response.writeHead = (status, headers) => Object.assign(response, { status, headers });
    const mine = handle({ method, url: path, headers: { range: "bytes=0-4" } }, response, get);
    if (!mine) return null;
    let body = "";
    for await (const chunk of response) body += chunk;
    return { status: response.status, headers: response.headers, body };
  };
  const path = (url) => `/youtube-video?url=${encodeURIComponent(url)}`;
  const reply = await ask(path(video));
  assert.equal(reply.status, 206);
  assert.equal(reply.body, "piece");
  assert.equal(reply.headers["set-cookie"], undefined);
  assert.equal(asked[0].family, 4);
  assert.equal(asked[0].headers.Range, "bytes=0-4");
  for (const url of [
    "http://rr1.googlevideo.com/videoplayback/1",
    "https://googlevideo.com.example.com/videoplayback/1",
    "https://user@rr1.googlevideo.com/videoplayback/1",
    "https://rr1.googlevideo.com:8080/videoplayback/1",
    "https://rr1.googlevideo.com/other",
    "http://127.0.0.1/videoplayback/1",
    "%"
  ])
    assert.equal((await ask(path(url))).status, 403, url);
  assert.equal(await ask("/health"), null);
  assert.equal(await ask(path(video), "POST"), null);
  assert.equal(asked.length, 1);
});

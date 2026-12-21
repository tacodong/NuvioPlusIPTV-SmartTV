import test from "node:test";
import assert from "node:assert/strict";
import { createTagCounter } from "./tagCounter.js";

const encode = (text) => new Uint8Array(Buffer.from(text, "latin1"));

const SAMPLE =
  '<tv><channel id="a"/><channel id="b"/>' +
  '<programme start="1"/><programme start="2"/><programme start="3"/></tv>';

test("counts every tag in one chunk", () => {
  const counter = createTagCounter(["<programme", "<channel"]);
  counter.push(encode(SAMPLE));
  assert.deepEqual(counter.counts, { "<programme": 3, "<channel": 2 });
  assert.equal(counter.totalBytes, SAMPLE.length);
});

test("counts tags split across chunks exactly once, at every split size", () => {
  for (let size = 1; size <= SAMPLE.length; size += 1) {
    const counter = createTagCounter(["<programme", "<channel"]);
    for (let start = 0; start < SAMPLE.length; start += size) {
      counter.push(encode(SAMPLE.slice(start, start + size)));
    }
    assert.deepEqual(counter.counts, { "<programme": 3, "<channel": 2 }, `chunk size ${size}`);
  }
});

test("ignores empty chunks and text without tags", () => {
  const counter = createTagCounter(["#EXTINF"]);
  counter.push(new Uint8Array(0));
  counter.push(encode("#EXTM3U\n"));
  counter.push(encode("#EXTINF:-1,One\nhttp://a\n#EXT"));
  counter.push(encode("INF:-1,Two\nhttp://b\n"));
  assert.deepEqual(counter.counts, { "#EXTINF": 2 });
});

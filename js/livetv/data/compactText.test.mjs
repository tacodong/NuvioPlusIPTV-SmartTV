import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createTextPool, shareChannelText } from "./compactText.js";

test("kept text reads the same", () => {
  const keep = createTextPool();
  for (const text of ["", "short", "A much longer programme title", 'Lucía · 東京 · 🎬 "x"\\n'])
    assert.equal(keep(text), text);
  assert.equal(keep(undefined), undefined);
});

test("saved channels keep their details", () => {
  const channels = [
    { id: "1", name: "A", group: "Example News Group", logo: "https://logo.example/1.png" },
    { id: "2", name: "B", group: "", catchup: { type: "shift", source: "", days: 3 } }
  ];
  const before = JSON.parse(JSON.stringify(channels));
  assert.deepEqual(shareChannelText(channels), before);
});

// Heap use after reading a download, in a process of its own.
function heldMb(script) {
  const out = execFileSync(process.execPath, ["--expose-gc", "--input-type=module", "-e", script], {
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    encoding: "utf8"
  });
  return Number(out.trim());
}

const MEASURE = `
const heap = () => { for (let i = 0; i < 5; i += 1) gc(); return process.memoryUsage().heapUsed / 1048576; };
const bytes = (text) => new TextDecoder().decode(new TextEncoder().encode(text));
const before = heap();
globalThis.kept = read();
console.log(heap() - before);`;

test("the guide download is let go once it's read", () => {
  const held = heldMb(`import { createXmltvReader } from "./xmltvParser.js";
function read() {
  const reader = createXmltvReader({ wantedIds: new Set(["one.example"]) });
  const filler = "<!-- " + "x".repeat(1000000) + " -->";
  for (let i = 0; i < 40; i += 1) reader.push(bytes(filler +
    '<programme start="20261223100000 +0000" stop="20261223110000 +0000" channel="one.example"><title>A made-up programme title ' + i + '</title></programme>'));
  return reader.finish();
}${MEASURE}`);
  assert.ok(held < 5, `still holding ${held} MB of a 40 MB guide`);
});

test("a playlist full of movies is let go once its channels are read", () => {
  const held = heldMb(`import { parseM3u } from "./m3uParser.js";
function read() {
  let text = '#EXTM3U\\n#EXTINF:-1 group-title="Example News Group",Example News Channel\\nhttps://provider.example/live/1.ts\\n';
  text += '#EXTINF:-1,Movie\\nhttps://provider.example/movie/2.mp4\\n'.repeat(400000);
  return parseM3u(bytes(text));
}${MEASURE}`);
  assert.ok(held < 5, `still holding ${held} MB of a 20 MB playlist`);
});

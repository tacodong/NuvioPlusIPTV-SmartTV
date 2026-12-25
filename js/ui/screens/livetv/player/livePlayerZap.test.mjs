import assert from "node:assert/strict";
import { mock, test } from "node:test";

const { LivePlayerOverlay } = await import("./livePlayerOverlay.js");

const channels = ["A", "B", "C", "D"].map((name) => ({ id: name, name }));

function player() {
  const overlay = Object.create(LivePlayerOverlay.prototype);
  return Object.assign(overlay, {
    channels,
    feed: { source: { id: "s" }, channel: channels[0] },
    names: [],
    tuned: [],
    shown: 0,
    noticeNode: { hidden: false },
    channelList: () => channels,
    nativePanel: () => false,
    notice(text) {
      this.names.push(text);
    },
    show() {
      this.shown += 1;
    },
    tune({ channel }) {
      if (channel.id === this.feed.channel.id) return false;
      this.tuned.push(channel.id);
      return true;
    }
  });
}

test("flicking through channels names each one and starts only the last", (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ["setTimeout"] });
  const overlay = player();
  for (let i = 0; i < 3; i += 1) {
    overlay.zap(1);
    mock.timers.tick(300);
  }
  assert.deepEqual(overlay.names, ["B", "C", "D"]);
  assert.deepEqual(overlay.tuned, []);
  mock.timers.tick(100);
  assert.deepEqual(overlay.tuned, ["D"]);
});

test("OK starts the named channel at once, and Back stays on this one", (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ["setTimeout"] });
  const overlay = player();
  overlay.zap(-1);
  overlay.handleSelect(false);
  mock.timers.tick(1000);
  assert.deepEqual(overlay.tuned, ["D"]);

  overlay.zap(1);
  assert.equal(overlay.onBack(), true);
  mock.timers.tick(1000);
  assert.deepEqual(overlay.tuned, ["D"]);
});

test("flicking back to the same channel leaves it playing", (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ["setTimeout"] });
  const overlay = player();
  overlay.zap(1);
  overlay.zap(-1);
  mock.timers.tick(1000);
  assert.deepEqual(overlay.tuned, []);
  assert.equal(overlay.shown, 1);
});

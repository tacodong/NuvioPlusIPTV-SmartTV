import test from "node:test";
import assert from "node:assert/strict";
import {
  SportsVideoWindow as windowPlayer,
  sportsVideoRect,
  SPORTS_VIDEO_RECTS as slots
} from "./sportsVideoWindow.js";
import { SportsRepository } from "./sportsRepository.js";
import { Platform } from "../../platform/index.js";
import { Router } from "../../ui/navigation/routerState.js";
import { ProfileManager } from "../../core/profile/profileManager.js";

function element() {
  return {
    style: {},
    setAttribute() {},
    removeAttribute() {},
    play() {
      this.onplaying();
    },
    pause() {},
    load() {},
    appendChild(child) {
      child.parentNode = this;
      this.child = child;
    },
    insertBefore(child) {
      this.appendChild(child);
    },
    removeChild(child) {
      child.parentNode = null;
      this.child = null;
    }
  };
}
const channel = { id: "one", name: "One", url: "fixture.ts" };
function setup(t, tizen = false) {
  const host = element(),
    player = element(),
    object = element();
  player.appendChild(object);
  globalThis.document = { createElement: element, getElementById: () => object };
  t.mock.method(Platform, "isTizen", () => tizen);
  t.mock.method(SportsRepository, "source", () => ({
    id: "fixture",
    type: "m3u",
    userAgent: "fixture"
  }));
  t.mock.method(SportsRepository, "playlist", () => ({ channels: [channel] }));
  t.mock.method(SportsRepository, "sportsChannels", () => ({ channels: [channel], version: 1 }));
  t.mock.method(ProfileManager, "getActiveProfileId", () => 1);
  windowPlayer.attach(host);
  t.after(() => {
    windowPlayer.stop();
    delete globalThis.document;
    delete globalThis.webapis;
    delete Router.navigate;
  });
  return { host, player, object };
}
test("rounded slots fit the 1080p plane", () => {
  assert.deepEqual(sportsVideoRect({ x: 220, y: 192, width: 605.5, height: 340.6 }), slots.game);
  assert.deepEqual(sportsVideoRect({ x: -2, y: 1076, width: 3000, height: 90 }), {
    x: 0,
    y: 1076,
    width: 1920,
    height: 4
  });
});
test("move and pause keep the native video, late errors cannot revive stopped playback", (t) => {
  const { host } = setup(t);
  const states = [];
  const off = windowPlayer.subscribe((state) => states.push(state));
  windowPlayer.play(channel, { rect: slots.hub });
  const video = host.child.child;
  const lateError = video.onerror;
  windowPlayer.move(slots.game);
  assert.equal(host.child.style.width, "606px");
  assert.equal(host.child.child, video);
  windowPlayer.pause();
  windowPlayer.resume();
  windowPlayer.stop();
  lateError();
  off();
  assert.deepEqual(states, ["starting", "playing", "paused", "playing", "idle"]);
  assert.equal(host.child, null);
});
test("native failure advances to next candidate, then reports error and permits retry", (t) => {
  const { host } = setup(t);
  t.mock.method(SportsRepository, "playbackParams", () => ({
    streamUrl: channel.url,
    streamCandidates: [channel, { url: "second.ts" }]
  }));
  windowPlayer.play(channel);
  const old = host.child.child.onerror;
  old();
  old();
  assert.equal(host.child.child.src, "second.ts");
  host.child.child.onerror();
  assert.equal(windowPlayer.state, "error");
  assert.equal(host.child, null);
  windowPlayer.play(channel);
  assert.equal(windowPlayer.state, "playing");
});
test("Tizen reapplies the moved rect after prepare and releases AVPlay before routing", (t) => {
  const { player, object } = setup(t, true);
  const calls = [],
    prepared = [];
  globalThis.webapis = {
    avplay: {
      open() {
        calls.push("open");
      },
      setListener() {},
      setStreamingProperty(...args) {
        calls.push(args);
      },
      setDisplayRect(...args) {
        calls.push(args);
      },
      prepareAsync(done) {
        prepared.push(done);
      },
      play() {
        calls.push("play");
      },
      pause() {
        calls.push("pause");
      },
      stop() {
        calls.push("stop");
      },
      close() {
        calls.push("close");
      }
    }
  };
  windowPlayer.play(channel, { rect: slots.hub });
  windowPlayer.move(slots.game);
  prepared[0]();
  windowPlayer.pause();
  windowPlayer.resume();
  let back;
  Router.navigate = (route, params) => {
    assert.equal(route, "player");
    assert.equal(params.returnRoute, "sports");
    assert.equal(object.parentNode, player);
    back = params.returnRouteParams;
  };
  windowPlayer.goFullScreen();
  prepared[0]();
  assert.deepEqual(calls, [
    "open",
    ["USER_AGENT", "fixture"],
    [1196, 132, 668, 376],
    [220, 192, 606, 341],
    [220, 192, 606, 341],
    "play",
    "pause",
    "play",
    "stop",
    "close"
  ]);
  assert.equal(windowPlayer.restore({}, slots.game), false);
  assert.equal(windowPlayer.restore(back, slots.game), true);
  windowPlayer.stop();
  prepared[1]();
  assert.equal(windowPlayer.restore(back), false);
  assert.equal(windowPlayer.state, "idle");
});
test("the full-screen player's size doesn't follow the picture into the window", (t) => {
  const { player, object } = setup(t, true);
  const nothing = () => {};
  globalThis.webapis = {
    avplay: {
      open: nothing,
      setListener: nothing,
      setStreamingProperty: nothing,
      setDisplayMethod: nothing,
      setDisplayRect: nothing,
      prepareAsync: nothing,
      stop: nothing,
      close: nothing
    }
  };
  const pinned = "position: fixed; width: 1920px; height: 1080px;";
  object.style.cssText = pinned;
  windowPlayer.play(channel, { rect: slots.game });
  assert.equal(object.style.cssText, "");
  windowPlayer.stop();
  assert.equal(object.style.cssText, pinned);
  assert.equal(object.parentNode, player);
});

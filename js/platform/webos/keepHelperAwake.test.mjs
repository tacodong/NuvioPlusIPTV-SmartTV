import assert from "node:assert/strict";
import { test } from "node:test";
import { keepHelperAwake } from "./keepHelperAwake.js";

test("an LG's helper is called every 2 seconds until the phone page closes", async (context) => {
  context.mock.timers.enable({ apis: ["setInterval"] });
  const calls = [];
  globalThis.webOS = {
    service: {
      request(service, { method, onSuccess }) {
        calls.push(service + method);
        onSuccess({ returnValue: true });
        return { cancel() {} };
      }
    }
  };
  try {
    const letSleep = await keepHelperAwake();
    assert.equal(calls.length, 1, "it is running before the page opens");
    assert.match(calls[0], /plugin\.service\/?ping$/);
    context.mock.timers.tick(4000);
    assert.equal(calls.length, 3);
    letSleep();
    context.mock.timers.tick(10000);
    assert.equal(calls.length, 3);
  } finally {
    delete globalThis.webOS;
  }
});

test("other TVs are left alone", async () => {
  const letSleep = await keepHelperAwake();
  letSleep();
});

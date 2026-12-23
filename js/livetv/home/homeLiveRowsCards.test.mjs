import assert from "node:assert/strict";
import { test } from "node:test";
import { homeLiveCardMarkup, homeLiveSpacerMarkup } from "./homeLiveRowsCards.js";
import { channelHero, isLiveHero, liveHeroPresentation } from "./homeLiveRowsHero.js";

const t = (_, fallback, params = []) =>
  fallback.replace(/%(\d)\$s/g, (__, index) => params[index - 1]).replace(/%[sd]/, () => params[0]);

const item = {
  id: "livetv:<a>",
  type: "livetv",
  index: 31,
  name: 'News "24" <b>',
  number: "7",
  logo: 'https://x/y.png?a="1"',
  title: "Now & then",
  line: "Until 9",
  progress: 40,
  locked: false
};

test("a card escapes the playlist's text and waits with its logo", () => {
  const html = homeLiveCardMarkup(item, 2, 5, "livetv_x");
  assert.match(html, /data-live-index="31"/);
  assert.match(html, /data-src="https:\/\/x\/y\.png\?a=&quot;1&quot;"/);
  assert.doesNotMatch(html, / src="/);
  assert.doesNotMatch(html, /<b>|"24"/);
  assert.match(html, /Now &amp; then/);
});

test("only a row that has moved along has a spacer to size", () => {
  const row = (start) => ({ rowKind: "livetv", live: { start, spacer: 640 } });
  assert.match(homeLiveSpacerMarkup(row(8)), /640px/);
  assert.doesNotMatch(homeLiveSpacerMarkup(row(0)), /640px/);
  assert.equal(homeLiveSpacerMarkup({ rowKind: "catalog" }), "");
  assert.equal(homeLiveSpacerMarkup(row(8), false), "");
});

test("a new show on the same channel is a new hero, a locked channel tells nothing", () => {
  const channel = { name: "News", number: "7", group: "All" };
  const show = (start) => ({ start, end: start + 3600000, title: "Show", description: "About" });
  const first = channelHero(item, { channel, current: show(0), next: show(3600000), now: 1, t });
  const second = channelHero(item, { channel, current: show(3600000), now: 3600001, t });
  assert.ok(isLiveHero(first));
  assert.notEqual(first.season, second.season);
  assert.equal(liveHeroPresentation(first).title, "Show");
  assert.match(liveHeroPresentation(first).languageText, /^Next: .+ Show$/);
  assert.ok(liveHeroPresentation(first).trailingMeta.includes("60 min left"));
  const locked = liveHeroPresentation(
    channelHero({ ...item, locked: true }, { channel, now: 1, t })
  );
  assert.equal(locked.title, "News");
  assert.equal(locked.description, "");
  assert.deepEqual(locked.badges, []);
});

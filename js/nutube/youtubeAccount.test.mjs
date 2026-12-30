import assert from "node:assert/strict";
import test, { beforeEach, mock } from "node:test";

const stored = new Map();
globalThis.localStorage = {
  getItem: (key) => (stored.has(key) ? stored.get(key) : null),
  setItem: (key, value) => stored.set(key, String(value)),
  removeItem: (key) => stored.delete(key),
  key: (i) => [...stored.keys()][i] ?? null,
  clear: () => stored.clear(),
  get length() {
    return stored.size;
  }
};
const { WebOsPluginService } = await import("../platform/webos/webosPluginService.js");
const { LocalStore } = await import("../core/storage/localStore.js");
const { isEligibleBackupKey } = await import("../core/storage/localStoreBackup.js");
const { ProfileManager } = await import("../core/profile/profileManager.js");
const { YouTubeAccount, askAccount, findTvAppIds, findTvAppScript } =
  await import("./youtubeAccount.js");
const { parseFollowed, parseTiles, parseTvPage, tvContinuationOf } =
  await import("./youtubeTvPages.js");
const { MediaScreenBase } = await import("../ui/screens/nutube/mediaScreenBase.js");

let asked = [];
let answer = () => ({ status: 500, body: "" });
WebOsPluginService.fetch = async (request) => {
  asked.push(request);
  const reply = await answer(request);
  return { status: reply.status ?? 200, body: reply.body ?? JSON.stringify(reply.json ?? {}) };
};
const profile = () => String(ProfileManager.getActiveProfileId());
const signIn = (extra = {}) =>
  LocalStore.set("nutubeAccounts", {
    [profile()]: {
      clientId: "id",
      clientSecret: "secret",
      refreshToken: "refresh",
      accessToken: "old",
      expiresAt: Date.now() + 3600000,
      ...extra
    }
  });

beforeEach(() => {
  stored.clear();
  asked = [];
});

test("the TV app's id comes from YouTube's own page", () => {
  assert.equal(
    findTvAppScript('x="\\/s\\/_\\/kabuki\\/_\\/js\\/k=a.b\\/m=base";'),
    "/s/_/kabuki/_/js/k=a.b/m=base"
  );
  assert.equal(findTvAppScript("<html>"), "");
  assert.deepEqual(
    findTvAppIds('a={clientId:"1-a.apps.googleusercontent.com",Oi:"shh_-1"},{clientId:"2"}'),
    { clientId: "1-a.apps.googleusercontent.com", clientSecret: "shh_-1" }
  );
  assert.equal(findTvAppIds("changed"), null);
});

test("signing in shows a code, waits for the phone, and is kept for that profile only", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  try {
    let polls = 0;
    answer = ({ url, body }) => {
      if (url.endsWith("/tv")) return { body: '"/s/_/kabuki/_/js/x/m=base"' };
      if (url.endsWith("m=base")) return { body: 'clientId:"1.apps.googleusercontent.com",Oi:"s"' };
      if (url.endsWith("/device/code"))
        return { json: { device_code: "d", user_code: "AAA-BBB", interval: 5, expires_in: 1800 } };
      if (url.endsWith("/token")) {
        assert.equal(JSON.parse(body).code, "d");
        polls += 1;
        return polls === 1
          ? { status: 428, json: { error: "authorization_pending" } }
          : { json: { access_token: "a", refresh_token: "r", expires_in: 3600 } };
      }
      return {
        json: { x: { accountItem: { isSelected: true, accountName: { simpleText: "Me" } } } }
      };
    };
    let shown = null;
    const done = new Promise((resolve, reject) => {
      YouTubeAccount.startSignIn({
        onCode: (code) => (shown = code),
        onDone: resolve,
        onError: reject
      });
    });
    let finished = false;
    done.then(() => (finished = true));
    for (let i = 0; i < 200 && !finished; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      if (shown) mock.timers.tick(1000);
    }
    await done;
    assert.equal(shown.code, "AAA-BBB");
    assert.equal(shown.link, "https://www.google.com/device?user_code=AAA-BBB");
    assert.equal(polls, 2);
    assert.equal(YouTubeAccount.current().name, "Me");
    assert.deepEqual(Object.keys(LocalStore.get("nutubeAccounts")), [profile()]);
  } finally {
    mock.timers.reset();
  }
});

test("a sign-in that ran out of time is renewed once, however many pages ask", async () => {
  signIn({ expiresAt: Date.now() - 1 });
  answer = ({ url }) =>
    url.endsWith("/token") ? { json: { access_token: "new", expires_in: 3600 } } : { json: {} };
  await Promise.all([askAccount("browse", {}), askAccount("browse", {})]);
  assert.equal(asked.filter(({ url }) => url.endsWith("/token")).length, 1);
  const pages = asked.filter(({ url }) => url.includes("/browse"));
  assert.deepEqual(
    pages.map(({ headers }) => headers.Authorization),
    ["Bearer new", "Bearer new"]
  );
  // Nothing that ties the account to what's watched without it.
  pages.forEach(({ headers, body }) => {
    assert.equal(headers["X-Goog-Visitor-Id"], undefined);
    assert.equal(JSON.parse(body).context.client.visitorData, undefined);
  });
});

test("a lost connection keeps the sign-in; YouTube ending it doesn't", async () => {
  signIn({ expiresAt: 0 });
  answer = () => ({ status: 502, body: "<html>" });
  await assert.rejects(askAccount("browse", {}), /couldn't be reached/);
  assert.ok(YouTubeAccount.current());
  let told = 0;
  const stop = YouTubeAccount.onChange(() => (told += 1));
  answer = () => ({ status: 400, json: { error: "invalid_grant" } });
  await assert.rejects(askAccount("browse", {}), (error) => error.signedOut === true);
  stop();
  assert.equal(YouTubeAccount.current(), null);
  assert.equal(told, 1);
});

test("signing out forgets it here even when Google can't be told", async () => {
  signIn();
  answer = () => {
    throw new Error("offline");
  };
  assert.equal(await YouTubeAccount.signOut(), false);
  assert.equal(YouTubeAccount.current(), null);
  assert.equal(asked[0].url.includes("refresh"), false);
});

test("the sign-in is left out of the app's backup", () => {
  assert.equal(isEligibleBackupKey("nutubeAccounts"), false);
  assert.equal(isEligibleBackupKey("nutubeSettings"), true);
});

const text = (simpleText) => ({ simpleText });
const tile = (id, type, title, words, extra = {}) => ({
  tileRenderer: {
    contentId: id,
    contentType: `TILE_CONTENT_TYPE_${type}`,
    onSelectCommand: type === "VIDEO" ? { watchEndpoint: { videoId: id } } : {},
    header: {
      tileHeaderRenderer: {
        thumbnailOverlays: [
          { thumbnailOverlayTimeStatusRenderer: { text: text("3:07"), style: "DEFAULT", ...extra } }
        ]
      }
    },
    metadata: {
      tileMetadataRenderer: {
        title: text(title),
        lines: [
          {
            lineRenderer: {
              items: words.map((word) => ({ lineItemRenderer: { text: text(word) } }))
            }
          }
        ]
      }
    }
  }
});

test("the account's pages become rows, a list, channels and what comes next", () => {
  const shelf = (title, items) => ({
    shelfRenderer: {
      headerRenderer: title ? { shelfHeaderRenderer: { title: text(title) } } : undefined,
      content: { horizontalListRenderer: { items } }
    }
  });
  const reply = {
    a: { tabRenderer: { title: "NASA", endpoint: { browseEndpoint: { browseId: "UC1" } } } },
    b: { tabRenderer: { title: "All", endpoint: { browseEndpoint: { browseId: "FEx" } } } },
    sectionListRenderer: {
      contents: [
        shelf("For you", [
          tile("v1", "VIDEO", "One", ["NASA", "•", "2M views", "•", "1 day ago"]),
          tile("v2", "VIDEO", "Short", ["x"], { style: "SHORTS" })
        ]),
        shelf("", [tile("VLPL1", "PLAYLIST", "Mix", ["4 videos"])])
      ],
      continuations: [{ nextContinuationData: { continuation: "more" } }]
    }
  };
  const { shelves, items } = parseTvPage(reply);
  assert.equal(shelves.length, 1);
  assert.equal(shelves[0].title, "For you");
  assert.equal(shelves[0].items.length, 1);
  const [video] = shelves[0].items;
  assert.deepEqual(
    [video.id, video.channel, video.meta, video.length],
    ["v1", "NASA", "2M views · 1 day ago", "3:07"]
  );
  assert.deepEqual(
    items.map((item) => [item.kind, item.id]),
    [["playlist", "PL1"]]
  );
  assert.equal(tvContinuationOf(reply), "more");
  assert.deepEqual(
    parseFollowed(reply).channels.map((channel) => channel.id),
    ["UC1"]
  );
});

test("a tile's details are cut at blank texts, and a count after the play picture gets its word", () => {
  const item = (simpleText, label) => ({
    lineItemRenderer: {
      text: { simpleText, ...(label && { accessibility: { accessibilityData: { label } } }) }
    }
  });
  const gap = item(" \u00a0 ");
  const play = { lineItemRenderer: { icon: { iconType: "PLAY_ARROW_OUTLINED" } } };
  const read = (items, extra) => {
    const video = tile("v1", "VIDEO", "One", [], extra);
    video.tileRenderer.metadata.tileMetadataRenderer.lines = [{ lineRenderer: { items } }];
    const { channel, meta } = parseTiles(video)[0];
    return [channel, meta];
  };
  const counted = (...count) => [
    item("NBA on ESPN"),
    gap,
    play,
    item(...count),
    gap,
    item("1h ago", "1 hour ago")
  ];
  assert.deepEqual(read(counted("4.6K", "4.6 thousand views")), [
    "NBA on ESPN",
    "4.6K views · 1h ago"
  ]);
  assert.deepEqual(read(counted("1", "1 view")), ["NBA on ESPN", "1 view · 1h ago"]);
  assert.deepEqual(read(counted("12")), ["NBA on ESPN", "12 views · 1h ago"]);
  const live = { style: "LIVE" };
  assert.deepEqual(read([item("NASA"), gap, play, item("2.1K", "2.1 thousand watching")], live), [
    "NASA",
    "2.1 thousand watching"
  ]);
  assert.deepEqual(read([item("NASA"), gap, play, item("2.1K")], live), ["NASA", "2.1K"]);
  // The picture alone doesn't cut.
  assert.deepEqual(read([item("NASA"), play, item("5K")]), ["NASA 5K views", ""]);
});

test("later parts of History fill the last row, and another tab starts at its top", async () => {
  const cards = (from, count) =>
    Array.from({ length: count }, (_, i) => ({ kind: "video", id: `v${from + i}` }));
  const view = {
    type: "topic",
    tab: "history",
    items: cards(0, 7),
    next: "more",
    row: 1,
    cols: {}
  };
  const screen = {
    ...MediaScreenBase,
    destroyed: true,
    views: [view],
    // The first one repeats the last card of the part before.
    readMore: async () => ({ shelves: [], items: cards(6, 6), next: "" }),
    readView: async () => {}
  };
  await screen.loadMore(view);
  assert.deepEqual(
    screen.rows(view).map((row) => row.items.length),
    [5, 5, 2]
  );
  screen.openTab("playlists");
  assert.deepEqual(
    [screen.view().tab, screen.view().row, screen.view().cols],
    ["playlists", 0, {}]
  );
});

test("followed channels are read from the tabs' packed addresses, favourites first", () => {
  const id = (letter) => `UC${letter.repeat(22)}`;
  const tab = (title, letter) => ({
    tabRenderer: {
      title,
      endpoint: {
        browseEndpoint: {
          browseId: "FEsubscriptions",
          params: letter && encodeURIComponent(btoa(`\u00ca\u0001\u0018${id(letter)}`))
        }
      }
    }
  });
  const page = parseFollowed([tab("All"), tab("B", "b"), tab("A", "a"), tab("B", "b")]);
  assert.equal(page.top, 1);
  assert.deepEqual(
    page.channels.map((channel) => channel.id),
    [id("b"), id("a"), id("b")]
  );
  assert.equal(parseFollowed([tab("All"), tab("A", "a")]).top, 0);
});

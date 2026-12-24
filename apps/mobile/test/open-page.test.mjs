import assert from "node:assert/strict";
import { test } from "node:test";

import { clearPhoneCache } from "../src/chat/phone-cache.ts";
import { openPage, openPageList, refreshPage } from "../src/pages/open-page.ts";
import { phoneDatabase, phoneOf } from "./phone-database.mjs";

const now = new Date(Date.UTC(2026, 11, 24, 9, 0));

const pageId = "0d9f0f0e-6f0b-4c55-9d0a-0b6a1f1c2d3e";

const otherPageId = "7c1f1c0a-3c44-4b0e-8d57-5d8b0b1f9a10";

const source = (data, readAt = "2026-12-24T08:00:00Z") => ({
  label: "Reading",
  data,
  readAt,
});

const pageWith = (sources, id = pageId) => ({
  pageId: id,
  version: 1,
  drawing: {
    name: "Reading",
    layout: "<p>{{pages}}</p>",
    locale: "en-GB",
    timeZone: "Europe/Warsaw",
    sources,
  },
});

const done = (value) => Promise.resolve({ kind: "done", value });

const answering = (kind) => () => Promise.resolve({ kind });

const online = (last, current) => ({
  list: () =>
    done({
      pages: [{ pageId, name: "Reading", lastUsedAt: "2026-12-24T08:00:00Z" }],
    }),
  lastValues: () => done(last),
  currentSource: ({ source: name }) =>
    current[name] === undefined
      ? answering("noAnswer")()
      : done({ source: current[name] }),
});

const offline = {
  list: answering("noAnswer"),
  lastValues: answering("noAnswer"),
  currentSource: answering("noAnswer"),
};

const refused = {
  list: answering("notAllowed"),
  lastValues: answering("notAllowed"),
  currentSource: answering("notAllowed"),
};

const phoneWithCache = async () => {
  const openDatabase = phoneDatabase();
  const open = phoneOf(openDatabase, now);
  return { openDatabase, open, cache: await open("device-1") };
};

const viewsOf = async (read, { cache, requests, revision }) => {
  const views = [];
  await read({
    cache: cache.pages,
    requests,
    revision,
    show: (view) => views.push(view),
  });
  return views;
};

const opened = (context, id = pageId) =>
  viewsOf((reading) => openPage(id, reading), context);

const listed = (context) => viewsOf(openPageList, context);

const valuesOf = (view) =>
  Object.fromEntries(
    Object.entries(view.page?.drawing.sources ?? {}).map(
      ([name, { data, problem }]) => [name, [data, problem]]
    )
  );

const last = pageWith({ pages: source(12), days: source(3) });

const current = {
  pages: source(34, "2026-12-24T09:00:00Z"),
  days: source(4, "2026-12-24T09:00:00Z"),
};

test("a page shows its last values at once, then the current ones", async () => {
  const { cache } = await phoneWithCache();

  const views = await opened({ cache, requests: online(last, current) });

  assert.deepEqual(valuesOf(views[0]), {
    pages: [12, undefined],
    days: [3, undefined],
  });
  assert.deepEqual(valuesOf(views.at(-1)), {
    pages: [34, undefined],
    days: [4, undefined],
  });
});

test("an opened page opens offline after a restart with the last values and their time", async () => {
  const { cache, open } = await phoneWithCache();
  await opened({ cache, requests: online(last, current) });

  const views = await opened({
    cache: await open("device-1"),
    requests: offline,
  });

  assert.deepEqual(views[0], {
    kind: "shown",
    page: pageWith(current),
  });
  const problem = "Billy did not answer. This is the last value.";
  assert.deepEqual(valuesOf(views.at(-1)), {
    pages: [34, problem],
    days: [4, problem],
  });
  assert.equal(
    views.at(-1).page.drawing.sources.pages.readAt,
    "2026-12-24T09:00:00Z"
  );
});

test("a page that was never opened says that Billy did not answer", async () => {
  const { cache } = await phoneWithCache();
  assert.deepEqual(await opened({ cache, requests: offline }), [
    { kind: "notOpened" },
  ]);
});

test("a source that is not read keeps its last value and says so, and the phone keeps no problem", async () => {
  const { cache, open } = await phoneWithCache();

  const views = await opened({
    cache,
    requests: online(last, { pages: current.pages }),
  });

  assert.deepEqual(valuesOf(views.at(-1)), {
    pages: [34, undefined],
    days: [3, "I could not read the current value."],
  });
  const reopened = await open("device-1");
  assert.deepEqual(
    await reopened.pages.readPage(pageId),
    pageWith({ pages: current.pages, days: source(3) })
  );
});

test("a refresh reads the values again and keeps the shown ones when Billy does not answer", async () => {
  const { cache } = await phoneWithCache();
  const shown = pageWith(current);

  const [again] = await viewsOf(
    (reading) => refreshPage(pageId, shown, reading),
    { cache, requests: offline }
  );
  assert.equal(again.kind, "shown");
  assert.deepEqual(
    Object.values(again.page.drawing.sources).map(({ data }) => data),
    [34, 4]
  );

  const views = await viewsOf(
    (reading) => refreshPage(pageId, shown, reading),
    { cache, requests: online(shown, { ...current, pages: source(56) }) }
  );
  assert.deepEqual(valuesOf(views.at(-1)).pages, [56, undefined]);
});

test("a page that is gone leaves the phone", async () => {
  const { cache } = await phoneWithCache();
  await opened({ cache, requests: online(last, current) });

  const views = await opened({
    cache,
    requests: { ...offline, lastValues: answering("gone") },
  });

  assert.deepEqual(views.at(-1), { kind: "gone" });
  assert.equal(await cache.pages.readPage(pageId), null);
});

test("a refused Device ends with no values on the screen", async () => {
  const { cache } = await phoneWithCache();
  await opened({ cache, requests: online(last, current) });

  const views = await opened({ cache, requests: refused });

  assert.deepEqual(views.at(-1), { kind: "notAllowed" });
  const listViews = await listed({ cache, requests: refused });
  assert.deepEqual(listViews.at(-1), { kind: "notAllowed" });
});

test("a new transcript revision after a Forget removes the pages from the phone", async () => {
  const { cache, open } = await phoneWithCache();
  await opened({ cache, requests: online(last, current) });
  await listed({ cache, requests: online(last, current) });

  cache.replaceTranscript("forget-1");

  assert.equal(await cache.pages.readPage(pageId), null);
  assert.equal(await cache.pages.readList(), null);
  const reopened = await open("device-1");
  assert.equal(await reopened.pages.readPage(pageId), null);
});

test("an answer from before a Forget does not come back to the phone", async () => {
  const { cache } = await phoneWithCache();
  cache.replaceTranscript("forget-1");

  await opened({ cache, requests: online(last, current) });
  await listed({ cache, requests: online(last, current) });
  assert.equal(await cache.pages.readPage(pageId), null);
  assert.equal(await cache.pages.readList(), null);

  await opened({
    cache,
    requests: online(last, current),
    revision: "forget-1",
  });
  assert.deepEqual(await cache.pages.readPage(pageId), pageWith(current));
});

test("an unpaired phone and another Device keep no page", async () => {
  const { cache, open, openDatabase } = await phoneWithCache();
  await opened({ cache, requests: online(last, current) });

  const other = await open("device-2");
  assert.equal(await other.pages.readPage(pageId), null);

  await opened({ cache: other, requests: online(last, current) });
  await clearPhoneCache(openDatabase);
  assert.equal(await other.pages.readPage(pageId), null);
  await opened({ cache: other, requests: online(last, current) });
  assert.equal(await other.pages.readPage(pageId), null);
});

test("the list opens offline with its last pages, and a page outside a new list leaves the phone", async () => {
  const { cache } = await phoneWithCache();
  const otherPage = pageWith(current, otherPageId);
  await opened({ cache, requests: online(otherPage, current) }, otherPageId);
  await opened({ cache, requests: online(last, current) });

  const views = await listed({ cache, requests: online(last, current) });

  assert.equal(views.at(-1).isLastKnown, false);
  assert.equal(await cache.pages.readPage(otherPageId), null);
  assert.deepEqual(await cache.pages.readPage(pageId), pageWith(current));
  const offlineViews = await listed({ cache, requests: offline });
  assert.deepEqual(offlineViews.at(-1), {
    kind: "shown",
    pages: views.at(-1).pages,
    isLastKnown: true,
  });
});

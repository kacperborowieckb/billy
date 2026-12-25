import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { clearPhoneCache } from "../src/chat/phone-cache.ts";
import { replyTargetOfPage } from "../src/pages/ask-about-page.ts";
import { foundPages } from "../src/pages/found-pages.ts";
import { openPage, openPageList, refreshPage } from "../src/pages/open-page.ts";
import { startPageUpdate } from "../src/pages/page-update.ts";
import { sharePage } from "../src/pages/share-page.ts";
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

test("a failed service shows its last value with the reason of Billy, also offline later", async () => {
  const { cache } = await phoneWithCache();
  const problem = "Google Calendar did not give an answer now.";
  const failed = { ...source(3), problem };

  const views = await opened({
    cache,
    requests: online(last, { pages: current.pages, days: failed }),
  });

  assert.deepEqual(valuesOf(views.at(-1)), {
    pages: [34, undefined],
    days: [3, problem],
  });
  assert.deepEqual(
    await cache.pages.readPage(pageId),
    pageWith({ pages: current.pages, days: failed })
  );
});

const heldAnswer = () => {
  const { promise, resolve } = Promise.withResolvers();
  return { promise, answer: (value) => resolve({ kind: "done", value }) };
};

const startSlowOpen = (cache, first) => {
  const held = heldAnswer();
  const finished = opened({
    cache,
    requests: { ...online(first, current), currentSource: () => held.promise },
  });
  return async (slowSource) => {
    held.answer({ source: slowSource });
    await finished;
  };
};

test("a slow older read does not replace a newer value on the phone", async () => {
  const { cache } = await phoneWithCache();
  const first = pageWith({ pages: source(12) });
  const finishSlow = startSlowOpen(cache, first);
  await wait(20);
  await opened({ cache, requests: online(first, current) });

  await finishSlow(source(20, "2026-12-24T08:30:00Z"));

  assert.deepEqual(
    await cache.pages.readPage(pageId),
    pageWith({ pages: current.pages })
  );
});

test("a value with a newer read time stays, also when its read started first", async () => {
  const { cache } = await phoneWithCache();
  const first = pageWith({ pages: source(12) });
  const finishSlow = startSlowOpen(cache, first);
  await wait(20);
  await opened({ cache, requests: online(first, current) });

  const newest = source(56, "2026-12-24T09:30:00Z");
  await finishSlow(newest);

  assert.deepEqual(
    await cache.pages.readPage(pageId),
    pageWith({ pages: newest })
  );
});

test("a slow read does not bring back another version or a page that is gone", async () => {
  const { cache } = await phoneWithCache();
  const newer = { ...pageWith({ pages: source(12) }), version: 2 };
  const finishFirst = startSlowOpen(cache, newer);
  await wait(20);
  const undone = pageWith({ pages: source(9, "2026-12-24T07:00:00Z") });
  await opened({ cache, requests: online(undone, {}) });
  await finishFirst(current.pages);
  assert.deepEqual(await cache.pages.readPage(pageId), undone);

  const finishSecond = startSlowOpen(cache, undone);
  await wait(20);
  await opened({
    cache,
    requests: { ...offline, lastValues: answering("gone") },
  });
  await finishSecond(current.pages);
  assert.equal(await cache.pages.readPage(pageId), null);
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

const pagesListed = (ids) => ({
  list: () =>
    done({
      pages: ids.map((id) => ({
        pageId: id,
        name: "Reading",
        lastUsedAt: "2026-12-24T08:00:00Z",
      })),
    }),
});

test("a slow read does not bring back a page that a new list dropped", async () => {
  const { cache } = await phoneWithCache();
  const finishSlow = startSlowOpen(cache, last);
  await wait(20);
  assert.notEqual(await cache.pages.readPage(pageId), null);

  await listed({ cache, requests: pagesListed([otherPageId]) });
  assert.equal(await cache.pages.readPage(pageId), null);
  await finishSlow(current.pages);

  assert.equal(await cache.pages.readPage(pageId), null);
});

test("a slow list does not drop a page that opened after it started, or replace a newer list", async () => {
  const { cache } = await phoneWithCache();
  const slow = Promise.withResolvers();
  const slowList = listed({ cache, requests: { list: () => slow.promise } });
  await wait(20);
  await opened({ cache, requests: online(last, current) });
  slow.resolve(await pagesListed([otherPageId]).list());
  await slowList;
  assert.deepEqual(await cache.pages.readPage(pageId), pageWith(current));

  const older = Promise.withResolvers();
  const olderList = listed({ cache, requests: { list: () => older.promise } });
  await wait(20);
  await listed({ cache, requests: pagesListed([pageId]) });
  older.resolve(await pagesListed([]).list());
  await olderList;

  const kept = await cache.pages.readList();
  assert.deepEqual(
    kept.pages.map((page) => page.pageId),
    [pageId]
  );
  assert.deepEqual(await cache.pages.readPage(pageId), pageWith(current));
});

test("Ask Billy about this page makes the page the context of the next message", () => {
  assert.deepEqual(replyTargetOfPage(last), {
    channelMessageId: `page:${pageId}`,
    quote: { sender: "billy", text: "Reading" },
  });
});

const researchPage = (update, research) => ({
  ...pageWith({ flats: research }),
  update,
});

const oldResult = source(["Flat A"], "2026-12-01T09:00:00Z");

const newResult = source(["Flat B"], "2026-12-24T08:30:00Z");

test("a new result of the same page version replaces the old one on the phone, with its date", async () => {
  const { cache } = await phoneWithCache();
  const before = researchPage({ status: "running" }, oldResult);
  await opened({ cache, requests: online(before, { flats: oldResult }) });

  const after = researchPage({ status: "ready" }, newResult);
  const views = await opened({
    cache,
    requests: online(after, { flats: newResult }),
  });

  assert.deepEqual(views.at(-1), { kind: "shown", page: after });
  assert.deepEqual(
    await cache.pages.readPage(pageId),
    pageWith({ flats: newResult })
  );
});

test("the phone does not say offline that Billy still looks again", async () => {
  const { cache } = await phoneWithCache();
  const running = researchPage({ status: "running" }, oldResult);
  await opened({ cache, requests: online(running, { flats: oldResult }) });

  const views = await opened({ cache, requests: offline });

  assert.deepEqual(
    views.map(({ page }) => page.update),
    [undefined, undefined]
  );
});

test("a tap on Update shows the state that Billy answers, and says so when Billy does not answer", async () => {
  const running = { status: "running" };

  assert.deepEqual(
    await startPageUpdate({ update: () => done({ update: running }) }, pageId),
    running
  );
  assert.deepEqual(
    await startPageUpdate({ update: answering("noAnswer") }, pageId),
    { status: "ready", problem: "The Update did not start. Try again later." }
  );
});

test("Share asks for a copy of the version and the read times that the page shows", async () => {
  const asked = [];
  const copy = { _tag: "Copied", filename: "Reading.pdf", base64: "JVBERg==" };

  const shared = await sharePage(
    {
      share: (request) => {
        asked.push(request);
        return done(copy);
      },
    },
    pageWith({
      ...current,
      days: { ...current.days, problem: "The Calendar did not answer." },
    }),
    "pdf"
  );

  assert.deepEqual(shared, { kind: "copied", copy });
  assert.deepEqual(asked, [
    {
      pageId,
      version: 1,
      form: "pdf",
      shown: {
        pages: { readAt: "2026-12-24T09:00:00Z" },
        days: {
          readAt: "2026-12-24T09:00:00Z",
          problem: "The Calendar did not answer.",
        },
      },
    },
  ]);
});

test("Share says why there is no copy", async () => {
  const reason = "The page has newer values now.";
  const answers = [
    [() => done({ _tag: "NotCopied", reason }), reason],
    [
      answering("noAnswer"),
      "Billy did not answer. Check the network and try again.",
    ],
    [answering("gone"), "This page changed or is gone. Refresh it first."],
  ];
  for (const [share, expected] of answers) {
    // oxlint-disable-next-line no-await-in-loop
    assert.deepEqual(await sharePage({ share }, last, "csv"), {
      kind: "notCopied",
      reason: expected,
    });
  }
});

const pageOfNumber = (number) => ({
  pageId: `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
  name: `Report ${number}`,
  lastUsedAt: "2026-12-24T08:00:00Z",
});

test("a search in 200 pages gives only the pages with its words, also offline", async () => {
  const oldPage = { ...pageOfNumber(0), name: "Wycieczka do Łodzi" };
  const manyPages = [
    ...Array.from({ length: 199 }, (_, index) => pageOfNumber(index + 1)),
    oldPage,
  ];
  const { cache, open } = await phoneWithCache();
  await viewsOf(openPageList, {
    cache,
    requests: { ...offline, list: () => done({ pages: manyPages }) },
  });
  const reopened = await open("device-1");
  const views = await viewsOf(openPageList, {
    cache: reopened,
    requests: offline,
  });
  const { pages } = views.at(-1);

  assert.deepEqual(foundPages(pages, " "), {
    pages: manyPages,
    hasProgress: true,
  });
  assert.deepEqual(foundPages(pages, "lodz"), {
    pages: [oldPage],
    hasProgress: false,
  });
  assert.deepEqual(foundPages(pages, "report 199").pages, [manyPages[198]]);
  assert.deepEqual(foundPages(pages, "prog"), { pages: [], hasProgress: true });
  assert.deepEqual(foundPages(pages, "garden"), {
    pages: [],
    hasProgress: false,
  });
});

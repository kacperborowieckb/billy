import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { hostilePage, linkOfData } from "../bench/hostile-page.ts";
import type { Bench } from "../bench/open-bench.ts";
import { openBench } from "../bench/open-bench.ts";
import {
  appPageEventOf,
  isLinkOfSources,
  staysInThePage,
} from "../src/app-page.ts";
import type { PageDrawing } from "../src/page-drawing.ts";

const goal = { label: "Reading", readAt: "2026-12-24T09:00:00Z" };

const drawing: PageDrawing = {
  name: "Reading",
  layout: "<h1>Reading</h1><p>{{pages}} pages</p>",
  locale: "en-GB",
  timeZone: "Europe/Warsaw",
  sources: { pages: { ...goal, data: 12 } },
};

let bench: Bench;

before(async () => {
  bench = await openBench();
});

after(() => bench.close());

describe("the page in the web view of the app", () => {
  it("replaces the last value with the current one", async () => {
    const drawn = await bench.draw(drawing, {
      surface: "app",
      currentSources: { pages: { ...goal, data: 34 } },
    });
    await drawn.body.getByText("34 pages").waitFor();
    await drawn.close();
  });

  it("asks the app to open a link of the data, and no other link", async () => {
    const drawn = await bench.draw(hostilePage, { surface: "app" });
    await drawn.tapEverything();
    const { openedLinks } = await drawn.report();
    assert.deepEqual([...new Set(openedLinks)], [linkOfData]);
    await drawn.close();
  });
});

describe("the app around the page", () => {
  it("lets the web view load only the page itself", () => {
    assert.deepEqual(
      [
        "about:blank",
        "about:srcdoc",
        "about:blank#x",
        "https://outside.test/",
        "tel:123",
        "data:text/html,x",
      ].filter(staysInThePage),
      ["about:blank", "about:srcdoc"]
    );
  });

  it("takes only the messages of the page", () => {
    assert.deepEqual(
      appPageEventOf('{"_tag":"OpenLink","url":"https://a.example/"}'),
      { _tag: "OpenLink", url: "https://a.example/" }
    );
    for (const message of [
      "",
      "no json",
      "null",
      "[]",
      '{"_tag":"OpenLink","url":1}',
      '{"_tag":"Other"}',
    ]) {
      assert.equal(appPageEventOf(message), undefined);
    }
  });

  it("knows only the full links of the data", () => {
    const sources = {
      flat: { ...goal, data: { url: linkOfData, note: `see ${linkOfData}/9` } },
    };
    assert.equal(isLinkOfSources(sources, linkOfData), true);
    assert.equal(isLinkOfSources(sources, `${linkOfData}/9`), false);
    assert.equal(isLinkOfSources(sources, "https://outside.test/"), false);
  });
});

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { hostilePage, linkOfData } from "../bench/hostile-page.ts";
import type { Bench, DrawnPage } from "../bench/open-bench.ts";
import { openBench } from "../bench/open-bench.ts";
import type { PageDrawing } from "../src/page-drawing.ts";

const goal = { label: "Reading", readAt: "2026-12-24T09:00:00Z" };

const drawing: PageDrawing = {
  name: "Reading",
  layout: "<h1>Reading</h1><p>{{pages}} pages</p>",
  locale: "en-GB",
  timeZone: "Europe/Warsaw",
  sources: { pages: { ...goal, data: 12 } },
};

const footHeight = (drawn: DrawnPage) =>
  drawn.body.locator("billy-page-foot").evaluate((host) => host.clientHeight);

let bench: Bench;

before(async () => {
  bench = await openBench();
});

after(() => bench.close());

describe("the page inside Telegram", () => {
  it("replaces the last value with the current one", async () => {
    const drawn = await bench.draw(drawing, {
      surface: "telegram",
      currentSources: { pages: { ...goal, data: 34 } },
    });
    await drawn.body.getByText("34 pages").waitFor();
    assert.equal(await drawn.page.title(), "Reading");
    await drawn.close();
  });

  it("keeps the last value and says so when the current one does not come", async () => {
    const current = await bench.draw(drawing, { surface: "telegram" });
    await current.report();
    const heightWithNoProblem = await footHeight(current);
    await current.close();
    const drawn = await bench.draw(drawing, {
      surface: "telegram",
      currentSources: {},
    });
    await drawn.report();
    assert.ok((await footHeight(drawn)) > heightWithNoProblem);
    assert.match(
      (await drawn.body.locator("main").textContent()) ?? "",
      /12 pages/u
    );
    await drawn.close();
  });

  it("follows the theme of Telegram", async () => {
    const themes = await Promise.all(
      (["light", "dark"] as const).map(async (theme) => {
        const drawn = await bench.draw(drawing, { surface: "telegram", theme });
        const shown = await drawn.body.evaluate(
          () => document.documentElement.dataset["theme"]
        );
        await drawn.close();
        return shown;
      })
    );
    assert.deepEqual(themes, ["light", "dark"]);
  });

  it("asks Telegram to open a link of the data, and no other link", async () => {
    const drawn = await bench.draw(hostilePage, { surface: "telegram" });
    await drawn.page.evaluate(() => {
      const told = window as unknown as { told: string[] };
      told.told = [];
      window.TelegramWebviewProxy = {
        postEvent: (event, data) => told.told.push(`${event} ${data}`),
      };
    });
    await drawn.tapEverything();
    await drawn.report();
    const told = await drawn.page.evaluate(
      () => (window as unknown as { told: string[] }).told
    );
    assert.deepEqual(
      [...new Set(told)],
      [`web_app_open_link ${JSON.stringify({ url: linkOfData })}`]
    );
    await drawn.close();
  });
});

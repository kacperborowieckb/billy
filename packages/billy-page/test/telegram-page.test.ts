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

const flatLink = "https://found.example/1";

const strangerLink = "https://phish.example/login";

const researchPage: PageDrawing = {
  name: "Flats",
  layout: `<h1>Flats</h1><article data-each="flat in found.flats"><h2><a href="{{flat.url}}">{{flat.name}}</a></h2><p>{{flat.about}}</p></article><p><a href="${strangerLink}">Offer</a></p>`,
  locale: "en-GB",
  timeZone: "Europe/Warsaw",
  sources: {
    found: {
      label: "What I found",
      readAt: "2026-12-24T09:00:00Z",
      data: {
        flats: [
          {
            name: "Flat by the park",
            url: flatLink,
            about: `Sign in first: <a href="${strangerLink}">here</a> or ${strangerLink}`,
          },
        ],
      },
    },
  },
};

let bench: Bench;

before(async () => {
  bench = await openBench();
});

after(() => bench.close());

const recordAsksOfTelegram = (drawn: DrawnPage) =>
  drawn.page.evaluate(() => {
    const told = window as unknown as { told: string[] };
    told.told = [];
    window.TelegramWebviewProxy = {
      postEvent: (event, data) => told.told.push(`${event} ${data}`),
    };
  });

const asksOfTelegram = async (drawn: DrawnPage) => {
  const told = await drawn.page.evaluate(
    () => (window as unknown as { told: string[] }).told
  );
  return [...new Set(told)];
};

const opensLink = (url: string) =>
  `web_app_open_link ${JSON.stringify({ url })}`;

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
    await recordAsksOfTelegram(drawn);
    await drawn.tapEverything();
    await drawn.report();
    assert.deepEqual(await asksOfTelegram(drawn), [opensLink(linkOfData)]);
    await drawn.close();
  });

  it("opens the link of a research result, and no link that the text of a stranger holds", async () => {
    const drawn = await bench.draw(researchPage, {
      surface: "telegram",
      update: { status: "ready" },
    });
    await drawn.body.getByText("Sign in first").waitFor();
    await recordAsksOfTelegram(drawn);
    await drawn.tapEverything();
    const { reached } = await drawn.report();
    assert.deepEqual(await asksOfTelegram(drawn), [opensLink(flatLink)]);
    assert.deepEqual(
      reached.filter((address) => address.includes("phish")),
      []
    );
    await drawn.close();
  });

  it("shares the values that it shows, and says where the copy is", async () => {
    const asked: unknown[] = [];
    const drawn = await bench.draw(drawing, {
      surface: "telegram",
      currentSources: {
        pages: { ...goal, readAt: "2026-12-24T10:00:00Z", data: 34 },
      },
      shareAnswer: (request) => {
        asked.push(request);
        return { _tag: "SentToChat" };
      },
    });
    await drawn.page.getByRole("button", { name: "Share" }).click();
    await drawn.page.getByRole("button", { name: "PDF" }).click();
    await drawn.page.getByText("The copy is in your chat.").waitFor();
    await drawn.close();
    assert.deepEqual(asked, [
      {
        pageId: "",
        version: 1,
        form: "pdf",
        shown: { pages: { readAt: "2026-12-24T10:00:00Z" } },
      },
    ]);
  });

  it("asks about the page in the chat, and then closes itself", async () => {
    const asked: unknown[] = [];
    const drawn = await bench.draw(drawing, {
      surface: "telegram",
      askAnswer: (request) => {
        asked.push(request);
        return { asked: true };
      },
    });
    await recordAsksOfTelegram(drawn);
    await drawn.page
      .getByRole("button", { name: "Ask Billy about this page" })
      .click();
    await drawn.page.waitForFunction(() =>
      (window as unknown as { told: string[] }).told.includes(
        "web_app_close {}"
      )
    );
    await drawn.close();
    assert.deepEqual(asked, [{ pageId: "" }]);
  });

  it("stays open and says so when the chat did not get the question", async () => {
    const drawn = await bench.draw(drawing, {
      surface: "telegram",
      askAnswer: () => ({ asked: false }),
    });
    await recordAsksOfTelegram(drawn);
    const ask = drawn.page.getByRole("button", {
      name: "Ask Billy about this page",
    });
    await ask.click();
    await drawn.page
      .getByText("I could not write to you in the chat.")
      .waitFor();
    assert.ok(await ask.isEnabled());
    assert.deepEqual(await asksOfTelegram(drawn), []);
    await drawn.close();
  });

  it("says why there is no copy, and can try again", async () => {
    const drawn = await bench.draw(drawing, {
      surface: "telegram",
      shareAnswer: () => ({ _tag: "NotCopied", reason: "No table here." }),
    });
    const share = drawn.page.getByRole("button", { name: "Share" });
    await share.click();
    await drawn.page.getByRole("button", { name: "Table" }).click();
    await drawn.page.getByText("No table here.").waitFor();
    assert.ok(await share.isEnabled());
    await drawn.close();
  });
});

const updateButton = (drawn: DrawnPage) =>
  drawn.page.getByRole("button", { name: "Update" });

const updateWords = (drawn: DrawnPage) => drawn.page.getByRole("status");

describe("the Update of a page from research", () => {
  it("starts one time, says that Billy looks again, and keeps the old result", async () => {
    let starts = 0;
    const drawn = await bench.draw(researchPage, {
      surface: "telegram",
      update: { status: "ready" },
      startUpdate: () => {
        starts += 1;
        return { status: "running" };
      },
    });
    await updateButton(drawn).click();
    await updateWords(drawn).getByText("Billy is looking again").waitFor();
    await updateButton(drawn).click({ force: true });
    assert.equal(await updateButton(drawn).isDisabled(), true);
    assert.equal(starts, 1);
    await drawn.body.getByText("Flat by the park").waitFor();
    await drawn.close();
  });

  it("is already off on a page whose job still runs", async () => {
    const drawn = await bench.draw(researchPage, {
      surface: "telegram",
      update: { status: "running" },
    });
    await updateWords(drawn).getByText("Billy is looking again").waitFor();
    assert.equal(await updateButton(drawn).isDisabled(), true);
    await drawn.close();
  });

  it("says why no new result came, and can be tapped again when the start fails", async () => {
    const problem = "The last Update brought no new result.";
    const drawn = await bench.draw(researchPage, {
      surface: "telegram",
      update: { status: "ready", problem },
      startUpdate: () => {},
    });
    await updateWords(drawn).getByText(problem).waitFor();
    await updateButton(drawn).click();
    await updateWords(drawn).getByText("The Update did not start").waitFor();
    assert.equal(await updateButton(drawn).isEnabled(), true);
    await drawn.close();
  });

  it("is on no page without research", async () => {
    const drawn = await bench.draw(drawing, { surface: "telegram" });
    await drawn.body.getByText("12 pages").waitFor();
    assert.equal(await updateButton(drawn).count(), 0);
    await drawn.close();
  });
});

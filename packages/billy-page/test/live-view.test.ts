import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout } from "node:timers/promises";

import {
  jobIdParameter,
  openLiveViewPath,
  stopLiveViewPath,
  watchLiveViewPath,
  watchPassScheme,
} from "@repo/contracts/live-view";
import type { LiveView } from "@repo/contracts/live-view";
import { chromium } from "playwright-core";
import type { Browser, CDPSession, Page, Route } from "playwright-core";

import { telegramLaunchFields } from "../bench/telegram-login.ts";
import { liveViewDocument, liveViewPolicy } from "../src/live-view.ts";

const origin = "https://edge.test";
const jobId = "7b0f1c52-6a0e-4d53-9f0e-0b1f4a6f2c11";
const phone = { width: 390, height: 844 };
const loginData = "user=owner&hash=signed";

type Answer = LiveView | number | "drop" | "hang";

interface Asked {
  readonly path: string;
  readonly proof: string | undefined;
  readonly body: Record<string, unknown>;
}

let browser: Browser;
let pictures: readonly string[];

const drawnPicture = async (colour: string) => {
  const page = await browser.newPage();
  const address = await page.evaluate((fill) => {
    const canvas = document.createElement("canvas");
    canvas.width = 1366;
    canvas.height = 768;
    const drawing = canvas.getContext("2d");
    if (drawing !== null) {
      drawing.fillStyle = fill;
      drawing.fillRect(0, 0, canvas.width, canvas.height);
    }
    return canvas.toDataURL("image/jpeg");
  }, colour);
  await page.close();
  return address.slice(address.indexOf(",") + 1);
};

before(async () => {
  browser = await chromium.launch({ channel: "chrome" });
  pictures = await Promise.all(["green", "blue"].map(drawnPicture));
});

after(() => browser.close());

const liveWith = (picture: number, line = "I am on site.test."): LiveView => ({
  _tag: "Live",
  line,
  hasSendStarted: false,
  picture: {
    pictureId: `picture-${picture}`,
    takenAtMillis: Date.now(),
    jpegBase64: pictures[picture] ?? "",
  },
});

const sameAs = (picture: number, line = "I am on site.test."): LiveView => ({
  _tag: "Live",
  line,
  hasSendStarted: false,
  picture: { pictureId: `picture-${picture}`, takenAtMillis: Date.now() },
});

const openView = async (first: Answer) => {
  const context = await browser.newContext({
    viewport: phone,
    hasTouch: true,
    isMobile: true,
  });
  await context.addInitScript(() => {
    Reflect.deleteProperty(Promise, "withResolvers");
  });
  const page = await context.newPage();
  const asked: Asked[] = [];
  const hanging: Route[] = [];
  let answer = first;
  const heldStop = Promise.withResolvers<undefined>();
  let holdsStop = false;
  let stopAnswer: { readonly text: string } | undefined = {
    text: "I stopped this work.",
  };
  const answerWatch = async (route: Route) => {
    await setTimeout(20);
    if (answer === "hang") {
      hanging.push(route);
      return;
    }
    if (answer === "drop") {
      await route.abort();
      return;
    }
    await (typeof answer === "number"
      ? route.fulfill({ status: answer, json: { refusal: "not_allowed" } })
      : route.fulfill({
          json: { view: answer, watchPass: `pass-${asked.length}` },
        }));
  };
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    if (pathname === openLiveViewPath) {
      await route.fulfill({
        contentType: "text/html",
        headers: { "content-security-policy": liveViewPolicy },
        body: liveViewDocument({
          watchPath: watchLiveViewPath,
          stopPath: stopLiveViewPath,
          watchPassScheme,
        }),
      });
      return;
    }
    asked.push({
      path: pathname,
      proof: request.headers()["authorization"],
      body: request.postDataJSON(),
    });
    if (pathname === stopLiveViewPath) {
      if (holdsStop) {
        await heldStop.promise;
      }
      await (stopAnswer === undefined
        ? route.abort()
        : route.fulfill({ json: stopAnswer }));
      return;
    }
    await answerWatch(route);
  });
  await page.goto(
    `${origin}${openLiveViewPath}?${jobIdParameter}=${jobId}#${telegramLaunchFields(loginData)}`
  );
  return {
    page,
    asked,
    answerWith: (next: Answer) => {
      answer = next;
    },
    holdStop: () => {
      holdsStop = true;
      return heldStop;
    },
    failStop: () => {
      stopAnswer = undefined;
    },
    stateIs: (state: string) =>
      page.locator(`body[data-state="${state}"]`).waitFor(),
    close: async () => {
      await context.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    },
  };
};

type OpenedView = Awaited<ReturnType<typeof openView>>;

const placementOf = ({ page }: OpenedView) =>
  page.locator("#picture").evaluate((picture) => picture.style.transform);

const scaleOf = async (view: OpenedView) =>
  Number(
    /scale\((?<scale>[\d.]+)\)/u.exec(await placementOf(view))?.groups?.[
      "scale"
    ]
  );

const touch = async (
  fingers: CDPSession,
  type: "touchEnd" | "touchMove" | "touchStart",
  touchPoints: readonly { readonly x: number; readonly y: number }[]
) => {
  await fingers.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: touchPoints.map((point, id) => ({ ...point, id })),
  });
};

const pinchOut = async (page: Page) => {
  const fingers = await page.context().newCDPSession(page);
  await touch(fingers, "touchStart", [
    { x: 180, y: 400 },
    { x: 210, y: 400 },
  ]);
  for (const spread of [20, 40, 60, 80]) {
    // oxlint-disable-next-line no-await-in-loop
    await touch(fingers, "touchMove", [
      { x: 180 - spread, y: 400 },
      { x: 210 + spread, y: 400 },
    ]);
  }
  await touch(fingers, "touchEnd", []);
};

const drag = async (page: Page, by: number) => {
  const fingers = await page.context().newCDPSession(page);
  await touch(fingers, "touchStart", [{ x: 200, y: 400 }]);
  await touch(fingers, "touchMove", [{ x: 200 + by, y: 400 }]);
  await touch(fingers, "touchEnd", []);
};

const showsPicture = ({ page }: OpenedView, picture: number) =>
  page.waitForFunction(
    (jpeg) =>
      document.querySelector<HTMLImageElement>("#picture")?.src.endsWith(jpeg),
    pictures[picture] ?? ""
  );

describe("the live view", () => {
  it("shows the whole page at the width of the phone, with the line about the step", async () => {
    const view = await openView(
      liveWith(0, "I am on site.test and I am waiting.")
    );
    await view.stateIs("live");
    assert.equal(await view.page.locator("#state").textContent(), "Live");
    assert.equal(
      await view.page.locator("#line").textContent(),
      "I am on site.test and I am waiting."
    );
    assert.ok(Math.abs((await scaleOf(view)) - phone.width / 1366) < 0.001);
    await view.close();
  });

  it("proves the Owner with the login one time, and then with the newest pass, and asks only for a newer picture", async () => {
    const view = await openView(liveWith(0));
    await showsPicture(view, 0);
    view.answerWith(sameAs(0));
    await view.page.waitForTimeout(300);
    const [first, second, third] = view.asked;
    assert.deepEqual(first, {
      path: watchLiveViewPath,
      proof: `tma ${loginData}`,
      body: { jobId },
    });
    assert.deepEqual(second, {
      path: watchLiveViewPath,
      proof: `${watchPassScheme}pass-1`,
      body: { jobId, seenPictureId: "picture-0" },
    });
    assert.equal(third?.proof, `${watchPassScheme}pass-2`);
    await view.close();
  });

  it("zooms with two fingers to the size of the page and more, moves, and keeps the place over a new picture", async () => {
    const view = await openView(liveWith(0));
    await showsPicture(view, 0);
    const fitted = await scaleOf(view);
    await pinchOut(view.page);
    const zoomed = await scaleOf(view);
    assert.ok(zoomed > fitted * 4, `${fitted} to ${zoomed}`);

    const beforeDrag = await placementOf(view);
    await drag(view.page, -60);
    const placed = await placementOf(view);
    assert.notEqual(placed, beforeDrag);

    view.answerWith(liveWith(1, "I am on other.test."));
    await showsPicture(view, 1);
    await view.page.getByText("I am on other.test.").waitFor();
    assert.equal(await placementOf(view), placed);
    await view.close();
  });

  it("does not look live when the connection is lost, and comes back by itself", async () => {
    const view = await openView(liveWith(0));
    await view.stateIs("live");
    view.answerWith("drop");
    await view.stateIs("old");
    assert.equal(
      await view.page.locator("#state").textContent(),
      "Connection lost. I connect again…"
    );
    assert.equal(
      await view.page
        .locator("#picture")
        .evaluate((picture) => getComputedStyle(picture).opacity),
      "0.45"
    );
    view.answerWith(liveWith(1));
    await view.stateIs("live");
    await showsPicture(view, 1);
    await view.close();
  });

  it("says that the connection is lost when the first answer does not come in 5 seconds", async () => {
    const view = await openView("hang");
    await view.page
      .getByText("Connection lost. I connect again…")
      .waitFor({ timeout: 5800 });
    await view.close();
  });

  it("says that the connection is lost 5 seconds after the last answer with no browser", async () => {
    const view = await openView({
      _tag: "NoBrowser",
      text: "I work on the flats.",
      hasSendStarted: false,
    });
    await view.stateIs("no_browser");
    view.answerWith("hang");
    await view.page
      .getByText("Connection lost. I connect again…")
      .waitFor({ timeout: 6000 });
    await view.close();
  });

  it("says that the connection is lost 5 seconds after an answer with no picture", async () => {
    const view = await openView(liveWith(0));
    await view.stateIs("live");
    view.answerWith({
      _tag: "Live",
      line: "I click.",
      hasSendStarted: false,
    });
    await view.page.getByText("I click.").waitFor();
    view.answerWith("hang");
    await view.page
      .getByText("Connection lost. I connect again…")
      .waitFor({ timeout: 6000 });
    await view.close();
  });

  it("shows the step and says so when no first picture comes", async () => {
    const view = await openView({
      _tag: "NoBrowser",
      text: "I work on the flats.",
      hasSendStarted: false,
    });
    await view.stateIs("no_browser");
    view.answerWith({ _tag: "Live", line: "I click.", hasSendStarted: false });
    await view.page.getByText("I click.").waitFor();
    assert.equal(
      await view.page.getByText("I work on the flats.").isVisible(),
      false
    );
    await view.page
      .getByText("The page gives no new picture now.")
      .waitFor({ timeout: 6000 });
    await view.close();
  });

  it("keeps the warning of a form on its way after a Stop that failed, and shows no Stop after the end", async () => {
    const view = await openView({
      ...liveWith(0),
      hasSendStarted: true,
    } as LiveView);
    await view.stateIs("live");
    view.failStop();
    await view.page.locator("#stop").tap();
    await view.page
      .getByText(
        "The send of the form already started. Stop cannot take it back. I could not stop it. Try again."
      )
      .waitFor();
    const held = view.holdStop();
    await view.page.locator("#stop").tap();
    view.answerWith({ _tag: "Ended", text: "This work ended." });
    await view.stateIs("ended");
    held.resolve(undefined);
    await view.page.waitForTimeout(200);
    assert.equal(await view.page.locator("#stop").isVisible(), false);
    assert.equal(await view.page.locator("#note").textContent(), "");
    await view.close();
  });

  it("does not look live when no answer comes, or no new picture", async () => {
    const view = await openView(liveWith(0));
    await view.stateIs("live");
    view.answerWith("hang");
    await view.stateIs("old");
    await view.close();

    const silent = await openView(liveWith(0));
    await silent.stateIs("live");
    silent.answerWith({
      _tag: "Live",
      line: "I click.",
      hasSendStarted: false,
    });
    await silent.stateIs("old");
    assert.equal(
      await silent.page.locator("#state").textContent(),
      "The page gives no new picture now."
    );
    await silent.close();
  });

  it("says what the job does with no browser, becomes live, and ends in words with no picture", async () => {
    const view = await openView({
      _tag: "NoBrowser",
      text: "I work on the flats.",
      hasSendStarted: false,
    });
    await view.page.getByText("I work on the flats.").waitFor();
    assert.equal(await view.page.locator("#picture").isVisible(), false);

    view.answerWith(liveWith(0));
    await view.stateIs("live");
    assert.equal(await view.page.locator("#words").isVisible(), false);

    view.answerWith({ _tag: "Ended", text: "This work ended." });
    await view.stateIs("ended");
    await view.page.getByText("This work ended.").waitFor();
    assert.equal(await view.page.locator("#picture").isVisible(), false);
    assert.equal(await view.page.locator("#picture").getAttribute("src"), null);
    assert.equal(await view.page.locator("#stop").isVisible(), false);
    const requests = view.asked.length;
    await view.page.waitForTimeout(1500);
    assert.equal(view.asked.length, requests);
    await view.close();
  });

  it("takes the picture away when the Owner loses the access", async () => {
    const view = await openView(liveWith(0));
    await view.stateIs("live");
    view.answerWith(401);
    await view.stateIs("ended");
    assert.equal(await view.page.locator("#picture").getAttribute("src"), null);
    await view.close();
  });

  it("stops the work with one tap, and says so when it did not stop", async () => {
    const view = await openView(liveWith(0));
    await view.stateIs("live");
    view.failStop();
    await view.page.getByRole("button", { name: "Stop" }).tap();
    await view.page.getByText("I could not stop it. Try again.").waitFor();
    assert.equal(
      await view.page.getByRole("button", { name: "Stop" }).isEnabled(),
      true
    );
    await view.close();

    const stopped = await openView(liveWith(0));
    await stopped.stateIs("live");
    await stopped.page.getByRole("button", { name: "Stop" }).tap();
    await stopped.page.getByText("I stopped this work.").waitFor();
    assert.equal(await stopped.page.locator("#stop").isVisible(), false);
    assert.deepEqual(
      stopped.asked.find(({ path }) => path === stopLiveViewPath)?.body,
      { jobId }
    );
    await stopped.close();
  });

  it("takes no second tap while Stop waits for its answer, also when a new picture comes", async () => {
    const view = await openView(liveWith(0));
    await view.stateIs("live");
    const held = view.holdStop();
    const button = view.page.locator("#stop");
    await button.tap();
    view.answerWith(liveWith(1));
    await showsPicture(view, 1);
    await view.page.waitForTimeout(200);
    assert.equal(await button.isEnabled(), false);
    held.resolve(undefined);
    await view.page.getByText("I stopped this work.").waitFor();
    await view.close();
  });

  it("says before a tap on Stop that a form on its way cannot come back", async () => {
    const view = await openView({
      ...liveWith(0),
      hasSendStarted: true,
    } as LiveView);
    await view.page
      .getByText(
        "The send of the form already started. Stop cannot take it back."
      )
      .waitFor();
    await view.close();
  });
});

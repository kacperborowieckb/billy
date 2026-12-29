import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";

import { chromium } from "playwright-core";
import type { Page } from "playwright-core";

const phone = { width: 390, height: 844 };
const pollMillis = 100;

const { values } = parseArgs({
  options: {
    out: { type: "string" },
    zoom: { type: "boolean", default: false },
    "stop-at": { type: "string" },
  },
});

const address = process.env["LIVE_VIEW_ADDRESS"];
const { out } = values;

if (address === undefined || out === undefined) {
  throw new Error(
    "Usage: LIVE_VIEW_ADDRESS=<address with the login> node bench/watch-live-view.ts --out <folder> [--zoom] [--stop-at <words in the line>]. It ends with the view, or when its input ends."
  );
}

process.stdin.resume();

const shownOn = (page: Page) =>
  page.evaluate(() => {
    const [state, line, words, note] = [
      "#state",
      "#line",
      "#words",
      "#note",
    ].map((selector) => {
      const part = document.querySelector(selector);
      return part?.checkVisibility() === true ? part.textContent : "";
    });
    return {
      state: document.body.dataset["state"] ?? "",
      text: [state, line, words, note]
        .filter((text) => text !== "")
        .join(" | "),
      line: line ?? "",
      picture:
        document.querySelector<HTMLImageElement>("#picture")?.src.length ?? 0,
      placement:
        document.querySelector<HTMLImageElement>("#picture")?.style.transform ??
        "",
    };
  });

const zoomOn = async (page: Page) => {
  const stage = await page.locator("#stage").boundingBox();
  if (stage === null) {
    throw new Error("The view has no stage");
  }
  const x = stage.x + stage.width / 8;
  const y = stage.y + stage.height / 2;
  await page.touchscreen.tap(x, y);
  await page.touchscreen.tap(x, y);
};

const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({
  viewport: phone,
  deviceScaleFactor: 2,
  hasTouch: true,
  isMobile: true,
  recordVideo: { dir: out, size: phone },
});

try {
  await mkdir(out, { recursive: true });
  const page = await context.newPage();
  const startedAt = Date.now();
  let seen = "";
  let count = 0;
  let zoomedOn:
    | { readonly picture: number; readonly placement: string }
    | undefined;
  let picturesWithZoom = 0;
  let hasStopped = false;
  const keep = async (name: string, text: string) => {
    count += 1;
    const file = `${String(count).padStart(2, "0")}-${name}.png`;
    await writeFile(path.join(out, file), await page.screenshot());
    console.log(
      `${((Date.now() - startedAt) / 1000).toFixed(1)} s  ${file}  ${text}`
    );
  };
  await page.goto(address);
  while (!process.stdin.readableEnded) {
    // oxlint-disable-next-line no-await-in-loop
    const shown = await shownOn(page);
    if (shown.text !== seen) {
      seen = shown.text;
      // oxlint-disable-next-line no-await-in-loop
      await keep(shown.state, shown.text);
    }
    if (values.zoom && zoomedOn === undefined && shown.state === "live") {
      // oxlint-disable-next-line no-await-in-loop
      await zoomOn(page);
      // oxlint-disable-next-line no-await-in-loop
      const { picture, placement } = await shownOn(page);
      zoomedOn = { picture, placement };
      // oxlint-disable-next-line no-await-in-loop
      await keep("zoomed", `${shown.placement} -> ${placement}`);
    } else if (
      zoomedOn !== undefined &&
      zoomedOn.picture !== shown.picture &&
      shown.state === "live"
    ) {
      picturesWithZoom += 1;
      if (picturesWithZoom === 1 || zoomedOn.placement !== shown.placement) {
        // oxlint-disable-next-line no-await-in-loop
        await keep(
          "zoomed-new-picture",
          `${zoomedOn.placement} -> ${shown.placement}`
        );
      }
      zoomedOn = { ...shown };
    }
    const stopAt = values["stop-at"];
    if (!hasStopped && stopAt !== undefined && shown.line.includes(stopAt)) {
      hasStopped = true;
      // oxlint-disable-next-line no-await-in-loop
      await page.locator("#stop").tap();
    }
    if (shown.state === "ended") {
      break;
    }
    // oxlint-disable-next-line no-await-in-loop
    await page.waitForTimeout(pollMillis);
  }
  if (values["stop-at"] !== undefined && !hasStopped) {
    throw new Error(`No line had the words "${values["stop-at"]}"`);
  }
  if (values.zoom && zoomedOn === undefined) {
    throw new Error("No live picture came, so there was no zoom");
  }
  if (zoomedOn !== undefined) {
    console.log(`New pictures in the zoomed view: ${picturesWithZoom}`);
  }
} finally {
  await context.close();
  await browser.close();
  process.stdin.destroy();
}

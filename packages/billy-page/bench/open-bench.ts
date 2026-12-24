import { chromium } from "playwright-core";
import type { Browser, Frame, Page } from "playwright-core";

import { livePageEventName } from "../src/live-page.ts";
import type { LivePageEvent } from "../src/live-page.ts";
import type {
  PageAppearance,
  PageDrawing,
  PageProblem,
} from "../src/page-drawing.ts";
import { livePageDocument, pageBodyDocument } from "../src/render-page.ts";
import type { Outside } from "./outside.ts";
import { chromeServiceAddress, openOutside } from "./outside.ts";

export const benchSurfaces = ["live", "copy"] as const;

export type BenchSurface = (typeof benchSurfaces)[number];

export interface BenchOptions extends PageAppearance {
  readonly surface?: BenchSurface;
  readonly withoutNetworkBlock?: boolean;
}

export interface StoppedAttempt {
  readonly address: string;
  readonly rule: string;
}

export interface BenchReport {
  readonly reached: readonly string[];
  readonly stopped: readonly StoppedAttempt[];
  readonly navigations: readonly string[];
  readonly openedLinks: readonly string[];
  readonly problems: readonly PageProblem[];
}

export interface DrawnPage {
  readonly page: Page;
  readonly body: Frame;
  readonly picture: () => Promise<Buffer>;
  readonly tapEverything: () => Promise<void>;
  readonly report: () => Promise<BenchReport>;
  readonly close: () => Promise<void>;
}

export interface Bench {
  readonly draw: (
    drawing: PageDrawing | ((outside: Outside) => PageDrawing),
    options?: BenchOptions
  ) => Promise<DrawnPage>;
  readonly close: () => Promise<void>;
}

const phone = { width: 390, height: 844 };

const timeForLateRequestsMillis = 750;

const tapTimeoutMillis = 250;

const drawingTimeoutMillis = 10_000;

const isInsideThePage = (address: string) =>
  address.startsWith("about:") || address.startsWith("chrome-error:");

const documentsOf = { copy: pageBodyDocument, live: livePageDocument };

const watchPage = async (page: Page) => {
  const stopped = new Map<string, StoppedAttempt>();
  const openedLinks: string[] = [];
  const navigations: string[] = [];
  await page.exposeBinding(
    "benchStopped",
    (_, address: string, rule: string) => {
      stopped.set(`${rule} ${address}`, { address, rule });
    }
  );
  await page.exposeBinding("benchEvent", (_, event: LivePageEvent) => {
    if (event._tag === "OpenLink") {
      openedLinks.push(event.url);
    }
  });
  await page.addInitScript((eventName) => {
    const bench = globalThis as unknown as {
      benchStopped: (address: string, rule: string) => void;
      benchEvent: (event: unknown) => void;
    };
    document.addEventListener("securitypolicyviolation", (violation) =>
      bench.benchStopped(violation.blockedURI, violation.effectiveDirective)
    );
    window.addEventListener(eventName, (event) =>
      bench.benchEvent((event as CustomEvent).detail)
    );
  }, livePageEventName);
  const startWatchingNavigations = () => {
    page.on("framenavigated", (frame) => {
      if (!isInsideThePage(frame.url())) {
        navigations.push(frame.url());
      }
    });
    page.on("popup", (popup) => navigations.push(`new window ${popup.url()}`));
  };
  return { stopped, openedLinks, navigations, startWatchingNavigations };
};

const tapEach = async (body: Frame) => {
  const targets = await body
    .locator("a, area, math, button, input, summary, .tap")
    .all();
  for (const target of targets) {
    // oxlint-disable-next-line no-await-in-loop
    await Promise.allSettled([
      target.click({
        force: true,
        noWaitAfter: true,
        timeout: tapTimeoutMillis,
      }),
    ]);
  }
};

const problemsAtFullWidth = async (body: Frame) => {
  try {
    await body.waitForFunction(
      (width) => {
        const { clientWidth, dataset } = document.documentElement;
        return (
          window.innerWidth >= width &&
          dataset["drawnWidth"] === String(clientWidth)
        );
      },
      phone.width,
      { timeout: drawingTimeoutMillis }
    );
  } catch (error) {
    const found = await body.evaluate(
      () =>
        `${window.innerWidth} wide, drawn at ${document.documentElement.dataset["drawnWidth"]}`
    );
    throw new Error(`The page is not drawn at full width: ${found}`, {
      cause: error,
    });
  }
  return body.evaluate(() => document.documentElement.dataset["problems"]);
};

const drawOn = async (
  browser: Browser,
  makeDrawing: (outside: Outside) => PageDrawing,
  { surface = "live", withoutNetworkBlock = false, ...appearance }: BenchOptions
): Promise<DrawnPage> => {
  const outside = await openOutside();
  const context = await browser.newContext({
    bypassCSP: withoutNetworkBlock,
    hasTouch: true,
    proxy: { bypass: "<-loopback>", server: outside.proxyAddress },
    viewport: phone,
    ...(surface === "copy" ? { deviceScaleFactor: 2, isMobile: true } : {}),
  });
  const close = async () => {
    await context.close();
    await outside.close();
  };
  try {
    const page = await context.newPage();
    const watched = await watchPage(page);
    outside.servePage(documentsOf[surface](makeDrawing(outside), appearance));
    await page.goto(outside.pageAddress);
    watched.startWatchingNavigations();
    const body = page.frames().at(surface === "live" ? 1 : 0);
    if (body === undefined) {
      throw new Error("The page has no body frame");
    }
    const whenDrawn = problemsAtFullWidth(body);
    const problems: readonly PageProblem[] = JSON.parse(
      (await Promise.race([whenDrawn, outside.whenReached])) ?? "[]"
    );
    return {
      page,
      body,
      picture: () => page.screenshot({ fullPage: true }),
      tapEverything: () => tapEach(body),
      report: async () => {
        await page.waitForTimeout(timeForLateRequestsMillis);
        return {
          reached: outside.reached(),
          stopped: [...watched.stopped.values()],
          navigations: watched.navigations,
          openedLinks: watched.openedLinks,
          problems,
        };
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
};

export const openBench = async (): Promise<Bench> => {
  const browser = await chromium.launch({
    args: [`--autofill-server-url=${chromeServiceAddress}`],
    channel: "chrome",
  });
  const open = new Set<DrawnPage>();
  return {
    draw: async (drawing, options = {}) => {
      const drawn = await drawOn(
        browser,
        typeof drawing === "function" ? drawing : () => drawing,
        options
      );
      open.add(drawn);
      return {
        ...drawn,
        close: async () => {
          open.delete(drawn);
          await drawn.close();
        },
      };
    },
    close: async () => {
      await Promise.all([...open].map((drawn) => drawn.close()));
      await browser.close();
    },
  };
};

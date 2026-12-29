import { chromium, webkit } from "playwright-core";
import type { Browser, Frame, Page } from "playwright-core";

import {
  appPageEventOf,
  appPageListener,
  isLinkOfSources,
  showSourcesScript,
} from "../src/app-page.ts";
import { copyViewports, pdfPaper } from "../src/copy-page.ts";
import type { CopyForm } from "../src/copy-page.ts";
import { livePageEventName } from "../src/live-page.ts";
import type { LivePageEvent } from "../src/live-page.ts";
import type {
  PageAppearance,
  PageDrawing,
  PageProblem,
  PageSources,
  PageTable,
} from "../src/page-drawing.ts";
import type { PageUpdateState } from "../src/page-update.ts";
import { livePageDocument, pageCopyDocument } from "../src/render-page.ts";
import { telegramPageDocument } from "../src/telegram-page.ts";
import type { Outside } from "./outside.ts";
import { chromeServiceAddress, openOutside } from "./outside.ts";
import { telegramLaunchFields } from "./telegram-login.ts";

export const benchSurfaces = ["live", "copy", "telegram", "app"] as const;

export type BenchSurface = (typeof benchSurfaces)[number];

export const benchEngines = ["chrome", "webkit"] as const;

export type BenchEngine = (typeof benchEngines)[number];

export interface BenchOptions extends PageAppearance {
  readonly surface?: BenchSurface;
  readonly copyForm?: CopyForm;
  readonly withoutNetworkBlock?: boolean;
  readonly currentSources?: PageSources;
  readonly update?: PageUpdateState;
  readonly startUpdate?: () => PageUpdateState | undefined;
  readonly shareAnswer?: (request: unknown) => object;
  readonly askAnswer?: (request: unknown) => object;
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
  readonly print: () => Promise<Buffer>;
  readonly tables: () => Promise<readonly PageTable[]>;
  readonly tapEverything: () => Promise<void>;
  readonly report: () => Promise<BenchReport>;
  readonly close: () => Promise<void>;
}

export interface Bench {
  readonly draw: (
    drawing: PageDrawing | ((outside: Outside) => PageDrawing),
    options?: BenchOptions
  ) => Promise<DrawnPage>;
  readonly openTelegramPage: (address: string) => Promise<DrawnPage>;
  readonly close: () => Promise<void>;
}

const phone = { width: 390, height: 844 };

const timeForLateRequestsMillis = 750;

const tapTimeoutMillis = 250;

const drawingTimeoutMillis = 10_000;

const framePollMillis = 25;

const mostScreenGrowths = 16;

const isInsideThePage = (address: string) =>
  address.startsWith("about:") || address.startsWith("chrome-error:");

const framesAroundBody = {
  copy: 0,
  live: 1,
  telegram: 2,
  app: 1,
} as const satisfies Record<BenchSurface, number>;

const appearanceOfSurface = {
  copy: [],
  live: ["theme", "textScale"],
  telegram: ["theme"],
  app: ["theme", "textScale"],
} as const satisfies Record<BenchSurface, readonly (keyof PageAppearance)[]>;

export const unusableAppearance = (
  surface: BenchSurface,
  appearance: PageAppearance
): readonly (keyof PageAppearance)[] => {
  const usable: readonly (keyof PageAppearance)[] =
    appearanceOfSurface[surface];
  return (["theme", "textScale"] as const).filter(
    (option) => appearance[option] !== undefined && !usable.includes(option)
  );
};

const lastValuesPath = "/last-values";

const currentSourcePath = "/source";

const updatePath = "/update";

const sharePath = "/share";

const askPath = "/ask";

const sourceAskedIn = (request: string): string => JSON.parse(request).source;

const serveDrawing = (
  outside: Outside,
  drawing: PageDrawing,
  {
    surface = "live",
    copyForm = "picture",
    currentSources,
    shareAnswer,
    askAnswer,
    update,
    startUpdate,
    ...appearance
  }: BenchOptions
) => {
  if (surface === "telegram") {
    outside.servePage(
      telegramPageDocument({
        lastValuesPath,
        currentSourcePath,
        sharePath,
        askPath,
        updatePath,
      }),
      {
        [lastValuesPath]: () => ({
          version: 1,
          drawing,
          ...(update === undefined ? {} : { update }),
        }),
        [updatePath]: () => {
          const started = startUpdate?.();
          return started === undefined ? undefined : { update: started };
        },
        [currentSourcePath]: (request) => {
          const source = (currentSources ?? drawing.sources)[
            sourceAskedIn(request)
          ];
          return source === undefined ? undefined : { source };
        },
        [sharePath]: (request) => shareAnswer?.(JSON.parse(request)),
        [askPath]: (request) => askAnswer?.(JSON.parse(request)),
      }
    );
    return;
  }
  outside.servePage(
    surface === "copy"
      ? pageCopyDocument(drawing, copyForm)
      : livePageDocument(drawing, appearance)
  );
};

const addressOf = (
  { pageAddress }: Outside,
  { surface, theme = "light" }: BenchOptions
) =>
  surface === "telegram"
    ? `${pageAddress}#${telegramLaunchFields("", theme)}`
    : pageAddress;

const bodyFrameOf = async (page: Page, surface: BenchSurface) => {
  const depth = framesAroundBody[surface];
  const deadline = Date.now() + drawingTimeoutMillis;
  while (Date.now() < deadline) {
    const body = page.frames().at(depth);
    if (body !== undefined) {
      return body;
    }
    // oxlint-disable-next-line no-await-in-loop
    await page.waitForTimeout(framePollMillis);
  }
  throw new Error("The page has no body frame");
};

const watchPage = async (page: Page, surroundedByApp: boolean) => {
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
    if (!surroundedByApp && event._tag === "OpenLink") {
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

const appBinding = "benchAppMessage";

const surroundWithApp = async (
  page: Page,
  sources: PageSources,
  openedLinks: string[]
) => {
  const { promise: drawn, resolve: noteDrawn } = Promise.withResolvers<null>();
  await page.exposeBinding(appBinding, ({ frame }, message: string) => {
    const event = appPageEventOf(message);
    if (event?._tag === "PageDrawn" && frame === page.mainFrame()) {
      noteDrawn(null);
    }
    if (event?._tag === "OpenLink" && isLinkOfSources(sources, event.url)) {
      openedLinks.push(event.url);
    }
  });
  await page.addInitScript((binding) => {
    const surroundings = window as unknown as Record<
      string,
      (message: string) => void
    > & { ReactNativeWebView: { postMessage: (message: string) => void } };
    surroundings.ReactNativeWebView = {
      postMessage: (message) => surroundings[binding]?.(message),
    };
  }, appBinding);
  await page.addInitScript(appPageListener);
  return {
    showCurrent: async (current: PageSources) => {
      await drawn;
      await page.evaluate(showSourcesScript(current));
    },
  };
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

const problemsAtFullWidth = async (body: Frame, fullWidth: number) => {
  try {
    await body.waitForFunction(
      (width) => {
        const { clientWidth, dataset } = document.documentElement;
        return (
          window.innerWidth >= width &&
          dataset["drawnWidth"] === String(clientWidth)
        );
      },
      fullWidth,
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

const showAllOfBody = async (page: Page, body: Frame) => {
  const screen = page.viewportSize();
  if (screen === null) {
    throw new Error("The page has no screen size");
  }
  let { height } = screen;
  for (let growth = 0; growth < mostScreenGrowths; growth += 1) {
    // oxlint-disable-next-line no-await-in-loop
    const { shown, hidden } = await body.evaluate(() => ({
      shown: window.innerHeight,
      hidden: document.documentElement.scrollHeight - window.innerHeight,
    }));
    if (hidden <= 0) {
      return;
    }
    height += hidden;
    // oxlint-disable-next-line no-await-in-loop
    await page.setViewportSize({ ...screen, height });
    // oxlint-disable-next-line no-await-in-loop
    await body.waitForFunction(
      (grown) => window.innerHeight >= grown,
      shown + hidden,
      { timeout: drawingTimeoutMillis }
    );
  }
  throw new Error(
    "The page grows with the height of the screen, so one picture cannot show all of it. Draw it with --surface copy."
  );
};

const wholePagePicture = async (
  page: Page,
  body: Frame,
  surface: BenchSurface
) => {
  const screen = page.viewportSize();
  if (screen === null || framesAroundBody[surface] === 0) {
    return page.screenshot({ fullPage: true });
  }
  if (surface === "telegram") {
    await page.locator(".share").waitFor({ timeout: drawingTimeoutMillis });
  }
  try {
    await showAllOfBody(page, body);
    return await page.screenshot({ fullPage: true });
  } finally {
    await page.setViewportSize(screen);
  }
};

interface PageToOpen {
  readonly prepare: (outside: Outside) => {
    readonly address: string;
    readonly sources?: PageSources;
  };
  readonly ownHost?: string;
}

const openOn = async (
  browser: Browser,
  { prepare, ownHost }: PageToOpen,
  options: BenchOptions
): Promise<DrawnPage> => {
  const {
    surface = "live",
    copyForm = "picture",
    withoutNetworkBlock = false,
    currentSources,
  } = options;
  const unusable = unusableAppearance(surface, options);
  if (unusable.length > 0) {
    throw new Error(
      `The ${surface} surface cannot use ${unusable.join(" and ")}`
    );
  }
  const outside = await openOutside();
  const viewport = surface === "copy" ? copyViewports[copyForm] : phone;
  const context = await browser.newContext({
    bypassCSP: withoutNetworkBlock,
    hasTouch: true,
    proxy: {
      bypass: ["<-loopback>", ...(ownHost === undefined ? [] : [ownHost])].join(
        ","
      ),
      server: outside.proxyAddress,
    },
    viewport,
    ...(surface === "copy" ? { deviceScaleFactor: 2, isMobile: true } : {}),
  });
  const close = async () => {
    await context.close();
    await outside.close();
  };
  try {
    const page = await context.newPage();
    const watched = await watchPage(page, surface === "app");
    const { address, sources = {} } = prepare(outside);
    const app =
      surface === "app"
        ? await surroundWithApp(
            page,
            { ...sources, ...currentSources },
            watched.openedLinks
          )
        : undefined;
    await page.goto(address);
    watched.startWatchingNavigations();
    const body = await bodyFrameOf(page, surface);
    const whenDrawn = problemsAtFullWidth(body, viewport.width);
    const problems: readonly PageProblem[] = JSON.parse(
      (await Promise.race([whenDrawn, outside.whenReached])) ?? "[]"
    );
    if (currentSources !== undefined) {
      await app?.showCurrent(currentSources);
    }
    return {
      page,
      body,
      picture: () => wholePagePicture(page, body, surface),
      print: () => page.pdf(pdfPaper),
      tables: async () =>
        JSON.parse(
          (await body.evaluate(
            () => document.documentElement.dataset["tables"]
          )) ?? "[]"
        ),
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

const drawingToOpen = (
  drawing: Parameters<Bench["draw"]>[0],
  options: BenchOptions
): PageToOpen => ({
  prepare: (outside) => {
    const drawn = typeof drawing === "function" ? drawing(outside) : drawing;
    serveDrawing(outside, drawn, options);
    return { address: addressOf(outside, options), sources: drawn.sources };
  },
});

const launchers: Readonly<Record<BenchEngine, () => Promise<Browser>>> = {
  chrome: () =>
    chromium.launch({
      args: [`--autofill-server-url=${chromeServiceAddress}`],
      channel: "chrome",
    }),
  webkit: () => webkit.launch(),
};

export const openBench = async (
  engine: BenchEngine = "chrome"
): Promise<Bench> => {
  const browser = await launchers[engine]();
  const open = new Set<DrawnPage>();
  const opened = async (pageToOpen: PageToOpen, options: BenchOptions) => {
    const drawn = await openOn(browser, pageToOpen, options);
    open.add(drawn);
    return {
      ...drawn,
      close: async () => {
        open.delete(drawn);
        await drawn.close();
      },
    };
  };
  return {
    draw: (drawing, options = {}) =>
      opened(drawingToOpen(drawing, options), options),
    openTelegramPage: (address) =>
      opened(
        { prepare: () => ({ address }), ownHost: new URL(address).host },
        { surface: "telegram" }
      ),
    close: async () => {
      await Promise.all([...open].map((drawn) => drawn.close()));
      await browser.close();
    },
  };
};

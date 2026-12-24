import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";

export interface LocalBrowserRunOptions {
  readonly html: string;
  readonly viewport: {
    readonly width: number;
    readonly height: number;
    readonly deviceScaleFactor?: number;
    readonly isMobile?: boolean;
    readonly hasTouch?: boolean;
  };
  readonly waitForSelector: {
    readonly selector: string;
    readonly timeout: number;
  };
  readonly screenshotOptions?: {
    readonly type?: "jpeg" | "png";
    readonly fullPage?: boolean;
    readonly captureBeyondViewport?: boolean;
    readonly clip?: {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    };
  };
  readonly pdfOptions?: Parameters<Page["pdf"]>[0];
}

type PictureOptions = NonNullable<LocalBrowserRunOptions["screenshotOptions"]>;

type Answer = (
  page: Page,
  options: LocalBrowserRunOptions
) => Promise<Response>;

const pictureOf = (
  page: Page,
  { captureBeyondViewport, ...options }: PictureOptions = {}
) =>
  page.screenshot(
    captureBeyondViewport === true ? { ...options, fullPage: true } : options
  );

const fileAnswer = (bytes: Buffer, mediaType: string) =>
  new Response(new Uint8Array(bytes), {
    headers: { "Content-Type": mediaType },
  });

const actions = {
  snapshot: async (page, { screenshotOptions }) => {
    const screenshot = await pictureOf(page, screenshotOptions);
    return Response.json({
      success: true,
      result: {
        content: await page.content(),
        screenshot: screenshot.toString("base64"),
      },
    });
  },
  screenshot: async (page, { screenshotOptions }) =>
    fileAnswer(
      await pictureOf(page, screenshotOptions),
      `image/${screenshotOptions?.type ?? "png"}`
    ),
  pdf: async (page, { pdfOptions }) =>
    fileAnswer(await page.pdf(pdfOptions), "application/pdf"),
  content: async (page) =>
    Response.json({ success: true, result: await page.content() }),
} as const satisfies Record<string, Answer>;

export type LocalBrowserRunAction = keyof typeof actions;

export const isLocalBrowserRunAction = (
  action: string
): action is LocalBrowserRunAction => Object.hasOwn(actions, action);

const answerIn = async (
  browser: Browser,
  action: LocalBrowserRunAction,
  options: LocalBrowserRunOptions
) => {
  const { width, height, ...device } = options.viewport;
  const context = await browser.newContext({
    ...device,
    viewport: { width, height },
  });
  try {
    const page = await context.newPage();
    await page.setContent(options.html);
    const { selector, timeout } = options.waitForSelector;
    await page.waitForSelector(selector, { timeout, state: "attached" });
    return await actions[action](page, options);
  } finally {
    await context.close();
  }
};

export const localBrowserRun = () => {
  let launched: Promise<Browser> | undefined;
  return {
    quickAction: async (
      action: LocalBrowserRunAction,
      options: LocalBrowserRunOptions
    ) => {
      launched ??= chromium.launch({ channel: "chrome" });
      return await answerIn(await launched, action, options);
    },
    close: async () => {
      const browser = await launched;
      await browser?.close();
    },
  };
};

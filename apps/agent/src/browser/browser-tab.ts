import { Schema } from "effect";

import type { BrowserVisitor, LookOptions } from "./browser-engine.ts";
import { BrowserFailed } from "./browser-failed.ts";
import type { BrowserLook, ElementState } from "./browser-look.ts";
import type { BrowserStep } from "./browser-step.ts";
import type { CdpConnection } from "./cdp-connection.ts";
import { PageActivity } from "./page-activity.ts";
import { elementFailed, PageNodes } from "./page-nodes.ts";
import { pageTreeOf, snapshotStyles } from "./page-snapshot.ts";
import { readPageTree } from "./read-page-tree.ts";
import type { FoundElement } from "./read-page-tree.ts";

const screenshotQuality = 60;
const scrollPixels = 700;
const blankPage = "about:blank";

export const browserWindow = { width: 1366, height: 900 };

const startingChromeFailures: ReadonlySet<string> = new Set([
  "net::ERR_CERT_VERIFIER_CHANGED",
  "net::ERR_NETWORK_CHANGED",
]);

const TargetsSchema = Schema.Struct({
  targetInfos: Schema.Array(
    Schema.Struct({ targetId: Schema.String, type: Schema.String })
  ),
});
const TargetSchema = Schema.Struct({ targetId: Schema.String });
const SessionSchema = Schema.Struct({ sessionId: Schema.String });
const FrameTreeSchema = Schema.Struct({
  frameTree: Schema.Struct({ frame: Schema.Struct({ id: Schema.String }) }),
});
const NavigationSchema = Schema.Struct({
  errorText: Schema.optional(Schema.String),
});
const HistorySchema = Schema.Struct({
  currentIndex: Schema.Number,
  entries: Schema.Array(
    Schema.Struct({
      id: Schema.Number,
      url: Schema.String,
      title: Schema.String,
    })
  ),
});
const ScreenshotSchema = Schema.Struct({
  data: Schema.Uint8ArrayFromBase64,
});
const isUsable = (states: readonly ElementState[]) =>
  !states.includes("disabled");

export class BrowserTab {
  readonly #connection: CdpConnection;
  readonly #targetId: string;
  readonly #sessionId: string;
  readonly #activity: PageActivity;
  readonly #nodes = new PageNodes((method, params) =>
    this.#send(method, params)
  );
  readonly #errorPages = new Set<number>();
  #found: readonly FoundElement[] = [];

  private constructor(
    connection: CdpConnection,
    {
      targetId,
      sessionId,
      activity,
    }: {
      readonly targetId: string;
      readonly sessionId: string;
      readonly activity: PageActivity;
    }
  ) {
    this.#connection = connection;
    this.#targetId = targetId;
    this.#sessionId = sessionId;
    this.#activity = activity;
  }

  static async open(connection: CdpConnection) {
    const { targetInfos } = Schema.decodeUnknownSync(TargetsSchema)(
      await connection.send({ method: "Target.getTargets" })
    );
    const targetId =
      targetInfos.find(({ type }) => type === "page")?.targetId ??
      Schema.decodeUnknownSync(TargetSchema)(
        await connection.send({
          method: "Target.createTarget",
          params: { url: blankPage },
        })
      ).targetId;
    const { sessionId } = Schema.decodeUnknownSync(SessionSchema)(
      await connection.send({
        method: "Target.attachToTarget",
        params: { targetId, flatten: true },
      })
    );
    const { frameTree } = Schema.decodeUnknownSync(FrameTreeSchema)(
      await connection.send({ method: "Page.getFrameTree", sessionId })
    );
    const activity = new PageActivity(frameTree.frame.id);
    const tab = new BrowserTab(connection, { targetId, sessionId, activity });
    connection.listen((event) => {
      if (event.sessionId === sessionId) {
        activity.observe(event);
        tab.#answerDialog(event.method, event.params);
      }
    });
    await connection.send({
      method: "Browser.setDownloadBehavior",
      params: { behavior: "deny" },
    });
    await tab.#send("Page.enable");
    await tab.#send("Network.enable");
    await tab.#send("DOM.enable");
    return tab;
  }

  async present({ locale, timeZone }: BrowserVisitor) {
    await this.#send("Emulation.setLocaleOverride", { locale });
    await this.#send("Emulation.setTimezoneOverride", { timezoneId: timeZone });
    await this.#send("Network.setExtraHTTPHeaders", {
      headers: { "Accept-Language": locale },
    });
    await this.#send("Emulation.setDeviceMetricsOverride", {
      ...browserWindow,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }

  async look({ screenshot }: LookOptions): Promise<BrowserLook> {
    const { text, found } = readPageTree(
      pageTreeOf(
        await this.#send("DOMSnapshot.captureSnapshot", {
          computedStyles: snapshotStyles,
        })
      )
    );
    const { url, title } = await this.#currentPage();
    this.#found = found;
    const { status } = this.#activity;
    return {
      url,
      title,
      ...(status === undefined ? {} : { status }),
      text,
      elements: found.map(({ element }) => element),
      ...(screenshot ? { screenshot: await this.#screenshot() } : {}),
    };
  }

  async run(step: BrowserStep) {
    switch (step._tag) {
      case "Open": {
        await this.#open(step.url);
        break;
      }
      case "Click": {
        await this.#click(step.element);
        break;
      }
      case "Type": {
        await this.#type(step.element, step.text);
        break;
      }
      case "Choose": {
        await this.#choose(step.element, step.option);
        break;
      }
      case "Scroll": {
        await this.#scroll(step.direction);
        break;
      }
      case "Back": {
        await this.#back();
        break;
      }
      default: {
        step satisfies never;
      }
    }
    await this.#activity.settled();
    await this.#followNewWindow();
  }

  #send(method: string, params: Record<string, unknown> = {}) {
    return this.#connection.send({
      method,
      params,
      sessionId: this.#sessionId,
    });
  }

  async #answerDialog(method: string, params: unknown) {
    if (method !== "Page.javascriptDialogOpening") {
      return;
    }
    const leavesPage = Schema.is(
      Schema.Struct({ type: Schema.Literal("beforeunload") })
    )(params);
    try {
      await this.#send("Page.handleJavaScriptDialog", { accept: leavesPage });
    } catch (error) {
      console.warn("A dialog of a page was not answered", error);
    }
  }

  async #history() {
    return Schema.decodeUnknownSync(HistorySchema)(
      await this.#send("Page.getNavigationHistory")
    );
  }

  async #currentPage() {
    const { currentIndex, entries } = await this.#history();
    return entries[currentIndex] ?? { id: -1, url: blankPage, title: "" };
  }

  async #screenshot() {
    return Schema.decodeUnknownSync(ScreenshotSchema)(
      await this.#send("Page.captureScreenshot", {
        format: "jpeg",
        quality: screenshotQuality,
      })
    ).data;
  }

  async #open(url: string) {
    const failure = await this.#navigate(url);
    const lastFailure =
      failure !== undefined && startingChromeFailures.has(failure)
        ? await this.#navigate(url)
        : failure;
    if (lastFailure !== undefined) {
      throw new BrowserFailed({
        reason: "page_unreachable",
        detail: lastFailure,
      });
    }
  }

  async #navigate(url: string) {
    const before = await this.#currentPage();
    const { errorText } = Schema.decodeUnknownSync(NavigationSchema)(
      await this.#send("Page.navigate", { url })
    );
    if (errorText !== undefined) {
      await this.#activity.settled();
      const errorPage = await this.#currentPage();
      if (errorPage.id !== before.id) {
        this.#errorPages.add(errorPage.id);
      }
    }
    return errorText;
  }

  #usable(number: number) {
    const found = this.#found.find(({ element }) => element.number === number);
    if (found === undefined) {
      throw elementFailed(
        "element_not_found",
        `the last look has no element ${number}`
      );
    }
    if (!isUsable(found.element.states)) {
      throw elementFailed(
        "element_not_usable",
        `element ${number} is disabled`
      );
    }
    return found;
  }

  async #click(number: number) {
    const point = await this.#nodes.clickPointOf(
      number,
      this.#usable(number).backendNodeId
    );
    await this.#mouse("mouseMoved", point);
    await this.#mouse("mousePressed", point);
    await this.#mouse("mouseReleased", point);
  }

  #mouse(
    type: "mouseMoved" | "mousePressed" | "mouseReleased",
    point: { readonly x: number; readonly y: number }
  ) {
    return this.#send("Input.dispatchMouseEvent", {
      type,
      ...point,
      ...(type === "mouseMoved" ? {} : { button: "left", clickCount: 1 }),
    });
  }

  async #type(number: number, text: string) {
    const { backendNodeId, element } = this.#usable(number);
    if (element.kind !== "field") {
      throw elementFailed(
        "element_not_usable",
        `element ${number} is not a field`
      );
    }
    if (await this.#nodes.takesOnlyWholeValue(backendNodeId)) {
      await this.#nodes.setValue(backendNodeId, text);
      return;
    }
    await this.#send("DOM.focus", { backendNodeId });
    await this.#key("a", ["selectAll"]);
    await (text === ""
      ? this.#key("Backspace", ["deleteBackward"])
      : this.#send("Input.insertText", { text }));
  }

  async #key(key: string, commands: readonly string[]) {
    await this.#send("Input.dispatchKeyEvent", {
      type: "rawKeyDown",
      key,
      commands,
    });
    await this.#send("Input.dispatchKeyEvent", { type: "keyUp", key });
  }

  async #choose(number: number, option: string) {
    const { backendNodeId, element } = this.#usable(number);
    const chosen = element.options?.find(({ name }) => name === option);
    if (chosen === undefined || !isUsable(chosen.states)) {
      throw elementFailed(
        "element_not_usable",
        `element ${number} has no option with this name that can be chosen`
      );
    }
    await this.#nodes.chooseOption(backendNodeId, option);
  }

  #scroll(direction: "down" | "up") {
    return this.#send("Input.dispatchMouseEvent", {
      type: "mouseWheel",
      x: browserWindow.width / 2,
      y: browserWindow.height / 2,
      deltaX: 0,
      deltaY: direction === "down" ? scrollPixels : -scrollPixels,
    });
  }

  async #back() {
    const { currentIndex, entries } = await this.#history();
    const earlier = entries
      .slice(0, currentIndex)
      .findLast(
        ({ id, url }) => url !== blankPage && !this.#errorPages.has(id)
      );
    if (earlier === undefined) {
      throw new BrowserFailed({
        reason: "no_earlier_page",
        detail: "this is the first page",
      });
    }
    await this.#send("Page.navigateToHistoryEntry", { entryId: earlier.id });
  }

  async #followNewWindow() {
    const url = this.#activity.takeOpenedWindowUrl();
    if (url === undefined) {
      return;
    }
    await this.#closeOtherPages();
    if (/^https?:/u.test(url)) {
      await this.#open(url);
      await this.#activity.settled();
    }
  }

  async #closeOtherPages() {
    const { targetInfos } = Schema.decodeUnknownSync(TargetsSchema)(
      await this.#connection.send({ method: "Target.getTargets" })
    );
    await Promise.all(
      targetInfos
        .filter(
          ({ type, targetId }) => type === "page" && targetId !== this.#targetId
        )
        .map(({ targetId }) =>
          this.#connection.send({
            method: "Target.closeTarget",
            params: { targetId },
          })
        )
    );
  }
}

import { Schema } from "effect";

import type { BrowserVisitor, LookOptions } from "./browser-engine.ts";
import { BrowserFailed } from "./browser-failed.ts";
import { isEnabled } from "./browser-look.ts";
import type { BrowserLook, PagePicture } from "./browser-look.ts";
import { textWithoutControlKeys } from "./browser-step.ts";
import type { BrowserStep } from "./browser-step.ts";
import type { CdpConnection } from "./cdp-connection.ts";
import { ExcludedSiteGuard } from "./excluded-site-guard.ts";
import type { ExcludedSites } from "./excluded-sites.ts";
import { PageActivity } from "./page-activity.ts";
import { elementFailed, PageNodes } from "./page-nodes.ts";
import { pageTreeOf, snapshotStyles } from "./page-snapshot.ts";
import { attachToPage, blankPage, closeOtherPages } from "./page-target.ts";
import { readPageTree } from "./read-page-tree.ts";
import type { FoundElement } from "./read-page-tree.ts";
import { actsAlike, isSameElement } from "./same-element.ts";

const screenshotQuality = 60;
const scrollPixels = 700;

export const browserWindow = { width: 1366, height: 900 };

const startingChromeFailures: ReadonlySet<string> = new Set([
  "net::ERR_CERT_VERIFIER_CHANGED",
  "net::ERR_NETWORK_CHANGED",
]);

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

export class BrowserTab {
  readonly #connection: CdpConnection;
  readonly #targetId: string;
  readonly #sessionId: string;
  readonly #activity: PageActivity;
  readonly #guard: ExcludedSiteGuard;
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
      guard,
    }: {
      readonly targetId: string;
      readonly sessionId: string;
      readonly activity: PageActivity;
      readonly guard: ExcludedSiteGuard;
    }
  ) {
    this.#connection = connection;
    this.#targetId = targetId;
    this.#sessionId = sessionId;
    this.#activity = activity;
    this.#guard = guard;
  }

  static async open(connection: CdpConnection, excludedSites: ExcludedSites) {
    const { targetId, sessionId, mainFrameId } = await attachToPage(connection);
    const activity = new PageActivity(mainFrameId);
    const guard = await ExcludedSiteGuard.start(
      connection,
      excludedSites,
      mainFrameId
    );
    const tab = new BrowserTab(connection, {
      targetId,
      sessionId,
      activity,
      guard,
    });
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
    await connection.send({
      method: "Browser.grantPermissions",
      params: { permissions: [] },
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

  look(options: LookOptions) {
    return this.#guard.whileOnPermittedSites(() => this.#look(options));
  }

  picture() {
    return this.#guard.whileOnPermittedSites(() => this.#picture());
  }

  run(step: BrowserStep) {
    return this.#guard.whileOnPermittedSites(() => this.#run(step));
  }

  async #look({ screenshot }: LookOptions): Promise<BrowserLook> {
    const { text, parts, found } = await this.#readPage();
    const { url, title } = await this.#currentPage();
    this.#found = found;
    const { status } = this.#activity;
    return {
      url,
      title,
      ...(status === undefined ? {} : { status }),
      text,
      parts,
      elements: found.map(({ element }) => element),
      ...(screenshot ? { screenshot: await this.#screenshot() } : {}),
    };
  }

  async #picture(): Promise<PagePicture> {
    const screenshot = await this.#screenshot();
    const { url } = await this.#currentPage();
    return { url, screenshot };
  }

  async #run(step: BrowserStep) {
    try {
      await this.#act(step);
    } finally {
      this.#found = [];
      await this.#activity.settled();
    }
    await this.#followNewWindow();
  }

  async #act(step: BrowserStep) {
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
  }

  async #readPage() {
    return readPageTree(
      pageTreeOf(
        await this.#send("DOMSnapshot.captureSnapshot", {
          computedStyles: snapshotStyles,
        })
      )
    );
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

  async #usable(number: number) {
    const seen = this.#found.find(({ element }) => element.number === number);
    if (seen === undefined) {
      throw elementFailed(
        "element_not_found",
        "the last look has no element with this number"
      );
    }
    if (!isEnabled(seen.element.states)) {
      throw elementFailed("element_not_usable", "this element is disabled");
    }
    const page = await this.#readPage();
    const now = page.found.find(
      ({ backendNodeId }) => backendNodeId === seen.backendNodeId
    );
    if (now === undefined || !isSameElement(seen.element, now.element)) {
      throw elementFailed(
        "element_not_found",
        "this element changed after the last look"
      );
    }
    return now;
  }

  async #click(number: number) {
    await this.#clickOn(await this.#usable(number));
  }

  async #clickOn({ backendNodeId, element }: FoundElement) {
    const { point, hitNodeId } = await this.#nodes.clickPointOf(backendNodeId);
    const page = await this.#readPage();
    if (!page.isInside(hitNodeId, backendNodeId)) {
      throw elementFailed(
        "element_not_usable",
        "another part of the page covers this element, for example a dialog. Close that part first"
      );
    }
    const hit = page.elementHolding(hitNodeId);
    if (hit === null || !actsAlike(element, hit.element)) {
      throw elementFailed(
        "element_not_usable",
        "a click on this element reaches a different element"
      );
    }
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
    const field = await this.#usable(number);
    const { backendNodeId, element } = field;
    if (element.kind !== "field") {
      throw elementFailed("element_not_usable", "this element is not a field");
    }
    if (await this.#nodes.takesOnlyWholeValue(backendNodeId)) {
      await this.#nodes.setValue(backendNodeId, text);
      return;
    }
    if (!(await this.#nodes.takesFocus(backendNodeId))) {
      await this.#clickOn(field);
    }
    await this.#key("a", ["selectAll"]);
    await this.#key("Backspace", ["deleteBackward"]);
    await Promise.all(
      Array.from(textWithoutControlKeys(text), (character) =>
        this.#pressCharacter(character)
      )
    );
  }

  #pressCharacter(character: string) {
    return Promise.all([
      this.#send("Input.dispatchKeyEvent", {
        type: "keyDown",
        key: character,
        text: character,
      }),
      this.#send("Input.dispatchKeyEvent", { type: "keyUp", key: character }),
    ]);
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
    const { backendNodeId, element } = await this.#usable(number);
    const chosen = element.options?.find(({ name }) => name === option);
    if (chosen === undefined || !isEnabled(chosen.states)) {
      throw elementFailed(
        "element_not_usable",
        "this element has no option with this name that can be chosen"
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
    await closeOtherPages(this.#connection, this.#targetId);
    if (/^https?:/u.test(url)) {
      await this.#open(url);
      await this.#activity.settled();
    }
  }
}

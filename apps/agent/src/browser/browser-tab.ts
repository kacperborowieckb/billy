import { Schema } from "effect";

import type { BrowserVisitor, LookOptions } from "./browser-engine.ts";
import { BrowserFailed } from "./browser-failed.ts";
import { isEnabled } from "./browser-look.ts";
import type { BrowserLook } from "./browser-look.ts";
import type { BrowserStep } from "./browser-step.ts";
import type { CdpConnection } from "./cdp-connection.ts";
import { coveredDetailOf } from "./covered-element.ts";
import type { ExcludedSites } from "./excluded-sites.ts";
import { FormSender } from "./form-sender.ts";
import { PageActivity } from "./page-activity.ts";
import { browserWindow, PageInput } from "./page-input.ts";
import { elementFailed, PageNodes } from "./page-nodes.ts";
import { PageReader } from "./page-reader.ts";
import { pageScreenshotOf } from "./page-screenshot.ts";
import { attachToPage, closeOtherPages } from "./page-target.ts";
import type { FoundElement } from "./read-page-tree.ts";
import { RequestGuard } from "./request-guard.ts";
import { actsAlike, isSameElement } from "./same-element.ts";
import type { SendClick, ValueHold } from "./send-click.ts";
import { SocketGuard } from "./socket-guard.ts";
import { steadyPictureOf } from "./steady-picture.ts";
import { TabHistory } from "./tab-history.ts";

const startingChromeFailures: ReadonlySet<string> = new Set([
  "net::ERR_CERT_VERIFIER_CHANGED",
  "net::ERR_NETWORK_CHANGED",
]);

const hoverMillis = 100;

const NavigationSchema = Schema.Struct({
  errorText: Schema.optional(Schema.String),
});
export interface TabRules {
  readonly excludedSites: ExcludedSites;
  readonly canStopSending: boolean;
}

export class BrowserTab {
  readonly #connection: CdpConnection;
  readonly #targetId: string;
  readonly #sessionId: string;
  readonly #activity: PageActivity;
  readonly #guard: RequestGuard;
  readonly #sockets: SocketGuard | undefined;
  readonly #nodes = new PageNodes((method, params) =>
    this.#send(method, params)
  );
  readonly #input = new PageInput((method, params) =>
    this.#send(method, params)
  );
  readonly #reader: PageReader;
  readonly #history = new TabHistory((method, params) =>
    this.#send(method, params)
  );
  readonly #sender: FormSender;
  #found: readonly FoundElement[] = [];

  private constructor(
    connection: CdpConnection,
    {
      targetId,
      sessionId,
      activity,
      guard,
      sockets,
    }: {
      readonly targetId: string;
      readonly sessionId: string;
      readonly activity: PageActivity;
      readonly guard: RequestGuard;
      readonly sockets: SocketGuard | undefined;
    }
  ) {
    this.#connection = connection;
    this.#targetId = targetId;
    this.#sessionId = sessionId;
    this.#activity = activity;
    this.#guard = guard;
    this.#sockets = sockets;
    this.#reader = new PageReader(connection, sessionId);
    this.#sender = new FormSender({
      connection,
      guard,
      activity,
      input: this.#input,
      placeOf: (element) => this.#sendPlaceOf(element),
    });
  }

  static async open(
    connection: CdpConnection,
    { excludedSites, canStopSending }: TabRules
  ) {
    const { targetId, sessionId, mainFrameId } = await attachToPage(connection);
    const activity = new PageActivity(mainFrameId);
    const guard = await RequestGuard.start(
      connection,
      excludedSites,
      mainFrameId
    );
    const sockets = canStopSending
      ? await SocketGuard.start(connection, sessionId)
      : undefined;
    const tab = new BrowserTab(connection, {
      targetId,
      sessionId,
      activity,
      guard,
      sockets,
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
    return this.#guard.whileOnPermittedSites(() =>
      steadyPictureOf({
        page: () => this.#history.currentPage(),
        screenshot: () => this.#screenshot(),
      })
    );
  }

  run(step: BrowserStep) {
    return this.#guard.whileOnPermittedSites(() => this.#run(step));
  }

  holdValues(hold: ValueHold) {
    return this.#guard.whileOnPermittedSites(async () => {
      await this.#stopSending();
      this.#sender.holdValues(hold);
    });
  }

  send(click: SendClick) {
    return this.#guard.whileOnPermittedSites(async () => {
      try {
        return await this.#sender.sendOnce(click);
      } finally {
        this.#found = [];
      }
    });
  }

  async #sendPlaceOf(element: number) {
    const target = await this.#usable(element);
    if (target.formAddress !== undefined) {
      throw elementFailed(
        "element_not_usable",
        "this element opens a form and does not send it"
      );
    }
    return await this.#hoverOver(target);
  }

  async #look({ screenshot }: LookOptions): Promise<BrowserLook> {
    const { text, parts, settledText, asksHumanProof, found } =
      await this.#reader.read();
    const { url, title } = await this.#history.currentPage();
    this.#found = found;
    const { status } = this.#activity;
    const { stoppedSends } = this.#guard;
    return {
      url,
      title,
      ...(status === undefined ? {} : { status }),
      text,
      parts,
      settledText,
      ...(asksHumanProof ? { asksHumanProof } : {}),
      elements: found.map(({ element }) => element),
      ...(stoppedSends === undefined ? {} : { stoppedSends }),
      ...(screenshot ? { screenshot: await this.#screenshot() } : {}),
    };
  }

  async #run(step: BrowserStep) {
    this.#guard.startStep(step, this.#found);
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
        if (step.stopsSending === true) {
          await this.#stopSending();
        }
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
        await this.#input.scroll(step.direction);
        break;
      }
      case "Back": {
        await this.#history.back();
        break;
      }
      default: {
        step satisfies never;
      }
    }
  }

  async #stopSending() {
    if (this.#sockets === undefined) {
      throw new BrowserFailed({
        reason: "command_refused",
        detail: "this engine cannot stop a page from sending data",
      });
    }
    await Promise.all([this.#sockets.stopSending(), this.#guard.stopSending()]);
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
    const isAccepted = this.#sender.acceptsQuestion(params);
    try {
      await this.#send("Page.handleJavaScriptDialog", {
        accept: leavesPage || isAccepted,
      });
    } catch (error) {
      console.warn("A dialog of a page was not answered", error);
    }
  }

  #screenshot() {
    return pageScreenshotOf((method, params) => this.#send(method, params));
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
    const before = await this.#history.currentPage();
    const { errorText } = Schema.decodeUnknownSync(NavigationSchema)(
      await this.#send("Page.navigate", { url })
    );
    if (errorText !== undefined) {
      await this.#activity.settled();
      const errorPage = await this.#history.currentPage();
      if (errorPage.id !== before.id) {
        this.#history.markErrorPage(errorPage.id);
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
    const page = await this.#reader.readAgain();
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
    const found = await this.#usable(number);
    await (found.formAddress === undefined
      ? this.#clickOn(found)
      : this.#open(found.formAddress));
  }

  async #clickOn(found: FoundElement) {
    const { point, undoScroll } = await this.#hoverOver(found);
    await this.#input.press(point);
    await undoScroll();
  }

  async #hoverOver({ backendNodeId, element }: FoundElement) {
    const { point, undoScroll } = await this.#nodes.clickPointOf(backendNodeId);
    await this.#input.moveTo(point);
    await scheduler.wait(hoverMillis);
    const hitNodeId = await this.#nodes.nodeAt(point);
    const page = await this.#reader.readAgain();
    if (!page.isInside(hitNodeId, backendNodeId)) {
      throw elementFailed(
        "element_not_usable",
        coveredDetailOf(page.elementsCovering(hitNodeId, backendNodeId))
      );
    }
    const hit = page.elementHolding(hitNodeId);
    if (hit === null || !actsAlike(element, hit.element)) {
      throw elementFailed(
        "element_not_usable",
        "a click on this element reaches a different element"
      );
    }
    return { point, undoScroll };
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
    await this.#input.replaceText(text);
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

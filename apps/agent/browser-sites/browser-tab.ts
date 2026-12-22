import { Schema } from "effect";

import type { CdpConnection, CdpEvent } from "./cdp-connection.ts";
import type { LoadedPage } from "./site-report.ts";

const loadTimeoutMillis = 30_000;
const settleMillis = 8000;
const screenshotQuality = 40;

const ContextSchema = Schema.Struct({ browserContextId: Schema.String });
const TargetSchema = Schema.Struct({ targetId: Schema.String });
const SessionSchema = Schema.Struct({ sessionId: Schema.String });
const NavigationSchema = Schema.Struct({
  frameId: Schema.String,
  errorText: Schema.optional(Schema.String),
});
const ScreenshotSchema = Schema.Struct({ data: Schema.String });
const DocumentResponseSchema = Schema.Struct({
  type: Schema.Literal("Document"),
  frameId: Schema.String,
  response: Schema.Struct({ status: Schema.Number }),
});
const EvaluationSchema = Schema.Struct({
  result: Schema.Struct({ value: Schema.optional(Schema.Unknown) }),
  exceptionDetails: Schema.optional(Schema.Struct({ text: Schema.String })),
});
const PageTextSchema = Schema.Struct({
  title: Schema.String,
  text: Schema.String,
});

const isDocumentResponse = Schema.is(DocumentResponseSchema);

export interface VisitorSettings {
  readonly locale: string;
  readonly timeZone: string;
  readonly userAgent: string;
  readonly width: number;
  readonly height: number;
}

export class BrowserTab {
  readonly #connection: CdpConnection;
  readonly #sessionId: string;
  readonly #contextId: string;

  private constructor(
    connection: CdpConnection,
    ids: { readonly sessionId: string; readonly contextId: string }
  ) {
    this.#connection = connection;
    this.#sessionId = ids.sessionId;
    this.#contextId = ids.contextId;
  }

  static async open(
    connection: CdpConnection,
    visitor: VisitorSettings | undefined
  ) {
    const { browserContextId } = Schema.decodeUnknownSync(ContextSchema)(
      await connection.send({ method: "Target.createBrowserContext" })
    );
    await connection.send({
      method: "Browser.setDownloadBehavior",
      params: { behavior: "deny", browserContextId },
    });
    const { targetId } = Schema.decodeUnknownSync(TargetSchema)(
      await connection.send({
        method: "Target.createTarget",
        params: { url: "about:blank", browserContextId },
      })
    );
    const { sessionId } = Schema.decodeUnknownSync(SessionSchema)(
      await connection.send({
        method: "Target.attachToTarget",
        params: { targetId, flatten: true },
      })
    );
    const tab = new BrowserTab(connection, {
      sessionId,
      contextId: browserContextId,
    });
    await tab.send("Page.enable");
    await tab.send("Network.enable");
    if (visitor !== undefined) {
      await tab.#present(visitor);
    }
    return tab;
  }

  send(method: string, params: Record<string, unknown> = {}) {
    return this.#connection.send({
      method,
      params,
      sessionId: this.#sessionId,
    });
  }

  async evaluate(expression: string) {
    const { result, exceptionDetails } = Schema.decodeUnknownSync(
      EvaluationSchema
    )(
      await this.send("Runtime.evaluate", {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })
    );
    if (exceptionDetails !== undefined) {
      throw new Error(exceptionDetails.text);
    }
    return result.value;
  }

  async screenshot() {
    return Schema.decodeUnknownSync(ScreenshotSchema)(
      await this.send("Page.captureScreenshot", {
        format: "jpeg",
        quality: screenshotQuality,
      })
    ).data;
  }

  async load(url: string): Promise<LoadedPage> {
    const responses: CdpEvent["params"][] = [];
    const domReady = Promise.withResolvers<true>();
    const stopListening = this.#connection.listen((event) => {
      if (event.sessionId !== this.#sessionId) {
        return;
      }
      if (event.method === "Network.responseReceived") {
        responses.push(event.params);
      }
      if (event.method === "Page.domContentEventFired") {
        domReady.resolve(true);
      }
    });
    try {
      const { frameId, errorText } = Schema.decodeUnknownSync(NavigationSchema)(
        await this.send("Page.navigate", { url })
      );
      if (errorText !== undefined) {
        throw new Error(errorText);
      }
      await Promise.race([domReady.promise, scheduler.wait(loadTimeoutMillis)]);
      await scheduler.wait(settleMillis);
      const page = Schema.decodeUnknownSync(PageTextSchema)(
        await this.evaluate(
          "({ title: document.title, text: document.body?.innerText ?? '' })"
        )
      );
      const status = responses
        .filter(isDocumentResponse)
        .findLast((response) => response.frameId === frameId)?.response.status;
      return { ...page, status, screenshot: await this.screenshot() };
    } finally {
      stopListening();
    }
  }

  close() {
    return this.#connection.send({
      method: "Target.disposeBrowserContext",
      params: { browserContextId: this.#contextId },
    });
  }

  async #present({
    locale,
    timeZone,
    userAgent,
    width,
    height,
  }: VisitorSettings) {
    await this.send("Emulation.setLocaleOverride", { locale });
    await this.send("Emulation.setTimezoneOverride", { timezoneId: timeZone });
    await this.send("Emulation.setUserAgentOverride", {
      userAgent,
      acceptLanguage: locale,
    });
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  }
}

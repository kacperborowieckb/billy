import { Schema } from "effect";

import { BrowserFailed } from "./browser-failed.ts";
import type { BrowserStep } from "./browser-step.ts";
import type { CdpConnection, CdpEvent } from "./cdp-connection.ts";
import { isOnExcludedSite } from "./excluded-sites.ts";
import type { ExcludedSites } from "./excluded-sites.ts";
import { KeptRequests } from "./kept-requests.ts";
import type { FoundElement } from "./read-page-tree.ts";
import type { ValueHold } from "./send-click.ts";
import { fingerprintOf, leaksValue, onlyReads, SendGate } from "./send-gate.ts";
import type { GatedRequest } from "./send-gate.ts";

const isPausedRequest = Schema.is(
  Schema.Struct({
    requestId: Schema.String,
    request: Schema.Struct({
      url: Schema.String,
      method: Schema.String,
      postData: Schema.optional(Schema.String),
    }),
    frameId: Schema.String,
    resourceType: Schema.String,
  })
);

const urlPatternsOf = (site: string) =>
  ["//", ".", "@"].map((before) => ({ urlPattern: `*${before}${site}*` }));

const patternOfNoRequest = { urlPattern: "*//nothing.invalid/*" };

const patternOfEachRequest = { urlPattern: "*" };

interface OpenGate {
  readonly gate: SendGate;
  readonly beforeSend: () => Promise<void>;
}

const refusalOf = (requestId: string, errorReason: string) => ({
  method: "Fetch.failRequest",
  params: { requestId, errorReason },
});

const answerAtGate = async (
  requestId: string,
  request: GatedRequest,
  { gate, beforeSend }: OpenGate
) => {
  const answer = gate.answerTo(request);
  if (answer === "refuse") {
    return refusalOf(requestId, "Aborted");
  }
  if (answer === "send") {
    try {
      await beforeSend();
      gate.sends();
    } catch (error) {
      console.warn("A send was stopped before it left", error);
      return refusalOf(requestId, "Aborted");
    }
  }
  return { method: "Fetch.continueRequest", params: { requestId } };
};

export class RequestGuard {
  readonly #connection: CdpConnection;
  readonly #sites: ExcludedSites;
  readonly #mainFrameId: string;
  #refusedUrl: string | undefined;
  #stopsSending = false;
  #stoppedSends = 0;
  readonly #kept = new KeptRequests();
  #hold: ValueHold | undefined;
  #openGate: OpenGate | undefined;
  readonly #sentEarlier = new Set<string>();
  #turn: Promise<void> = Promise.resolve();

  private constructor(
    connection: CdpConnection,
    sites: ExcludedSites,
    mainFrameId: string
  ) {
    this.#connection = connection;
    this.#sites = sites;
    this.#mainFrameId = mainFrameId;
  }

  static async start(
    connection: CdpConnection,
    sites: ExcludedSites,
    mainFrameId: string
  ) {
    const guard = new RequestGuard(connection, sites, mainFrameId);
    connection.listen((event) => guard.#observe(event));
    await guard.#pause([patternOfNoRequest, ...sites.flatMap(urlPatternsOf)]);
    return guard;
  }

  get stoppedSends() {
    return this.#stopsSending ? this.#stoppedSends : undefined;
  }

  async stopSending() {
    this.#stopsSending = true;
    await this.#pause([patternOfEachRequest]);
  }

  startStep(step: BrowserStep, found: readonly FoundElement[]) {
    if (this.#hold === undefined) {
      this.#kept.startStep(step, found);
    }
  }

  holdValues(hold: ValueHold) {
    this.#hold = hold;
    for (const fingerprint of this.#openGate?.gate.asked ?? []) {
      this.#sentEarlier.add(fingerprint);
    }
    this.#openGate = undefined;
  }

  openGate(hold: ValueHold, beforeSend: () => Promise<void>) {
    const gate = new SendGate(
      hold,
      new Set([
        ...this.#sentEarlier,
        ...this.#kept.refusedAtSend(hold.submitWasLastClick === true),
      ])
    );
    this.#openGate = { gate, beforeSend };
    return gate;
  }

  closeGate() {
    this.#openGate = undefined;
  }

  async whileOnPermittedSites<Value>(work: () => Promise<Value>) {
    try {
      const value = await work();
      this.#failWhenRefused();
      return value;
    } catch (error) {
      this.#failWhenRefused();
      throw error;
    }
  }

  #pause(patterns: readonly { readonly urlPattern: string }[]) {
    return this.#connection.send({
      method: "Fetch.enable",
      params: { patterns },
    });
  }

  #failWhenRefused() {
    if (this.#refusedUrl !== undefined) {
      throw new BrowserFailed({
        reason: "excluded_site",
        detail: "this Instance does not automate the site",
        url: this.#refusedUrl,
      });
    }
  }

  async #answerTo(requestId: string, request: GatedRequest) {
    if (isOnExcludedSite(request.url, this.#sites)) {
      return refusalOf(requestId, "BlockedByClient");
    }
    if (this.#hold !== undefined && leaksValue(request, this.#hold)) {
      return refusalOf(requestId, "BlockedByClient");
    }
    if (this.#openGate !== undefined) {
      return await answerAtGate(requestId, request, this.#openGate);
    }
    if (this.#stopsSending && !onlyReads(request)) {
      this.#stoppedSends += 1;
      if (this.#hold === undefined) {
        this.#kept.stopped(fingerprintOf(request));
      }
      return refusalOf(requestId, "Aborted");
    }
    return { method: "Fetch.continueRequest", params: { requestId } };
  }

  #inTurn(work: () => Promise<void>) {
    const turn = this.#turn.then(work);
    this.#turn = turn;
    return turn;
  }

  async #observe({ method, sessionId, params }: CdpEvent) {
    if (
      method !== "Fetch.requestPaused" ||
      sessionId !== undefined ||
      !isPausedRequest(params)
    ) {
      return;
    }
    const { requestId, request, frameId, resourceType } = params;
    if (
      isOnExcludedSite(request.url, this.#sites) &&
      resourceType === "Document" &&
      frameId === this.#mainFrameId
    ) {
      this.#refusedUrl ??= request.url;
    }
    const answer = async () => {
      try {
        await this.#connection.send(
          await this.#answerTo(requestId, {
            ...request,
            resourceType,
            isMainDocument:
              resourceType === "Document" && frameId === this.#mainFrameId,
          })
        );
      } catch (error) {
        console.warn("A paused request of a page was not answered", error);
      }
    };
    await (this.#openGate === undefined ? answer() : this.#inTurn(answer));
  }
}

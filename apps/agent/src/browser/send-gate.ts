import type { ValueHold } from "./send-click.ts";

export interface GatedRequest {
  readonly url: string;
  readonly method: string;
  readonly postData?: string | undefined;
  readonly resourceType: string;
  readonly isMainDocument: boolean;
}

const readingMethods: ReadonlySet<string> = new Set(["GET", "HEAD"]);

export const onlyReads = ({ method }: Pick<GatedRequest, "method">) =>
  readingMethods.has(method);

const partsOfPage: ReadonlySet<string> = new Set([
  "Script",
  "Stylesheet",
  "Font",
]);

const shortestValue = 4;

export const signsOf = (text: string) =>
  text.toLowerCase().replaceAll(/[^\p{Letter}\p{Number}]+/gu, "");

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text.replaceAll("+", " "));
  } catch {
    return text;
  }
};

const isWebAddress = (url: string) => /^https?:/iu.test(url);

const siteOf = (host: string) =>
  host
    .toLowerCase()
    .replace(/:\d+$/u, "")
    .replace(/^www\./u, "");

export const isAtHost = (url: string, host: string) => {
  const site = siteOf(host);
  const asked = URL.parse(url)?.hostname.toLowerCase();
  return asked === site || asked?.endsWith(`.${site}`) === true;
};

export const leaksValue = (
  { url, resourceType }: GatedRequest,
  { host, values }: ValueHold
) => {
  if (!isWebAddress(url) || isAtHost(url, host)) {
    return false;
  }
  const signs = signsOf(decoded(url));
  return (
    !partsOfPage.has(resourceType) ||
    values.some((value) => {
      const held = signsOf(value);
      return held.length >= shortestValue && signs.includes(held);
    })
  );
};

export const fingerprintOf = ({ method, url, postData = "" }: GatedRequest) =>
  JSON.stringify([method, url, postData]);

export type GateAnswer = "pass" | "send" | "refuse";

export class SendGate {
  readonly #hold: ValueHold;
  readonly #kept: ReadonlySet<string>;
  readonly #asked = new Set<string>();
  #hasSent = false;

  constructor(hold: ValueHold, keptRequests: ReadonlySet<string>) {
    this.#hold = hold;
    this.#kept = keptRequests;
  }

  get asked(): ReadonlySet<string> {
    return this.#asked;
  }

  get hasSent() {
    return this.#hasSent;
  }

  sends() {
    this.#hasSent = true;
  }

  answerTo(request: GatedRequest): GateAnswer {
    if (request.method === "OPTIONS") {
      return isAtHost(request.url, this.#hold.host) ? "pass" : "refuse";
    }
    const isSend =
      !onlyReads(request) || (request.isMainDocument && this.#asked.size === 0);
    const fingerprint = fingerprintOf(request);
    if (!isSend && !this.#asked.has(fingerprint)) {
      return "pass";
    }
    if (
      this.#kept.has(fingerprint) ||
      this.#asked.has(fingerprint) ||
      !isAtHost(request.url, this.#hold.host)
    ) {
      return "refuse";
    }
    this.#asked.add(fingerprint);
    return "send";
  }
}

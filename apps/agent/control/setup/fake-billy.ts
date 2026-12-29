import type { Claim } from "../../src/edge/operator-contract.ts";
import type { FakeBot } from "./fake-telegram.ts";

export interface FakeBillyBehavior {
  readonly requestsBeforeAddressWorks?: number;
  readonly isTapped?: boolean;
  readonly hasOwner?: boolean;
  readonly firstMessage?: "sent" | "failed" | "waiting";
  readonly requestsBeforeNewVersion?: number;
  readonly isNewVersionBroken?: boolean;
  readonly chrome?:
    | "cut"
    | "failed"
    | "not-found"
    | "not-found-first"
    | "ready";
}

export const createFakeBilly = ({
  url,
  botOf,
  behavior: {
    requestsBeforeAddressWorks = 2,
    isTapped = true,
    hasOwner = false,
    firstMessage = "sent",
    requestsBeforeNewVersion = 2,
    isNewVersionBroken = false,
    chrome = "ready",
  },
}: {
  readonly url: string;
  readonly botOf: (token: string) => FakeBot | undefined;
  readonly behavior: FakeBillyBehavior;
}) => {
  const secrets: Record<string, string> = {};
  const commits: string[] = [];
  let requestsWithOldVersion = 0;
  let requests = 0;
  let claim: Claim = {
    state: hasOwner ? "owned_without_claim" : "no_link",
  };

  const claimed: Claim = {
    state: "claimed",
    ownerId: "owner-1",
    firstMessage:
      firstMessage === "failed"
        ? { state: "failed", failure: null }
        : { state: firstMessage },
  };

  const answerClaim = (method: string) => {
    if (method === "POST") {
      const expiresAt = "2027-01-02T00:00:00.000Z";
      claim = { state: "waiting", expiresAt };
      return Response.json({ link: "https://t.me/bot?start=claim", expiresAt });
    }
    const shown = claim;
    if (claim.state === "waiting" && isTapped) {
      claim = claimed;
    }
    return Response.json(shown);
  };

  const answerWebhook = async (request: Request) => {
    const bot = botOf(secrets["TELEGRAM_BOT_TOKEN"] ?? "");
    if (bot === undefined) {
      return new Response(null, { status: 502 });
    }
    const { replaceOtherAddress } = (await request.json()) as {
      readonly replaceOtherAddress: boolean;
    };
    const isOwn = bot.webhookUrl === "" || bot.webhookUrl.startsWith(url);
    if (!isOwn && !replaceOtherAddress) {
      return Response.json({
        webhook: "other-address",
        address: new URL(bot.webhookUrl).origin,
      });
    }
    bot.webhookUrl = `${url}/telegram/webhook`;
    return Response.json({ webhook: "set", botUsername: bot.username });
  };

  let isChromeCut = chrome === "cut";
  let isChromeNotFoundYet = chrome === "not-found-first";

  const answerChrome = () => {
    if (isChromeCut) {
      isChromeCut = false;
      throw new TypeError("The connection was cut.");
    }
    if (isChromeNotFoundYet || chrome === "not-found") {
      isChromeNotFoundYet = false;
      return new Response(null, { status: 404 });
    }
    return chrome === "failed"
      ? Response.json(
          { error: "Chrome could not be installed" },
          { status: 502 }
        )
      : Response.json({ chrome: "ready" });
  };

  const answers: Readonly<
    Record<string, (request: Request) => Promise<Response> | Response>
  > = {
    "/operator/running-version": () => {
      if (commits.length > 1 && requestsWithOldVersion > 0) {
        requestsWithOldVersion -= 1;
        return Response.json({ commit: commits.at(-2) || null });
      }
      return Response.json({ commit: commits.at(-1) || null });
    },
    "/operator/telegram-webhook/set": answerWebhook,
    "/operator/chrome/prepare": answerChrome,
    "/operator/claim": ({ method }) => answerClaim(method),
  };

  return {
    url,
    secrets,
    deploy: (commit: string, newSecrets: Record<string, string>) => {
      Object.assign(secrets, newSecrets);
      commits.push(commit);
      requestsWithOldVersion = requestsBeforeNewVersion;
    },
    claimState: () => claim.state,
    fetch: async (request: Request) => {
      requests += 1;
      if (requests <= requestsBeforeAddressWorks) {
        return new Response(null, { status: 404 });
      }
      if (isNewVersionBroken && commits.length > 1) {
        return new Response(null, { status: 500 });
      }
      if (
        request.headers.get("Authorization") !==
        `Bearer ${secrets["OPERATOR_TOKEN"]}`
      ) {
        return new Response(null, { status: 401 });
      }
      const answer = answers[new URL(request.url).pathname];
      return answer === undefined
        ? new Response(null, { status: 404 })
        : await answer(request);
    },
  };
};

export type FakeBilly = ReturnType<typeof createFakeBilly>;

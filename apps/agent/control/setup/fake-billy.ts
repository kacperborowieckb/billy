import type { Claim } from "../../src/edge/operator-contract.ts";
import type { FakeBot } from "./fake-telegram.ts";

export interface FakeBillyBehavior {
  readonly requestsBeforeAddressWorks?: number;
  readonly isTapped?: boolean;
  readonly hasOwner?: boolean;
  readonly firstMessage?: "sent" | "failed" | "waiting";
}

export const createFakeBilly = ({
  url,
  secrets,
  botOf,
  behavior: {
    requestsBeforeAddressWorks = 2,
    isTapped = true,
    hasOwner = false,
    firstMessage = "sent",
  },
}: {
  readonly url: string;
  readonly secrets: Record<string, string>;
  readonly botOf: (token: string) => FakeBot | undefined;
  readonly behavior: FakeBillyBehavior;
}) => {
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

  const answers: Readonly<
    Record<string, (request: Request) => Promise<Response> | Response>
  > = {
    "/operator/running-version": () => Response.json({ commit: null }),
    "/operator/telegram-webhook/set": answerWebhook,
    "/operator/claim": ({ method }) => answerClaim(method),
  };

  return {
    url,
    secrets,
    claimState: () => claim.state,
    fetch: async (request: Request) => {
      requests += 1;
      if (requests <= requestsBeforeAddressWorks) {
        return new Response(null, { status: 404 });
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

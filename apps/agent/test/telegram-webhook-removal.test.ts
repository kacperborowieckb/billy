import { createExecutionContext, env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { edge } from "../src/edge/edge.ts";

const instanceOrigin = "https://billy-agent.fake-operator.workers.dev";

const telegram = {
  webhookAddress: "",
  answers: true,
  calls: [] as string[],
};

beforeEach(() => {
  telegram.webhookAddress = `${instanceOrigin}/telegram/webhook`;
  telegram.answers = true;
  telegram.calls = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const { pathname } = new URL(new Request(input, init).url);
    const method = pathname.split("/").at(-1) ?? "";
    telegram.calls.push(method);
    if (!telegram.answers) {
      return Promise.resolve(Response.json({ ok: false }, { status: 401 }));
    }
    return Promise.resolve(
      Response.json({
        ok: true,
        result:
          method === "getWebhookInfo" ? { url: telegram.webhookAddress } : true,
      })
    );
  });
});

const removeWebhook = async (
  token: string = env.OPERATOR_TOKEN,
  origin = instanceOrigin
) => {
  const response = await edge.fetch(
    new Request(`${origin}/operator/telegram-webhook/remove`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }),
    env,
    createExecutionContext()
  );
  return { status: response.status, body: await response.text() };
};

describe("the Operator route that removes the Telegram webhook", () => {
  it("removes the webhook that points to this Instance", async () => {
    expect(await removeWebhook()).toEqual({
      status: 200,
      body: JSON.stringify({ webhook: "removed" }),
    });
    expect(telegram.calls).toEqual(["getWebhookInfo", "deleteWebhook"]);
  });

  it("removes a webhook on the public address when the request comes on a different one", async () => {
    telegram.webhookAddress = `${env.EDGE_PUBLIC_URL}/telegram/webhook`;

    expect(await removeWebhook()).toMatchObject({
      body: JSON.stringify({ webhook: "removed" }),
    });
  });

  it.each([
    ["", "not-set"],
    ["https://billy-2-agent.fake-operator.workers.dev/x", "other-address"],
  ])(
    "leaves a bot with the webhook '%s' as it is: %s",
    async (address, webhook) => {
      telegram.webhookAddress = address;

      expect(await removeWebhook()).toEqual({
        status: 200,
        body: JSON.stringify({ webhook }),
      });
      expect(telegram.calls).toEqual(["getWebhookInfo"]);
    }
  );

  it("answers 502 when Telegram refuses, with no bot token in the answer", async () => {
    telegram.answers = false;

    const { status, body } = await removeWebhook();

    expect(status).toBe(502);
    expect(body).not.toContain(env.TELEGRAM_BOT_TOKEN);
  });

  it("asks Telegram nothing without the Operator token", async () => {
    expect(await removeWebhook("wrong-token")).toEqual({
      status: 401,
      body: "",
    });
    expect(telegram.calls).toEqual([]);
  });
});

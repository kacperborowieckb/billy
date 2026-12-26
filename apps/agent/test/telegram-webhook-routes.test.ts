import { createExecutionContext, env } from "cloudflare:test";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { edge } from "../src/edge/edge.ts";

const instanceOrigin = "https://billy-agent.fake-operator.workers.dev";

const telegram = {
  webhookAddress: "",
  answers: true,
  calls: [] as string[],
  settings: [] as unknown[],
};

const resultOf = (method: string) => {
  if (method === "getWebhookInfo") {
    return { url: telegram.webhookAddress };
  }
  return method === "getMe" ? { username: "fake_billy_bot" } : true;
};

beforeEach(() => {
  telegram.webhookAddress = `${instanceOrigin}/telegram/webhook`;
  telegram.answers = true;
  telegram.calls = [];
  telegram.settings = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const request = new Request(input, init);
    const { pathname } = new URL(request.url);
    const method = pathname.split("/").at(-1) ?? "";
    telegram.calls.push(method);
    if (!telegram.answers) {
      return Response.json({ ok: false }, { status: 401 });
    }
    if (method === "setWebhook") {
      telegram.settings.push(await request.json());
    }
    return Response.json({ ok: true, result: resultOf(method) });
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

const otherAddress = "https://billy-2-agent.fake-operator.workers.dev";

const setWebhook = async (
  body: unknown,
  token: string = env.OPERATOR_TOKEN
) => {
  const response = await edge.fetch(
    new Request(`${instanceOrigin}/operator/telegram-webhook/set`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    }),
    env,
    createExecutionContext()
  );
  return { status: response.status, body: await response.text() };
};

describe("the Operator route that sets the Telegram webhook", () => {
  const isSet = {
    status: 200,
    body: JSON.stringify({ webhook: "set", botUsername: "fake_billy_bot" }),
  };
  const setting = {
    url: `${env.EDGE_PUBLIC_URL}/telegram/webhook`,
    secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query"],
  };

  it.each(["", `${instanceOrigin}/telegram/webhook`])(
    "points the bot to the public address when its webhook is '%s'",
    async (address) => {
      telegram.webhookAddress = address;

      expect(await setWebhook({ replaceOtherAddress: false })).toEqual(isSet);
      expect(telegram.settings).toEqual([setting]);
    }
  );

  it("takes a bot from a different address only when the Operator said so", async () => {
    telegram.webhookAddress = `${otherAddress}/telegram/webhook`;

    expect(await setWebhook({ replaceOtherAddress: false })).toEqual({
      status: 200,
      body: JSON.stringify({ webhook: "other-address", address: otherAddress }),
    });
    expect(telegram.settings).toEqual([]);

    expect(await setWebhook({ replaceOtherAddress: true })).toEqual(isSet);
    expect(telegram.settings).toEqual([setting]);
  });

  it("answers 502 when Telegram refuses, with no secret in the answer", async () => {
    telegram.answers = false;

    const { status, body } = await setWebhook({ replaceOtherAddress: false });

    expect(status).toBe(502);
    expect(body).not.toContain(env.TELEGRAM_BOT_TOKEN);
    expect(body).not.toContain(env.TELEGRAM_WEBHOOK_SECRET);
  });

  it("asks Telegram nothing without the Operator token or with an unknown body", async () => {
    expect(
      await setWebhook({ replaceOtherAddress: true }, "wrong-token")
    ).toEqual({ status: 401, body: "" });
    expect(await setWebhook({})).toMatchObject({ status: 400 });
    expect(telegram.calls).toEqual([]);
  });
});

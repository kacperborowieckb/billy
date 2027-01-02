import { env } from "cloudflare:test";
import { vi } from "vitest";

import type {
  AddInviteResponse,
  InviteList,
} from "../src/edge/operator-contract.ts";
import { fakeTelegram } from "./fakes.ts";
import {
  pressUpdate,
  sendToEdge,
  telegramWebhook,
} from "./telegram-requests.ts";

export const operatorRequest = (
  path: string,
  {
    token = env.OPERATOR_TOKEN,
    ...init
  }: {
    readonly method?: string;
    readonly body?: string;
    readonly token?: string;
  } = {}
) =>
  sendToEdge(
    new Request(`https://agent.test${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
    })
  );

const namesTheBot = () =>
  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const request = new Request(input, init);
    return request.url.endsWith("/getMe")
      ? Promise.resolve(
          Response.json({ ok: true, result: { username: "billy_test_bot" } })
        )
      : fakeTelegram.fetch(request);
  });

export const ownerWhoJoined = async (userId: number) => {
  namesTheBot();
  const added = await operatorRequest("/operator/invites", {
    method: "POST",
    body: JSON.stringify({ friendLabel: "Robin", inviterName: "Alex" }),
  });
  const { link } = await added.json<AddInviteResponse>();
  const code = new URL(link).searchParams.get("start") ?? "";
  await telegramWebhook(
    pressUpdate({ fromUserId: userId, data: `join:${code}`, messageId: 9001 })
  );
  return await vi.waitFor(async () => {
    const listed = await operatorRequest("/operator/invites");
    const { invites } = await listed.json<InviteList>();
    const joined = invites.find(({ ownerId }) => ownerId !== null);
    if (typeof joined?.ownerId !== "string") {
      throw new TypeError("The friend did not join");
    }
    return joined.ownerId;
  });
};

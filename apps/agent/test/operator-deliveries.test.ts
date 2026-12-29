import { env } from "cloudflare:test";
import { Schema } from "effect";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DeliveryOfOwnerMessageSchema } from "../src/edge/operator-contract.ts";
import { holdModel, fakeTelegram, resetFakes } from "./fakes.ts";
import {
  addOwner,
  sendToEdge,
  telegramWebhook,
  textUpdate,
} from "./telegram-requests.ts";

const deliveryRequest = (
  query: Record<string, string>,
  token: string | null = env.OPERATOR_TOKEN
) =>
  sendToEdge(
    new Request(
      `https://agent.test/operator/deliveries?${new URLSearchParams(query)}`,
      { headers: token === null ? {} : { Authorization: `Bearer ${token}` } }
    )
  );

const deliveryOf = async (ownerId: string, messageId: number) => {
  const response = await deliveryRequest({
    ownerId,
    message: String(messageId),
  });
  expect(response.status).toBe(200);
  return Schema.decodeUnknownSync(DeliveryOfOwnerMessageSchema)(
    await response.json()
  );
};

beforeEach(() => {
  resetFakes();
});

describe("Operator reads the Delivery of an Owner message", () => {
  it("answers pending while the Turn runs, then names the Channel message that the Turn sent", async () => {
    const ownerId = await addOwner(910_001);
    const releaseModel = holdModel();

    await telegramWebhook(
      textUpdate({ fromUserId: 910_001, text: "hello agent", messageId: 41 })
    );

    expect(await deliveryOf(ownerId, 41)).toEqual({
      outcome: "pending",
      channelMessageIds: [],
    });
    releaseModel();
    await vi.waitFor(async () => {
      const settled = await deliveryOf(ownerId, 41);
      expect(settled.outcome).toBe("replied");
    });
    const sentMessageId = 9000 + fakeTelegram.sent.length;
    const delivery = await deliveryOf(ownerId, 41);
    expect(delivery).toEqual({
      outcome: "replied",
      channelMessageIds: [String(sentMessageId)],
    });
  });

  it("refuses a wrong token, an unknown Owner, and a message that the Owner never sent", async () => {
    const ownerId = await addOwner(910_003);

    const wrongToken = await deliveryRequest(
      { ownerId, message: "1" },
      "wrong-token"
    );
    const unknownOwner = await deliveryRequest({
      ownerId: crypto.randomUUID(),
      message: "1",
    });
    const unknownMessage = await deliveryRequest({ ownerId, message: "999" });
    const noQuery = await deliveryRequest({});

    expect(wrongToken.status).toBe(401);
    expect(unknownOwner.status).toBe(404);
    expect(unknownMessage.status).toBe(404);
    expect(noQuery.status).toBe(400);
  });
});

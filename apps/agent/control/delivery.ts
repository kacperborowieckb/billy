import { Data, Duration, Effect, Schema } from "effect";

import { DeliveryOfOwnerMessageSchema } from "../src/edge/operator-contract.ts";
import type { DeliveryOfOwnerMessage } from "../src/edge/operator-contract.ts";
import { DeliveryNotSettled } from "./delivery-not-settled.ts";
import { operatorGet } from "./operator-request.ts";

const pollInterval = "100 millis";

export class DeliveryNotRead extends Data.TaggedError("DeliveryNotRead")<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not give the Delivery (${this.status}): ${this.detail}`;
  }
}

const readDelivery = Effect.fnUntraced(function* readDelivery({
  workerUrl,
  token,
  ownerId,
  messageId,
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly messageId: number;
}) {
  const response = yield* operatorGet({
    workerUrl,
    path: "/operator/deliveries",
    token,
    query: { ownerId, message: String(messageId) },
  });
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 200) {
    return yield* new DeliveryNotRead({
      status: response.status,
      detail: body,
    });
  }
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(DeliveryOfOwnerMessageSchema)
  )(body);
});

export const settledDelivery = Effect.fnUntraced(function* settledDelivery({
  timeout,
  ...message
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly messageId: number;
  readonly timeout: Duration.Input;
}) {
  const deadline = Duration.toMillis(timeout);
  let waitedMillis = 0;
  for (;;) {
    const delivery: DeliveryOfOwnerMessage = yield* readDelivery(message);
    if (delivery.outcome !== "pending") {
      return delivery;
    }
    if (waitedMillis >= deadline) {
      return yield* new DeliveryNotSettled({
        messageId: message.messageId,
        waited: timeout,
      });
    }
    yield* Effect.sleep(pollInterval);
    waitedMillis += Duration.toMillis(pollInterval);
  }
});

export const partitionByDelivery = <Message extends { messageId?: number }>(
  arrived: readonly Message[],
  channelMessageIds: readonly string[]
) => ({
  delivered: arrived.filter(
    ({ messageId }) =>
      messageId !== undefined && channelMessageIds.includes(String(messageId))
  ),
  unprompted: arrived.filter(
    ({ messageId }) =>
      messageId === undefined || !channelMessageIds.includes(String(messageId))
  ),
});

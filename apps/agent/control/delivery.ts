import type { Duration } from "effect";
import { Data, Effect, Schema } from "effect";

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

const pollUntilSettled = Effect.fnUntraced(function* pollUntilSettled(
  message: Parameters<typeof readDelivery>[0]
) {
  for (;;) {
    const delivery: DeliveryOfOwnerMessage = yield* readDelivery(message);
    if (delivery.outcome !== "pending") {
      return delivery;
    }
    yield* Effect.sleep(pollInterval);
  }
});

export const settledDelivery = ({
  timeout,
  ...message
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly messageId: number;
  readonly timeout: Duration.Input;
}) =>
  pollUntilSettled(message).pipe(
    Effect.timeoutOrElse({
      duration: timeout,
      orElse: () =>
        Effect.fail(
          new DeliveryNotSettled({
            messageId: message.messageId,
            waited: timeout,
          })
        ),
    })
  );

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

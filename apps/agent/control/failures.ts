import { Data, Effect, Schema } from "effect";

import { ListFailedTurnsResponseSchema } from "../src/edge/operator-contract.ts";
import type {
  FailedTurn,
  ListFailedTurnsResponse,
} from "../src/edge/operator-contract.ts";
import { operatorGet } from "./operator-request.ts";

export class FailuresNotRead extends Data.TaggedError("FailuresNotRead")<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not give the failed Turns (${this.status}): ${this.detail}`;
  }
}

export const readFailures = Effect.fnUntraced(function* readFailures({
  workerUrl,
  token,
  ownerId,
  since,
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly since: string | undefined;
}) {
  const response = yield* operatorGet({
    workerUrl,
    path: "/operator/failures",
    token,
    query: { ownerId, ...(since === undefined ? {} : { since }) },
  });
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 200) {
    return yield* new FailuresNotRead({
      status: response.status,
      detail: body,
    });
  }
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(ListFailedTurnsResponseSchema)
  )(body);
});

const renderFailure = ({
  recordedAt,
  eventId,
  turnKind,
  failureKind,
  httpStatus,
  modelId,
  reason,
  traceIds,
}: FailedTurn) =>
  [
    `${recordedAt}  Event ${eventId}`,
    `  Turn kind: ${turnKind ?? "unknown"}, failure kind: ${failureKind ?? "unknown"}, HTTP status: ${httpStatus ?? "none"}, model: ${modelId ?? "none"}`,
    `  Reason: ${reason}`,
    `  Trace ids: ${traceIds.length === 0 ? "none" : traceIds.join(", ")}`,
  ].join("\n");

export const renderFailures = ({
  failures,
  truncated,
}: ListFailedTurnsResponse) => {
  if (failures.length === 0) {
    return "No failed Turns.";
  }
  return [
    ...failures.map(renderFailure),
    ...(truncated
      ? [
          `These are the newest ${failures.length} failed Turns. Older ones are not shown.`,
        ]
      : [`Failed Turns: ${failures.length}`]),
  ].join("\n");
};

import { Data, Effect, Schema } from "effect";

import { WakeReasonsOfDaySchema } from "../src/wake-reason/wake-reasons-of-day-schema.ts";
import type { WakeReasonsOfDay } from "../src/wake-reason/wake-reasons-of-day-schema.ts";
import { operatorGet } from "./operator-request.ts";

export class WakeReasonsNotRead extends Data.TaggedError("WakeReasonsNotRead")<{
  readonly status: number;
  readonly detail: string;
}> {
  override get message() {
    return `The Worker did not give the wake reasons (${this.status}): ${this.detail}`;
  }
}

export const readWakeReasons = Effect.fnUntraced(function* readWakeReasons({
  workerUrl,
  token,
  ownerId,
  day,
}: {
  readonly workerUrl: string;
  readonly token: string;
  readonly ownerId: string;
  readonly day: string;
}) {
  const response = yield* operatorGet({
    workerUrl,
    path: "/operator/wake-reasons",
    token,
    query: { ownerId, day },
  });
  const body = yield* Effect.promise(() => response.text());
  if (response.status !== 200) {
    return yield* new WakeReasonsNotRead({
      status: response.status,
      detail: body,
    });
  }
  return Schema.decodeUnknownSync(
    Schema.fromJsonString(WakeReasonsOfDaySchema)
  )(body);
});

export const renderWakeReasons = ({
  day,
  timeZone,
  reasons,
}: WakeReasonsOfDay) =>
  [
    `Wake reasons of ${day} (${timeZone}): ${reasons.length}`,
    ...reasons.map(
      ({ wokeAt, subjectKind, subjectId, reason, eventId }) =>
        `  ${wokeAt} ${subjectKind} ${subjectId}: ${reason} (wake ${eventId})`
    ),
  ].join("\n");

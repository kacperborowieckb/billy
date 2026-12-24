import { eq } from "drizzle-orm";
import { Effect, Option, Schema } from "effect";

import { SpokenChangeSchema } from "../receipt/spoken-change.ts";
import type { AgentStorage } from "./agent-storage.ts";
import type { RanLabel } from "./redacted-label.ts";
import { turnTargetLabels } from "./turn-progress-schema.ts";

const SpokenJsonSchema = Schema.fromJsonString(SpokenChangeSchema);
const encodeSpoken = Schema.encodeSync(SpokenJsonSchema);
const decodeSpoken = Schema.decodeUnknownOption(SpokenJsonSchema);

export const targetLabelsIn = (
  database: AgentStorage["Service"]["database"]
) => {
  const keepTargetLabel = (
    eventId: string,
    toolCallId: string,
    { ran, spoken }: RanLabel
  ) =>
    database
      .insert(turnTargetLabels)
      .values({
        eventId,
        toolCallId,
        label: ran,
        spoken: spoken === undefined ? null : encodeSpoken(spoken),
      })
      .onConflictDoNothing()
      .pipe(Effect.asVoid, Effect.orDie);

  const targetLabelsFor = (eventId: string) =>
    database
      .select({
        toolCallId: turnTargetLabels.toolCallId,
        label: turnTargetLabels.label,
        spoken: turnTargetLabels.spoken,
      })
      .from(turnTargetLabels)
      .where(eq(turnTargetLabels.eventId, eventId))
      .pipe(
        Effect.map(
          (rows) =>
            new Map(
              rows.map(({ toolCallId, label, spoken }): [string, RanLabel] => [
                toolCallId,
                {
                  ran: label,
                  spoken: Option.getOrUndefined(decodeSpoken(spoken)),
                },
              ])
            )
        ),
        Effect.orDie
      );

  return { keepTargetLabel, targetLabelsFor };
};

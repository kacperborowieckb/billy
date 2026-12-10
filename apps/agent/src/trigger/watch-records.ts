import { Effect } from "effect";

import type { LabelledRecord } from "../approval/deciding-values.ts";
import type { Triggers } from "./triggers.ts";

export const watchRecordsOf = (triggers: Triggers["Service"]) =>
  triggers.listEveryWatch.pipe(
    Effect.map((stored): readonly LabelledRecord[] =>
      stored.map(({ triggerId, label }) => ({
        recordId: triggerId,
        labels: [label],
      }))
    )
  );

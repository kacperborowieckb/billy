import { Effect } from "effect";

import type { LabelledRecord } from "../approval/deciding-values.ts";
import type { Routines } from "./routines.ts";

export const routineRecordsOf = (routines: Routines["Service"]) =>
  routines.list.pipe(
    Effect.map((stored): readonly LabelledRecord[] =>
      stored.map(({ routineId, name }) => ({
        recordId: routineId,
        labels: [name],
      }))
    )
  );

import { Effect } from "effect";

import type { LabelledRecord } from "../approval/deciding-values.ts";
import { titleLineOf } from "../receipt/target-label.ts";
import type { WorkLog } from "./work-log.ts";

export const workLogRecordsOf = (workLog: WorkLog["Service"]) =>
  workLog.texts.pipe(
    Effect.map((stored): readonly LabelledRecord[] =>
      stored.map(({ entryId, text }) => ({
        recordId: entryId,
        labels: text === null ? [] : [titleLineOf(text)],
      }))
    )
  );

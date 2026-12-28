import { Effect } from "effect";

import type { LabelledRecord } from "../approval/deciding-values.ts";
import { titleLineOf } from "../receipt/target-label.ts";
import type { ScheduleAction } from "./schedule-action.ts";
import type { Schedules } from "./schedules.ts";

const labelsOfAction = (action: ScheduleAction): readonly string[] => {
  switch (action._tag) {
    case "SendText": {
      return [titleLineOf(action.text)];
    }
    case "RunPrompt": {
      return [titleLineOf(action.prompt)];
    }
    case "CheckIn":
    case "Coach":
    case "FirstLook":
    case "NightReview":
    case "PlannedJob":
    case "QuietLook":
    case "RunStoredScript": {
      return [];
    }
    default: {
      return action satisfies never;
    }
  }
};

export const scheduleRecordsOf = (schedules: Schedules["Service"]) =>
  schedules.listActive.pipe(
    Effect.map((active): readonly LabelledRecord[] =>
      active.map(({ scheduleId, action }) => ({
        recordId: scheduleId,
        labels: labelsOfAction(action),
      }))
    )
  );

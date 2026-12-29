import { DateTime } from "effect";

import { noteForModel } from "../goal-plan/listed-plan.ts";
import { localTimeOf } from "../time/local-time.ts";
import type { PlannedJobState } from "./planned-job-values.ts";
import type { PlannedJob } from "./planned-job.ts";

const stateWords = {
  open: "waits for its time",
  started: "started its job",
  missed: "did not run, because its time was in a pause or another job ran",
  replaced: "replaced by a newer Planned Job",
  stopped: "stopped by the Owner",
  closed: "removed, because the goal or its permission changed",
} as const satisfies Record<PlannedJobState, string>;

export const listedJobOf = (
  {
    plannedJobId,
    task,
    reason,
    kind,
    dueAt,
    state,
    trust,
    findingIds,
  }: PlannedJob,
  timeZone: DateTime.TimeZone
) => {
  const shown = (text: string) => noteForModel(trust.trustLevel, text);
  return {
    plannedJobId,
    task: shown(task),
    reason: shown(reason),
    help: kind,
    due: localTimeOf(DateTime.makeUnsafe(dueAt), timeZone),
    state: stateWords[state],
    ...(findingIds.length === 0 ? {} : { findingIds: [...findingIds] }),
  };
};

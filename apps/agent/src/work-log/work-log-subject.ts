import { Option } from "effect";

import { factsOfSchedule } from "../run-tools/facts-of-run.ts";
import type { Schedule } from "../schedule/schedule.ts";
import type { WorkLogSubject } from "./work-log-values.ts";

export const workLogSubjectOfSchedule = (
  schedule: Option.Option<Schedule>
): WorkLogSubject | undefined =>
  schedule.pipe(
    Option.filter((stored) => factsOfSchedule(stored).hasWorkLog === true),
    Option.map(({ scheduleId }): WorkLogSubject => ({
      kind: "schedule",
      id: scheduleId,
    })),
    Option.getOrUndefined
  );

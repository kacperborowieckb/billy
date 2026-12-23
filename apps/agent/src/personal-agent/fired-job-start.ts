import { Effect, Option } from "effect";

import { BackgroundJobs } from "../background-job/background-jobs.ts";
import { handOverRefusalMessages } from "../background-job/hand-over-tool.ts";
import { jobIdOfTurnEventId } from "../background-job/job-turn-event-id.ts";
import { startJob } from "../background-job/start-job.ts";
import type { JobRequest } from "../background-job/start-job.ts";
import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import type { Schedule } from "../schedule/schedule.ts";
import { Schedules } from "../schedule/schedules.ts";
import { trustOfFire, wakeDataOfFire } from "../trigger/fire-data.ts";
import { triggerAlertText } from "../trigger/trigger-text.ts";
import type { StoredFire, StoredTrigger } from "../trigger/triggers.ts";
import { trustOfOwnerWords } from "../work-log/work-log-entry.ts";
import { staySilent } from "./delivery.ts";
import type { InboxEvent } from "./inbox.ts";

export const jobRequestOfSchedule = Effect.fnUntraced(
  function* jobRequestOfSchedule(schedule: Schedule, startEventId: string) {
    return {
      subject: { origin: "schedule", schedule },
      startEventId,
      askedInEventId: yield* (yield* Schedules).sourceEventIdOf(
        schedule.scheduleId
      ),
      data: { forwards: [], fileIds: [] },
      trust: trustOfOwnerWords,
      recordIds: [],
    } satisfies JobRequest;
  }
);

export const jobRequestOfTrigger = (
  trigger: StoredTrigger,
  fire: StoredFire,
  startEventId: string
): JobRequest => ({
  subject: { origin: "trigger", trigger },
  startEventId,
  askedInEventId: trigger.sourceEventId,
  data: {
    forwards: [],
    fileIds: [],
    alertText: triggerAlertText(trigger),
    wakeData: [wakeDataOfFire(trigger, fire)],
  },
  trust: trustOfFire(trigger, fire),
  recordIds: fire.recordIds,
});

export const handOverOf = Effect.fnUntraced(function* handOverOf(
  request: JobRequest,
  behavior: BehaviorConfig
) {
  const context =
    yield* Effect.context<Effect.Services<ReturnType<typeof startJob>>>();
  return startJob(request, behavior).pipe(
    Effect.as(Option.none<string>()),
    Effect.catchTag("JobRefused", ({ reason }) =>
      Effect.succeed(Option.some(handOverRefusalMessages[reason]))
    ),
    Effect.provideContext(context)
  );
});

export const goesToWaitingJob = Effect.fnUntraced(function* goesToWaitingJob(
  { triggerId, sourceEventId }: StoredTrigger,
  { firedAt }: StoredFire
) {
  const { waits } = yield* BackgroundJobs;
  return yield* waits.takesFire({
    triggerId,
    offeredByJobId: jobIdOfTurnEventId(sourceEventId),
    firedAt,
  });
});

export const endsWithStartedJob = Effect.fnUntraced(
  function* endsWithStartedJob(event: InboxEvent) {
    const jobs = yield* BackgroundJobs;
    const started = yield* jobs.ofStartEvent(event.eventId);
    if (Option.isNone(started)) {
      return false;
    }
    if (started.value.status === "running") {
      yield* jobs.beginOnce(started.value.jobId);
    }
    yield* staySilent(event);
    return true;
  }
);

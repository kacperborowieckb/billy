import { eq } from "drizzle-orm";
import { Effect, Option } from "effect";

import { backgroundJobs } from "../background-job/background-job-schema.ts";
import { jobIdOfTurnEventId } from "../background-job/job-turn-event-id.ts";
import { AgentStorage } from "../personal-agent/agent-storage.ts";
import { inboxEvents } from "../personal-agent/storage-schema.ts";
import { Schedules } from "../schedule/schedules.ts";
import {
  starterOfJob,
  starterOfScheduleAction,
  starterOfTurn,
} from "./run-starter.ts";
import type { RunStarter } from "./run-starter.ts";

const starterOfJobTurn = Effect.fnUntraced(function* starterOfJobTurn(
  eventId: string
) {
  const { database } = yield* AgentStorage;
  const [job] = yield* database
    .select({ origin: backgroundJobs.origin })
    .from(backgroundJobs)
    .where(eq(backgroundJobs.jobId, jobIdOfTurnEventId(eventId)));
  return job === undefined ? "owner" : starterOfJob[job.origin];
});

const starterOfSchedule = Effect.fnUntraced(function* starterOfSchedule(
  scheduleId: string
) {
  const schedule = yield* (yield* Schedules).byId(scheduleId);
  return Option.match(schedule, {
    onNone: (): RunStarter => "billy",
    onSome: ({ action }): RunStarter => starterOfScheduleAction[action._tag],
  });
});

export const starterOfEvent = Effect.fnUntraced(function* starterOfEvent(
  eventId: string
): Effect.fn.Return<RunStarter, unknown, AgentStorage | Schedules> {
  const { database } = yield* AgentStorage;
  const [event] = yield* database
    .select({ kind: inboxEvents.kind, scheduleId: inboxEvents.scheduleId })
    .from(inboxEvents)
    .where(eq(inboxEvents.eventId, eventId));
  if (event === undefined) {
    return yield* starterOfJobTurn(eventId);
  }
  if (event.kind === "TriggerFired") {
    return starterOfTurn.trigger;
  }
  return event.scheduleId === null
    ? "owner"
    : yield* starterOfSchedule(event.scheduleId);
});

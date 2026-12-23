import { DateTime, Effect, Option, Schema } from "effect";

import type { BehaviorConfig } from "../behavior/behavior-config.ts";
import { effectInputSchema } from "../model-gateway/agent-tool.ts";
import { outcomeTool } from "../model-gateway/outcome-tool.ts";
import type { Schedules } from "../schedule/schedules.ts";
import {
  instantOfLocalDueTime,
  LocalDueTimeSchema,
} from "../time/local-due-time.ts";
import { triggerToolName } from "../trigger/trigger-values.ts";
import type { Triggers } from "../trigger/triggers.ts";
import { liveStateOf } from "../trigger/watch-listing.ts";
import { NotepadOf } from "./job-notepad.ts";

export const waitUntilToolName = "wait_until";

export const WaitUntilInputOf = (maxNotepadCharacters: number) =>
  Schema.Struct({
    notepad: NotepadOf(maxNotepadCharacters),
    until: LocalDueTimeSchema.pipe(
      Schema.annotate({
        description:
          "When the job goes on, as local time of the Owner, YYYY-MM-DDTHH:mm. With a watchId it is the latest time.",
      })
    ),
    watchId: Schema.optionalKey(
      Schema.String.pipe(
        Schema.annotate({
          description: `The id of an active watch, from ${triggerToolName} with op list. The job goes on when the watch finds a match, or at until.`,
        })
      )
    ),
  });

export type WaitUntilInput = ReturnType<typeof WaitUntilInputOf>["Type"];

export const noRealTimeRefusal =
  "until is not a real local time. Give a later time as YYYY-MM-DDTHH:mm.";

export const pastTimeRefusal =
  "until is in the past. Give a later time, or go on now.";

export const noTimeZoneRefusal =
  "The time zone of the Owner is not known, so this job cannot wait. Go on now, or finish with what you have.";

export const noActiveWatchRefusal = `No active watch has this watchId. Get the ids with ${triggerToolName} and op list, or wait for a time only.`;

export const noRoomForWaitRefusal = (limit: number) =>
  `${limit} Schedules of yours and waiting jobs are active already, and that is the most. Go on now, or finish with what you have.`;

export const waitNotCheckedRefusal =
  "Code could not check this wait. Go on now, or finish with what you have.";

export interface WaitUntilServices {
  readonly behavior: Pick<
    BehaviorConfig,
    "jobNotepadMaxCharacters" | "maxActiveAgentSchedules"
  >;
  readonly schedules: Pick<Schedules["Service"], "requireRoomForAgentSchedule">;
  readonly triggers: Pick<Triggers["Service"], "byId">;
  readonly ownerTimeZone: Effect.Effect<
    Option.Option<DateTime.TimeZone.Named>,
    unknown
  >;
}

const timeRefusalOf = Effect.fnUntraced(function* timeRefusalOf(
  { ownerTimeZone }: WaitUntilServices,
  until: string
) {
  const timeZone = yield* ownerTimeZone;
  if (Option.isNone(timeZone)) {
    return Option.some(noTimeZoneRefusal);
  }
  const instant = instantOfLocalDueTime(until, timeZone.value);
  if (Option.isNone(instant)) {
    return Option.some(noRealTimeRefusal);
  }
  return DateTime.isGreaterThan(instant.value, yield* DateTime.now)
    ? Option.none<string>()
    : Option.some(pastTimeRefusal);
});

const watchRefusalOf = Effect.fnUntraced(function* watchRefusalOf(
  { triggers }: WaitUntilServices,
  watchId: string | undefined
) {
  if (watchId === undefined) {
    return Option.none<string>();
  }
  const trigger = yield* triggers.byId(watchId);
  return Option.isSome(trigger) &&
    (yield* liveStateOf(trigger.value)) === "active"
    ? Option.none<string>()
    : Option.some(noActiveWatchRefusal);
});

const roomRefusalOf = ({ schedules, behavior }: WaitUntilServices) =>
  schedules.requireRoomForAgentSchedule(behavior.maxActiveAgentSchedules).pipe(
    Effect.as(Option.none<string>()),
    Effect.catchTag("ActiveAgentScheduleLimitReached", ({ limit }) =>
      Effect.succeed(Option.some(noRoomForWaitRefusal(limit)))
    )
  );

const refusalOfWait = Effect.fnUntraced(
  function* refusalOfWait(
    services: WaitUntilServices,
    { until, watchId }: WaitUntilInput
  ) {
    const refusals = [
      timeRefusalOf(services, until),
      watchRefusalOf(services, watchId),
      roomRefusalOf(services),
    ];
    for (const check of refusals) {
      const refusal = yield* check;
      if (Option.isSome(refusal)) {
        return refusal;
      }
    }
    return Option.none<string>();
  },
  Effect.catchCause((cause) =>
    Effect.logError("A Wait of a job was not checked", cause).pipe(
      Effect.as(Option.some(waitNotCheckedRefusal))
    )
  )
);

export const waitUntilTool = (services: WaitUntilServices) =>
  outcomeTool({
    description:
      "End this step and wait, when the job can go on only later: at a time, or when a watch finds a match. The job goes on by itself with this notepad, also after days. Use it when the goal needs what happens later. Calls of this step that wait for the Owner's tap are sent now.",
    inputSchema: effectInputSchema(
      WaitUntilInputOf(services.behavior.jobNotepadMaxCharacters)
    ),
    refusalOf: (input) => refusalOfWait(services, input),
  });

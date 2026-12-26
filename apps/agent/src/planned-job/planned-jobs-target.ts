import { DateTime, Effect, Option } from "effect";

import type { GoalJobKind } from "../goal-lesson/goal-lesson-values.ts";
import type { GoalPlan } from "../goal-plan/goal-plan.ts";
import type { GoalPlans } from "../goal-plan/goal-plans.ts";
import { openJobKindsOf } from "../goal-work/choose-goal-job.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import type { GoalHelps } from "../quiet-look/goal-helps.ts";
import { instantOfLocalDueTime } from "../time/local-due-time.ts";
import type { WebSearch } from "../web-search/web-search.ts";
import type { WorkLog } from "../work-log/work-log.ts";
import type { PlannedJob } from "./planned-job.ts";
import type { PlannedJobsCall } from "./planned-jobs-input.ts";
import type { PlannedJobs } from "./planned-jobs.ts";
import { planningBarOf } from "./planning-gate.ts";
import type { PlanningBar } from "./planning-gate.ts";
import { isFinding } from "./planning-request.ts";

export const unknownGoalMessage =
  "No Goal Plan has this id. Call goal_plan with op list for the ids. Nothing changed.";

export const noPlannedJobMessage =
  "This goal has no open Planned Job. Call planned_jobs with op list. Nothing changed.";

export const notALaterTimeMessage =
  "The due time must be a real local time later than now. Nothing changed.";

export const noTimeZoneMessage =
  "The time zone of the Owner is not known, so a job cannot get a time. Ask the Owner for it. Nothing changed.";

export const unknownFindingMessage =
  "The Work Log of this goal has no finding with one of these ids. Nothing changed.";

const webSearchOffMessage =
  "Web search is off here, so Billy cannot do research for a goal. Tell the Owner. Nothing changed.";

const kindStoppedMessage =
  "Billy does not start this kind of help for the goal, because the Owner stopped it or did not use it. Tell the Owner. Nothing changed.";

const barMessages = {
  goal_not_active:
    "The goal is paused or ended, so it gets no Planned Job. The Owner can continue it first. Nothing changed.",
  waits_for_first_brief:
    "Billy started this Goal Plan in the night, and no morning message has shown it yet. It gets a Planned Job only after that. Nothing changed.",
  notes_not_trusted:
    "The notes of this Goal Plan came from outside text, so it gets no Planned Job. The Owner can give the plan in their own words first. Nothing changed.",
  no_web_search:
    "The Owner has not allowed a web search for this goal, so Billy starts no work for it alone. When the Owner allows it, call goal_plan with op change and webSearch allowed. Nothing changed.",
  help_stopped: kindStoppedMessage,
} as const satisfies Record<PlanningBar, string>;

export interface PlannedJobsTargetServices {
  readonly goalPlans: GoalPlans["Service"];
  readonly goalHelps: Pick<GoalHelps["Service"], "all">;
  readonly plannedJobs: PlannedJobs["Service"];
  readonly workLog: Pick<WorkLog["Service"], "byIds" | "recordIdsReadIn">;
  readonly ownerTimeZone: NoteToolServices["ownerTimeZone"];
  readonly webSearch: Pick<WebSearch["Service"], "isOn">;
}

export interface WorkToPlan {
  readonly task: string;
  readonly reason: string;
  readonly kind: GoalJobKind;
  readonly dueAt: string;
  readonly privateWords: readonly string[];
  readonly findingIds: readonly string[];
}

export type PlannedJobsTarget =
  | { readonly op: "list" }
  | {
      readonly op: "plan" | "change";
      readonly plan: GoalPlan;
      readonly earlier: PlannedJob | undefined;
      readonly work: WorkToPlan;
      readonly timeZone: DateTime.TimeZone;
    }
  | {
      readonly op: "stop";
      readonly plan: GoalPlan;
      readonly open: PlannedJob;
    };

const failed = (message: string) => Effect.fail(new ToolFailed({ message }));

const orFail = <Value>(found: Option.Option<Value>, message: string) =>
  Option.match(found, {
    onNone: () => failed(message),
    onSome: (value) => Effect.succeed(value),
  });

const laterTimeOf = Effect.fnUntraced(function* laterTimeOf(
  local: string,
  timeZone: DateTime.TimeZone
) {
  const now = yield* DateTime.now;
  const due = instantOfLocalDueTime(local, timeZone).pipe(
    Option.filter((instant) => DateTime.isGreaterThan(instant, now))
  );
  return DateTime.formatIso(yield* orFail(due, notALaterTimeMessage));
});

const ensureFindings = Effect.fnUntraced(function* ensureFindings(
  { workLog }: PlannedJobsTargetServices,
  goalPlanId: string,
  findingIds: readonly string[]
) {
  const found = (yield* workLog.byIds(findingIds)).filter(
    (entry) => isFinding(entry) && entry.subject.id === goalPlanId
  );
  if (found.length !== new Set(findingIds).size) {
    return yield* failed(unknownFindingMessage);
  }
});

const ensurePermitted = Effect.fnUntraced(function* ensurePermitted(
  { goalHelps, webSearch }: PlannedJobsTargetServices,
  plan: GoalPlan,
  kind: GoalJobKind
) {
  if (kind === "research" && !webSearch.isOn) {
    return yield* failed(webSearchOffMessage);
  }
  const kinds = openJobKindsOf(plan, {
    helps: yield* goalHelps.all,
    now: yield* DateTime.now,
    webSearchIsOn: webSearch.isOn,
  });
  const bar = planningBarOf(plan, kinds);
  if (bar !== undefined) {
    return yield* failed(barMessages[bar]);
  }
  if (!kinds.includes(kind)) {
    return yield* failed(kindStoppedMessage);
  }
});

const workOfCall = Effect.fnUntraced(function* workOfCall(
  call: Extract<PlannedJobsCall, { readonly op: "change" | "plan" }>,
  earlier: PlannedJob | undefined,
  timeZone: DateTime.TimeZone
) {
  const dueAt =
    call.localDueTime === undefined
      ? earlier?.dueAt
      : yield* laterTimeOf(call.localDueTime, timeZone);
  const task = call.task ?? earlier?.task;
  const reason = call.reason ?? earlier?.reason;
  const kind = call.help ?? earlier?.kind;
  if (
    dueAt === undefined ||
    task === undefined ||
    reason === undefined ||
    kind === undefined
  ) {
    return yield* failed(noPlannedJobMessage);
  }
  return {
    task,
    reason,
    kind,
    dueAt,
    privateWords: [
      ...new Set([
        ...(earlier?.privateWords ?? []),
        ...(call.privateWords ?? []),
      ]),
    ],
    findingIds: [...new Set(call.findingIds ?? earlier?.findingIds)],
  } satisfies WorkToPlan;
});

export const targetOfCall = Effect.fnUntraced(function* targetOfCall(
  services: PlannedJobsTargetServices,
  call: PlannedJobsCall
): Effect.fn.Return<PlannedJobsTarget, unknown> {
  if (call.op === "list") {
    return { op: "list" };
  }
  const { goalPlanId, op } = call;
  const plan = yield* orFail(
    yield* services.goalPlans.byId(goalPlanId),
    unknownGoalMessage
  );
  const open = yield* services.plannedJobs.openOf(goalPlanId);
  if (op === "stop") {
    return { op, plan, open: yield* orFail(open, noPlannedJobMessage) };
  }
  if (op === "change") {
    yield* orFail(open, noPlannedJobMessage);
  }
  const timeZone = yield* orFail(
    yield* services.ownerTimeZone,
    noTimeZoneMessage
  );
  const earlier = Option.getOrUndefined(open);
  const work = yield* workOfCall(
    call,
    op === "change" ? earlier : undefined,
    timeZone
  );
  yield* ensurePermitted(services, plan, work.kind);
  yield* ensureFindings(services, goalPlanId, work.findingIds);
  return { op, plan, earlier, work, timeZone };
});

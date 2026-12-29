import type { JSONValue } from "ai";
import { DateTime, Effect } from "effect";
import type { Schema } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import { targetArguments, textArgument } from "../approval/deciding-values.ts";
import {
  savedText,
  savingRunOfCall,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import type { RunOfOwnerValues } from "../approval/tool-gate.ts";
import { jobTrustOf, raisedTrust } from "../background-job/job-trust.ts";
import type { JobTrust } from "../background-job/job-trust.ts";
import { helpKindWords } from "../goal-lesson/help-kind-words.ts";
import { goalPlanRecordsOf } from "../goal-plan/goal-plan-records.ts";
import type { GoalChangeTurn } from "../goal-plan/goal-plan-tool.ts";
import { goalsToolName } from "../goal-plan/goals-tool-names.ts";
import type { PlannedJobOp } from "../goal-plan/goals-tool-names.ts";
import { privateWordsIn } from "../goal-work/private-query-words.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { ownerWordsOfTurn } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { targetTitle } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import { localTimeOf } from "../time/local-time.ts";
import { mergedRecordIds } from "../work-log/records-read.ts";
import { trustOfOwnerWords } from "../work-log/work-log-entry.ts";
import { listedJobOf } from "./listed-planned-job.ts";
import type { PlannedWork } from "./planned-job.ts";
import { plannedJobInputs } from "./planned-jobs-input.ts";
import type { PlannedJobsCall } from "./planned-jobs-input.ts";
import { targetLabelOf } from "./planned-jobs-target-label.ts";
import { targetOfCall } from "./planned-jobs-target.ts";
import type {
  PlannedJobsTarget,
  PlannedJobsTargetServices,
} from "./planned-jobs-target.ts";
import type { PlannedJobChange } from "./planned-jobs.ts";

export const plannedJobsNotChangedMessage =
  "The Planned Job could not be changed. Tell the Owner that nothing changed.";

export const plannedJobNeedsOwnerMessage =
  "Nothing changed. A Planned Job starts, changes, or stops here only in a reply to a message that the Owner wrote.";

export const reasonOfOwnerTask = "The Owner asked for this job in the chat.";

export interface PlannedJobsToolServices
  extends Omit<RecordedToolServices, "eventId">, PlannedJobsTargetServices {
  readonly undos: ChangeUndos["Service"];
}

type PlanningTarget = Extract<
  PlannedJobsTarget,
  { readonly op: "change_job" | "plan_job" }
>;

const wasMarkedUntrusted = ({ markedUntrusted, ownerApproval }: WorkCall) =>
  ownerApproval === undefined
    ? markedUntrusted
    : ownerApproval.questionTurn.trustLevel === "untrusted";

const outsideTextTrust: JobTrust = {
  ...trustOfOwnerWords,
  trustLevel: "untrusted",
  mayHoldPrivateText: true,
  knowsPrivateText: true,
};

const trustOfTask = (
  task: string,
  call: WorkCall,
  ownerWords: string | undefined
): JobTrust => {
  if (!wasMarkedUntrusted(call)) {
    return call.turnTrust === undefined
      ? trustOfOwnerWords
      : jobTrustOf(call.turnTrust);
  }
  return trustLevelOfSavedValues(
    [savedText(task)],
    savingRunOfCall(call, ownerWords)
  ) === "owner"
    ? trustOfOwnerWords
    : outsideTextTrust;
};

const keepsReason = (call: WorkCall) =>
  !wasMarkedUntrusted(call) || call.ownerApproval !== undefined;

interface PlanningTurn {
  readonly eventId: string;
  readonly ownerWords: string | undefined;
}

interface PlanningCall extends PlanningTurn {
  readonly call: WorkCall;
}

const mergedTrust = (first: JobTrust, others: readonly JobTrust[]) => {
  let trust = first;
  for (const other of others) {
    trust = raisedTrust(trust, other);
  }
  return trust;
};

const trustedWorkOf = Effect.fnUntraced(function* trustedWorkOf(
  { plannedJobs, workLog }: PlannedJobsTargetServices,
  { work, plan, earlier, op }: PlanningTarget,
  { eventId, ownerWords, call }: PlanningCall
) {
  const privateWords = privateWordsIn(
    work.privateWords,
    [
      plan.goal,
      plan.why,
      plan.doneWhen,
      plan.nextStep,
      plan.billyCan,
      work.task,
    ].join("\n")
  );
  const sources = yield* plannedJobs.openOrWithTask(plan.goalPlanId, work.task);
  const trustOfTurn = trustOfTask(work.task, call, ownerWords);
  const [sameTask, ...othersWithTask] = sources
    .filter(({ task }) => task === work.task)
    .map(({ trust }) => trust);
  const { trustLevel, gotUntrustedFileText } =
    sameTask === undefined
      ? trustOfTurn
      : mergedTrust(sameTask, othersWithTask);
  const earlierReason =
    op === "change_job" && earlier?.task === work.task
      ? earlier.reason
      : reasonOfOwnerTask;
  return {
    ...work,
    privateWords,
    reason: keepsReason(call) ? work.reason : earlierReason,
    trust: {
      ...mergedTrust(
        trustOfTurn,
        sources.map(({ trust }) => trust)
      ),
      trustLevel,
      gotUntrustedFileText,
    },
    recordIds: mergedRecordIds(
      call.ownerApproval?.recordIds ??
        (yield* workLog.recordIdsReadIn(eventId)),
      ...sources.map(({ recordIds }) => recordIds)
    ),
  } satisfies PlannedWork;
});

const workOf = (services: PlannedJobsToolServices, turn: PlanningTurn) => {
  const { eventId } = turn;
  const { plannedJobs, undos } = services;

  const recordUndo = ({ toolCallId }: WorkCall, change: PlannedJobChange) =>
    undos
      .record({
        eventId,
        toolCallId,
        inverse: { _tag: "RestorePlannedJob", ...change },
      })
      .pipe(Effect.orDie);

  const plan = Effect.fnUntraced(function* plan(
    target: PlanningTarget,
    call: WorkCall
  ) {
    const { planned, change } = yield* plannedJobs.plan({
      ...(yield* trustedWorkOf(services, target, { ...turn, call })),
      goalPlanId: target.plan.goalPlanId,
      eventId,
    });
    yield* recordUndo(call, change);
    return {
      goalPlanId: target.plan.goalPlanId,
      plannedJob: listedJobOf(planned, target.timeZone),
    };
  });

  const stop = Effect.fnUntraced(function* stop(
    { open }: Extract<PlannedJobsTarget, { readonly op: "stop_job" }>,
    call: WorkCall
  ) {
    yield* recordUndo(call, yield* plannedJobs.stop(open, eventId));
    return { goalPlanId: open.goalPlanId, stopped: true };
  });

  return (
    target: PlannedJobsTarget,
    call: WorkCall
  ): Effect.Effect<JSONValue, unknown> => {
    switch (target.op) {
      case "plan_job":
      case "change_job": {
        return plan(target, call);
      }
      case "stop_job": {
        return stop(target, call);
      }
      default: {
        return target satisfies never;
      }
    }
  };
};

const summaryOf = (target: PlannedJobsTarget) => {
  switch (target.op) {
    case "stop_job": {
      return `Stop the Planned Job of the goal ${targetTitle(target.plan.goal)}`;
    }
    case "plan_job":
    case "change_job": {
      const { plan, work, timeZone, op } = target;
      return [
        `${op === "plan_job" ? "Plan a job" : "Change the Planned Job"} for the goal ${targetTitle(plan.goal)}`,
        `Task: ${quoted(work.task)}`,
        `Kind: ${helpKindWords[work.kind]}`,
        `Time: ${localTimeOf(DateTime.makeUnsafe(work.dueAt), timeZone)}`,
        `Reason: ${quoted(work.reason)}`,
      ].join("\n");
    }
    default: {
      return target satisfies never;
    }
  }
};

const targetStateOf = (target: PlannedJobsTarget): JSONValue => {
  const open = target.op === "stop_job" ? target.open : target.earlier;
  return {
    goalPlanId: target.plan.goalPlanId,
    plannedJobId: open?.plannedJobId ?? null,
  };
};

const taskOf = (call: PlannedJobsCall) =>
  call.op === "plan_job" || call.op === "change_job" ? call.task : undefined;

const plannedArgumentsOf = (
  { goalPlans }: PlannedJobsToolServices,
  call: PlannedJobsCall
) =>
  goalPlanRecordsOf(goalPlans).pipe(
    Effect.map((records) => [
      ...textArgument("task", taskOf(call)),
      ...targetArguments("goalPlanId", [call.goalPlanId], records),
    ])
  );

const ownerValuesNeededOf = (
  services: PlannedJobsToolServices,
  call: PlannedJobsCall,
  { readOutsideText }: RunOfOwnerValues
) =>
  taskOf(call) === undefined || !readOutsideText
    ? undefined
    : plannedArgumentsOf(services, call);

const descriptions = {
  plan_job:
    "{goalPlanId, task, help, localDueTime, reason, privateWords, findingIds?}: plan your next job for an active goal. It replaces the open one, and its result waits for the morning message. For a message at a set time, set a Schedule.",
  change_job:
    "{goalPlanId, task?, help?, localDueTime?, reason?, privateWords?, findingIds?}: change only the given fields of the open Planned Job.",
  stop_job: "{goalPlanId}: remove the open Planned Job.",
} as const satisfies Record<PlannedJobOp, string>;

export const plannedJobTool = (
  services: PlannedJobsToolServices,
  { burst, eventId }: GoalChangeTurn,
  op: PlannedJobOp
) => {
  const { progress, redactor } = services;
  const inputSchema: Schema.Codec<PlannedJobsCall, unknown> =
    plannedJobInputs[op];
  const ownerWords = ownerWordsOfTurn(burst);
  const turnHasOwnerWords = ownerWords !== undefined;
  const work = workOf(services, { eventId, ownerWords });
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: goalsToolName,
      callClass: "Undoable",
      undoable: () => true,
      change: changing(
        op === "plan_job" ? "new Planned Job" : "change to a Planned Job"
      ),
      resolve: (call) =>
        targetOfCall(services, call).pipe(
          Effect.mapError((failure) =>
            failure instanceof ToolFailed
              ? failure
              : new ToolFailed({ message: plannedJobsNotChangedMessage })
          )
        ),
      decidingValues: (call) => plannedArgumentsOf(services, call),
      ownerValuesNeededOf: (call, run) =>
        ownerValuesNeededOf(services, call, run),
      approvalSummary: summaryOf,
      targetState: targetStateOf,
      targetLabel: targetLabelOf,
      description: descriptions[op],
      inputSchema,
      failureMessage: plannedJobsNotChangedMessage,
      work: (target: PlannedJobsTarget, call: WorkCall) =>
        !turnHasOwnerWords && call.ownerApproval === undefined
          ? Effect.fail(
              new ToolFailed({ message: plannedJobNeedsOwnerMessage })
            )
          : work(target, call),
    }
  );
};

import type { JSONValue } from "ai";
import { DateTime, Effect, Option } from "effect";

import { quoted } from "../approval/approval-summary.ts";
import {
  noDecidingValues,
  targetArguments,
  textArgument,
} from "../approval/deciding-values.ts";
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
import { goalPlanToolName } from "../goal-plan/goal-plan-tool-name.ts";
import { privateWordsIn } from "../goal-work/private-query-words.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { markUntrustedContent } from "../notes/note.ts";
import { ownerWordsOfTurn } from "../personal-agent/burst.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { sameTarget, targetTitle } from "../receipt/target-label.ts";
import type { TargetLabel } from "../receipt/target-label.ts";
import { changing } from "../receipt/tool-change.ts";
import { localTimeOf } from "../time/local-time.ts";
import { mergedRecordIds } from "../work-log/records-read.ts";
import { trustOfOwnerWords } from "../work-log/work-log-entry.ts";
import { workLogToolName } from "../work-log/work-log-values.ts";
import { plannedJobsToolName } from "./planned-job-values.ts";
import type { PlannedJobState } from "./planned-job-values.ts";
import type { PlannedJob, PlannedWork } from "./planned-job.ts";
import {
  PlannedJobsInput,
  ShownPlannedJobsInput,
} from "./planned-jobs-input.ts";
import type { PlannedJobsCall } from "./planned-jobs-input.ts";
import { targetOfCall } from "./planned-jobs-target.ts";
import type {
  PlannedJobsTarget,
  PlannedJobsTargetServices,
} from "./planned-jobs-target.ts";
import type { PlannedJobChange } from "./planned-jobs.ts";

export const plannedJobsNotChangedMessage =
  "The Planned Jobs could not be read or changed. Tell the Owner that nothing changed.";

export const plannedJobNeedsOwnerMessage =
  "Nothing changed. A Planned Job starts, changes, or stops here only in a reply to a message that the Owner wrote.";

export const reasonOfOwnerTask = "The Owner asked for this job in the chat.";

export interface PlannedJobsToolServices
  extends Omit<RecordedToolServices, "eventId">, PlannedJobsTargetServices {
  readonly undos: ChangeUndos["Service"];
}

type PlanningTarget = Extract<
  PlannedJobsTarget,
  { readonly op: "change" | "plan" }
>;

const stateWords = {
  open: "waits for its time",
  started: "started its job",
  missed: "did not run, because its time was in a pause or another job ran",
  replaced: "replaced by a newer Planned Job",
  stopped: "stopped by the Owner",
  closed: "removed, because the goal or its permission changed",
} as const satisfies Record<PlannedJobState, string>;

const listedJobOf = (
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
  const shown = (text: string) =>
    trust.trustLevel === "untrusted" ? markUntrustedContent(text) : text;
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
    op === "change" && earlier?.task === work.task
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
      yield* workLog.recordIdsReadIn(
        call.ownerApproval?.questionTurn.turnEventId ?? eventId
      ),
      ...sources.map(({ recordIds }) => recordIds)
    ),
  } satisfies PlannedWork;
});

const workOf = (services: PlannedJobsToolServices, turn: PlanningTurn) => {
  const { eventId } = turn;
  const { goalPlans, plannedJobs, undos, ownerTimeZone } = services;

  const recordUndo = ({ toolCallId }: WorkCall, change: PlannedJobChange) =>
    undos
      .record({
        eventId,
        toolCallId,
        inverse: { _tag: "RestorePlannedJob", ...change },
      })
      .pipe(Effect.orDie);

  const list = Effect.gen(function* listEffect() {
    const timeZone = Option.getOrElse(yield* ownerTimeZone, () =>
      DateTime.zoneMakeOffset(0)
    );
    const goals = yield* Effect.forEach(yield* goalPlans.list, (plan) =>
      Effect.gen(function* listedGoalEffect() {
        const { goalPlanId, goal } = plan;
        const open = yield* plannedJobs.openOf(goalPlanId);
        const [last] = yield* plannedJobs.newestOf(
          goalPlanId,
          ["started", "missed", "stopped", "closed"],
          1
        );
        return {
          goalPlanId,
          goal,
          ...Option.match(open, {
            onNone: () => ({}),
            onSome: (job) => ({ plannedJob: listedJobOf(job, timeZone) }),
          }),
          ...(last === undefined
            ? {}
            : { lastPlannedJob: listedJobOf(last, timeZone) }),
        };
      })
    );
    return {
      goals: goals.filter(
        (goal) => "plannedJob" in goal || "lastPlannedJob" in goal
      ),
    };
  });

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
    { open }: Extract<PlannedJobsTarget, { readonly op: "stop" }>,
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
      case "list": {
        return list;
      }
      case "plan":
      case "change": {
        return plan(target, call);
      }
      case "stop": {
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
    case "list": {
      return "List the Planned Jobs";
    }
    case "stop": {
      return `Stop the Planned Job of the goal ${targetTitle(target.plan.goal)}`;
    }
    case "plan":
    case "change": {
      const { plan, work, timeZone, op } = target;
      return [
        `${op === "plan" ? "Plan a job" : "Change the Planned Job"} for the goal ${targetTitle(plan.goal)}`,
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

const targetLabelOf = (target: PlannedJobsTarget): TargetLabel =>
  target.op === "list"
    ? {}
    : sameTarget(`Planned Job of the goal ${targetTitle(target.plan.goal)}`);

const targetStateOf = (target: PlannedJobsTarget): JSONValue | undefined => {
  if (target.op === "list") {
    return;
  }
  const open = target.op === "stop" ? target.open : target.earlier;
  return {
    goalPlanId: target.plan.goalPlanId,
    plannedJobId: open?.plannedJobId ?? null,
  };
};

const taskOf = (call: PlannedJobsCall) =>
  call.op === "plan" || call.op === "change" ? call.task : undefined;

const plannedArgumentsOf = (
  { goalPlans }: PlannedJobsToolServices,
  call: Exclude<PlannedJobsCall, { readonly op: "list" }>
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
  call.op === "list" || taskOf(call) === undefined || !readOutsideText
    ? undefined
    : plannedArgumentsOf(services, call);

export const plannedJobsTool = (
  services: PlannedJobsToolServices,
  burst: Option.Option<Burst>,
  eventId: string
) => {
  const { progress, redactor } = services;
  const ownerWords = ownerWordsOfTurn(burst);
  const turnHasOwnerWords = ownerWords !== undefined;
  const work = workOf(services, { eventId, ownerWords });
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: plannedJobsToolName,
      callClass: "Read",
      callClassOfInput: ({ op }) => (op === "list" ? "Read" : "Undoable"),
      undoable: ({ op }) => op !== "list",
      change: ({ op }) => {
        if (op === "list") {
          return;
        }
        return changing(
          op === "plan" ? "new Planned Job" : "change to a Planned Job"
        );
      },
      resolve: (call) =>
        targetOfCall(services, call).pipe(
          Effect.mapError((failure) =>
            failure instanceof ToolFailed
              ? failure
              : new ToolFailed({ message: plannedJobsNotChangedMessage })
          )
        ),
      decidingValues: (call) =>
        call.op === "list"
          ? noDecidingValues()
          : plannedArgumentsOf(services, call),
      ownerValuesNeededOf: (call, run) =>
        ownerValuesNeededOf(services, call, run),
      approvalSummary: summaryOf,
      targetState: targetStateOf,
      targetLabel: targetLabelOf,
      ability: {
        group: "Goals",
        hint: "List, plan, change, or stop your next job for a goal.",
      },
      description: `Keep the Planned Jobs: the one next job that you do alone for an active goal at a set time. You also plan them yourself after a job. list gives for each goal the open one with its time and its reason, and the last one with what came of it: tell these facts when the Owner asks what you plan or why, and guess no other reason. plan makes one for a goal, and it replaces the open one. change takes only the fields that change. stop removes the open one. Take goalPlanId from ${goalPlanToolName}, op list, and the ids of findings from ${workLogToolName}, op list. The result waits for the morning message: a Planned Job sends no message at its time. For a message at a set time, set a Schedule. The task gives the job no permission. Code adds a Receipt line; do not repeat it.`,
      inputSchema: PlannedJobsInput,
      shownInputSchema: ShownPlannedJobsInput,
      failureMessage: plannedJobsNotChangedMessage,
      work: (target: PlannedJobsTarget, call: WorkCall) =>
        target.op !== "list" &&
        !turnHasOwnerWords &&
        call.ownerApproval === undefined
          ? Effect.fail(
              new ToolFailed({ message: plannedJobNeedsOwnerMessage })
            )
          : work(target, call),
    }
  );
};

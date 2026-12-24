import type { JSONValue } from "ai";
import { DateTime, Effect, Option } from "effect";

import {
  noDecidingValues,
  targetArguments,
  textArgument,
} from "../approval/deciding-values.ts";
import { savingRunOfCall } from "../approval/saved-value-trust.ts";
import type { RunOfOwnerValues } from "../approval/tool-gate.ts";
import { learnedLessonsOf } from "../goal-lesson/learned-lessons.ts";
import { workLineOf } from "../goal-work/goal-runs.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { NoteToolServices } from "../notes/note-tool-services.ts";
import { markUntrustedContent } from "../notes/note.ts";
import type { TrustLevel } from "../notes/note.ts";
import { ownerWordsOfTurn } from "../personal-agent/burst.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import type { GoalHelp } from "../quiet-look/goal-help.ts";
import type { GoalHelps } from "../quiet-look/goal-helps.ts";
import { quietLookSlots } from "../quiet-look/quiet-look-values.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { changing } from "../receipt/tool-change.ts";
import {
  changeRoutineToolName,
  routinesToolName,
} from "../routine/routine-tool-names.ts";
import type { Routines } from "../routine/routines.ts";
import { localTimeOf } from "../time/local-time.ts";
import { wakeReasonText } from "../wake-reason/wake-reason-text.ts";
import { goalSubjectOf } from "../wake-reason/wake-reason-values.ts";
import type { WakeReasons } from "../wake-reason/wake-reasons.ts";
import { workLogToolName } from "../work-log/work-log-values.ts";
import type { WorkLogEntryKind } from "../work-log/work-log-values.ts";
import type { WorkLog } from "../work-log/work-log.ts";
import { GoalPlanInput } from "./goal-plan-input.ts";
import type { GoalPlanCall } from "./goal-plan-input.ts";
import {
  notesTrustAfterChange,
  trustOfNewPlan,
  writesPlanText,
} from "./goal-plan-notes-trust.ts";
import {
  changeResultOf,
  planSavedOf,
  savedItemsOf,
} from "./goal-plan-receipt.ts";
import { goalPlanRecordsOf } from "./goal-plan-records.ts";
import {
  approvalSummaryOf,
  targetLabelOf,
  targetStateOf,
} from "./goal-plan-target-words.ts";
import {
  failed,
  targetOfCall,
  unknownGoalPlanMessage,
} from "./goal-plan-target.ts";
import type { GoalPlanTarget } from "./goal-plan-target.ts";
import { goalPlanToolName } from "./goal-plan-tool-name.ts";
import { maxPlanTextCharacters } from "./goal-plan-values.ts";
import { contentOfPlan, stoppedContentOf } from "./goal-plan.ts";
import type { GoalPlan, GoalPlanContent } from "./goal-plan.ts";
import type { ChangedGoalPlan, GoalPlans } from "./goal-plans.ts";

export const goalPlanNotChangedMessage =
  "The Goal Plans did not change. Tell the Owner that you could not do it.";

export const planNeedsOwnerWordsMessage =
  "Nothing changed. A Goal Plan starts or changes here only in a reply to a message that the Owner wrote.";

export interface GoalPlanToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly goalPlans: GoalPlans["Service"];
  readonly goalHelps: Pick<GoalHelps["Service"], "all">;
  readonly routines: Pick<Routines["Service"], "byId">;
  readonly undos: ChangeUndos["Service"];
  readonly wakeReasons: Pick<WakeReasons["Service"], "newestOf">;
  readonly workLog: Pick<WorkLog["Service"], "newestOfKinds">;
  readonly ownerTimeZone: NoteToolServices["ownerTimeZone"];
}

const noteForModel = (trustLevel: TrustLevel, note: string) =>
  trustLevel === "untrusted" ? markUntrustedContent(note) : note;

export const listedPlanOf = (plan: GoalPlan) => ({
  goalPlanId: plan.goalPlanId,
  goal: plan.goal,
  state: plan.state,
  ...(plan.endReason === undefined ? {} : { endReason: plan.endReason }),
  why: noteForModel(plan.notesTrustLevel, plan.why),
  doneWhen: noteForModel(plan.notesTrustLevel, plan.doneWhen),
  nextStep: noteForModel(plan.notesTrustLevel, plan.nextStep),
  billyCan: noteForModel(plan.notesTrustLevel, plan.billyCan),
  routineIds: [...plan.routineIds],
  ...(plan.webSearch === undefined ? {} : { webSearch: plan.webSearch }),
});

const listedHelpOf = ({ kind, text, result, trustLevel }: GoalHelp) => ({
  kind,
  text: noteForModel(trustLevel, text),
  ...(result === undefined ? {} : { result: noteForModel(trustLevel, result) }),
});

const isToldAndUnanswered = ({ kind, toldAt, answer }: GoalHelp) =>
  kind !== "watch" && toldAt !== undefined && answer === undefined;

const lastLooksInList = quietLookSlots.length;

const stepsInList = quietLookSlots.length;

const doneKinds = ["done", "found"] as const satisfies WorkLogEntryKind[];

const openKinds = ["next", "failed"] as const satisfies WorkLogEntryKind[];

const alreadyInStateMessage =
  "The Goal Plan is already in this state, so nothing changed.";

const workOf = (
  services: GoalPlanToolServices,
  eventId: string,
  ownerWords: string | undefined
) => {
  const { goalPlans, goalHelps, undos, ownerTimeZone, wakeReasons, workLog } =
    services;
  const savingRunOf = (call: WorkCall) => savingRunOfCall(call, ownerWords);

  const recordUndo = (
    { toolCallId }: WorkCall,
    { goalPlanId, version }: GoalPlan,
    earlier: GoalPlanContent
  ) =>
    undos
      .record({
        eventId,
        toolCallId,
        inverse: { _tag: "RestoreGoalPlan", goalPlanId, version, earlier },
      })
      .pipe(Effect.orDie);

  const start = Effect.fnUntraced(function* start(
    {
      goal,
      notes,
      routineIds,
    }: Extract<GoalPlanTarget, { readonly op: "start" }>,
    call: WorkCall
  ) {
    const { plan, alreadyPlanned } = yield* goalPlans.start({
      goal,
      notes,
      notesTrustLevel: trustOfNewPlan({ goal, notes }, savingRunOf(call)),
      routineIds,
      profileEntryIds: [],
      sourceEventId: call.ownerApproval?.questionTurn.turnEventId ?? eventId,
      startedBy: "owner",
      eventId,
    });
    if (alreadyPlanned) {
      return {
        changed: false,
        alreadyPlanned: listedPlanOf(plan),
        next: "This goal already has a plan. When it is ended or paused and the Owner wants it again, call continue.",
      };
    }
    yield* recordUndo(call, plan, stoppedContentOf(plan));
    const others = (yield* goalPlans.list).filter(
      ({ goalPlanId }) => goalPlanId !== plan.goalPlanId
    );
    return {
      started: listedPlanOf(plan),
      otherGoals: others.map(({ goalPlanId, goal: otherGoal, state }) => ({
        goalPlanId,
        goal: otherGoal,
        state,
      })),
      ...planSavedOf(call, plan, "started"),
    };
  });

  const edit = Effect.fnUntraced(function* edit(
    {
      plan,
      change,
      content,
      ownerSaid,
    }: Extract<GoalPlanTarget, { readonly op: "edit" }>,
    call: WorkCall
  ) {
    if (content.state !== undefined && content.state === plan.state) {
      return { changed: false, reason: alreadyInStateMessage };
    }
    const changed = yield* goalPlans.edit({
      goalPlanId: plan.goalPlanId,
      change,
      content: {
        ...content,
        ...(writesPlanText(content)
          ? {
              notesTrustLevel: notesTrustAfterChange(
                plan,
                { content, ownerSaid },
                savingRunOf(call)
              ),
            }
          : {}),
      },
      eventId,
    });
    return yield* Option.match(changed, {
      onNone: () => failed(unknownGoalPlanMessage),
      onSome: ({ before, plan: after }: ChangedGoalPlan) =>
        recordUndo(call, after, contentOfPlan(before)).pipe(
          Effect.as({
            plan: listedPlanOf(after),
            ...planSavedOf(call, after, change),
          })
        ),
    });
  });

  const lastLooksAt = (goalPlanId: string, timeZone: DateTime.TimeZone) =>
    wakeReasons.newestOf(goalSubjectOf(goalPlanId), lastLooksInList).pipe(
      Effect.map((looks) =>
        looks.map(({ reason, wokeAt }) => ({
          at: localTimeOf(DateTime.makeUnsafe(wokeAt), timeZone),
          reason: wakeReasonText[reason],
        }))
      )
    );

  const stepsOf = (goalPlanId: string, kinds: readonly WorkLogEntryKind[]) =>
    workLog
      .newestOfKinds(goalPlanId, kinds, stepsInList)
      .pipe(Effect.map((entries) => entries.map(workLineOf)));

  const workStepsOf = Effect.fnUntraced(function* workStepsOf(
    goalPlanId: string
  ) {
    const doneSteps = yield* stepsOf(goalPlanId, doneKinds);
    const openSteps = yield* stepsOf(goalPlanId, openKinds);
    return {
      ...(doneSteps.length === 0 ? {} : { doneSteps }),
      ...(openSteps.length === 0 ? {} : { openSteps }),
    };
  });

  const list = Effect.gen(function* listEffect() {
    const plans = yield* goalPlans.list;
    const everyHelp = yield* goalHelps.all;
    const helps = everyHelp.filter(isToldAndUnanswered);
    const now = yield* DateTime.now;
    const timeZone = Option.getOrElse(yield* ownerTimeZone, () =>
      DateTime.zoneMakeOffset(0)
    );
    return {
      plans: yield* Effect.forEach(plans, (plan) =>
        Effect.zipWith(
          lastLooksAt(plan.goalPlanId, timeZone),
          workStepsOf(plan.goalPlanId),
          (lastLooks, workSteps) => {
            const help = helps.filter(
              ({ goalPlanId }) => goalPlanId === plan.goalPlanId
            );
            const learned = learnedLessonsOf(plan, everyHelp, {
              now,
              timeZone,
            });
            return {
              ...listedPlanOf(plan),
              ...(learned.length === 0
                ? {}
                : { learned: learned.map((lesson) => ({ ...lesson })) }),
              ...(help.length === 0 ? {} : { help: help.map(listedHelpOf) }),
              ...(lastLooks.length === 0 ? {} : { lastLooks }),
              ...workSteps,
            };
          }
        )
      ),
    };
  });

  return (
    target: GoalPlanTarget,
    call: WorkCall
  ): Effect.Effect<JSONValue, unknown> => {
    switch (target.op) {
      case "list": {
        return list;
      }
      case "start": {
        return start(target, call);
      }
      case "edit": {
        return edit(target, call);
      }
      default: {
        return target satisfies never;
      }
    }
  };
};

const ownerValuesOf = ({ op, goal, ownerSaid = "" }: GoalPlanCall) =>
  op === "start"
    ? textArgument("values.goal", goal ?? "")
    : textArgument("values.ownerSaid", ownerSaid);

const planArgumentsOf = (
  { goalPlans }: GoalPlanToolServices,
  { goalPlanId }: GoalPlanCall
) =>
  goalPlanRecordsOf(goalPlans).pipe(
    Effect.map((records) =>
      targetArguments("values.goalPlanId", [goalPlanId], records)
    )
  );

const changesOnlyHelp = ({
  op,
  goalPlanId: _goalPlanId,
  ownerSaid: _ownerSaid,
  stopHelp: _stopHelp,
  startHelpAgain: _startHelpAgain,
  ...otherFields
}: GoalPlanCall) => op === "change" && Object.keys(otherFields).length === 0;

const ownerValuesNeededOf = (
  services: GoalPlanToolServices,
  call: GoalPlanCall,
  { readOutsideText }: RunOfOwnerValues
) => {
  if (call.op === "list") {
    return;
  }
  const said = ownerValuesOf(call);
  return readOutsideText && call.op !== "start" && !changesOnlyHelp(call)
    ? planArgumentsOf(services, call).pipe(
        Effect.map((plan) => [...said, ...plan])
      )
    : Effect.succeed(said);
};

export const goalPlanTool = (
  services: GoalPlanToolServices,
  burst: Option.Option<Burst>,
  eventId: string
) => {
  const { progress, redactor } = services;
  const ownerWords = ownerWordsOfTurn(burst);
  const turnHasOwnerWords = ownerWords !== undefined;
  const work = workOf(services, eventId, ownerWords);
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: goalPlanToolName,
      callClass: "Read",
      callClassOfInput: ({ op }) => (op === "list" ? "Read" : "Undoable"),
      undoable: ({ op }) => op !== "list",
      change: ({ op }) => {
        if (op === "list") {
          return;
        }
        return changing(
          op === "start" ? "new Goal Plan" : "change to a Goal Plan"
        );
      },
      resolve: (call) =>
        targetOfCall(services, call).pipe(
          Effect.mapError((failure) =>
            failure instanceof ToolFailed
              ? failure
              : new ToolFailed({ message: goalPlanNotChangedMessage })
          )
        ),
      decidingValues: (call) =>
        call.op === "list"
          ? noDecidingValues()
          : planArgumentsOf(services, call).pipe(
              Effect.map((planArguments) => [
                ...ownerValuesOf(call),
                ...planArguments,
              ])
            ),
      ownerValuesNeededOf: (call, run) =>
        ownerValuesNeededOf(services, call, run),
      approvalSummary: approvalSummaryOf,
      targetState: targetStateOf,
      targetLabel: targetLabelOf,
      createsNew: true,
      savedItemsOf,
      changeResultOf,
      ability: {
        group: "Goals",
        hint: "Keep one Goal Plan for each goal of the Owner: start one when the Owner names something to reach or keep up over weeks or months, and list, change, pause, continue, or end them.",
      },
      description: `Keep the Goal Plans of the Owner. A plan is a note about a goal: why, what done means, the next step, and how you can help. It gives you no permission. list gives every plan, also the paused and ended ones. start makes a plan with no question when the Owner names a goal: call list first, and when the goal already has a plan, start no second one. goal is the part of the Owner's message that names the goal, copied with no change. Write why, doneWhen, nextStep, and billyCan yourself, one short sentence each with at most ${maxPlanTextCharacters} characters, in the language of the Owner, with no invented facts. Do not search the web to write a plan. change, pause, continue, and end take the goalPlanId; change takes only the fields that change. end takes reason reached when the goal is done, else stopped. continue also starts an ended plan again. In a list, help is what you prepared and told the Owner with no answer yet: when the Owner asks for it in words, write its result. webSearch says if you may search the web for this goal when you work on it alone: when the Owner answers that question in words, call change with webSearch allowed or refused. The answer counts for this one goal only. learned says what Billy learned about the help that Billy starts alone for this goal, by kind (research, draft, watch), with the reason: tell it when the Owner asks what you learned. When the Owner asks you to stop one kind of this help for a goal, call change with stopHelp and the kinds: "stop researching this" is research. When the Owner says that you can do it again ("you can look again"), or wants a learned lesson undone, call change with startHelpAgain and the kinds: it ends a stop and takes back every lesson of that kind, and the kind starts in the morning message again. For each of these, ownerSaid is the exact words of the Owner's message that ask for it. lastLooks says when Billy last looked at this goal alone and what came of it, newest first. These are facts from code: when the Owner asks why you worked on a goal or stayed silent about it, call list, tell these facts, and guess no other reason. doneSteps and openSteps are the newest lines of the Work Log of the goal: what your own jobs did and found, and what is still open or failed. When a line says that its text is not shown, read it with ${workLogToolName}, op list, with the goalPlanId as subjectId. A Routine stays the place that counts: when a Routine is the habit for the goal, give its id in routineIds, copy no numbers into the plan, and read the numbers with ${routinesToolName}. To set up a habit, use ${changeRoutineToolName}. Code adds a Receipt line; do not repeat it.`,
      inputSchema: GoalPlanInput,
      failureMessage: goalPlanNotChangedMessage,
      work: (target: GoalPlanTarget, call: WorkCall) =>
        target.op !== "list" &&
        !turnHasOwnerWords &&
        call.ownerApproval === undefined
          ? failed(planNeedsOwnerWordsMessage)
          : work(target, call),
    }
  );
};

import type { JSONValue } from "ai";
import { Effect, Option } from "effect";
import type { Schema } from "effect";

import { targetArguments, textArgument } from "../approval/deciding-values.ts";
import { savingRunOfCall } from "../approval/saved-value-trust.ts";
import type { RunOfOwnerValues } from "../approval/tool-gate.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { ownerWordsOfTurn } from "../personal-agent/burst.ts";
import type { Burst } from "../personal-agent/burst.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type {
  RecordedToolServices,
  WorkCall,
} from "../personal-agent/recorded-tool.ts";
import type { ChangeUndos } from "../receipt/change-undos.ts";
import { changing } from "../receipt/tool-change.ts";
import type { Routines } from "../routine/routines.ts";
import { goalPlanInputs } from "./goal-plan-input.ts";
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
import { maxPlanTextCharacters } from "./goal-plan-values.ts";
import { contentOfPlan, stoppedContentOf } from "./goal-plan.ts";
import type { GoalPlan, GoalPlanContent } from "./goal-plan.ts";
import type { ChangedGoalPlan, GoalPlans } from "./goal-plans.ts";
import { goalsToolName } from "./goals-tool-names.ts";
import type { GoalPlanChangeOp } from "./goals-tool-names.ts";
import { listedPlanOf } from "./listed-plan.ts";

export const goalPlanNotChangedMessage =
  "The Goal Plans did not change. Tell the Owner that you could not do it.";

export const planNeedsOwnerWordsMessage =
  "Nothing changed. A Goal Plan starts or changes here only in a reply to a message that the Owner wrote.";

export interface GoalPlanToolServices extends Omit<
  RecordedToolServices,
  "eventId"
> {
  readonly goalPlans: GoalPlans["Service"];
  readonly routines: Pick<Routines["Service"], "byId">;
  readonly undos: ChangeUndos["Service"];
}

const alreadyInStateMessage =
  "The Goal Plan is already in this state, so nothing changed.";

const workOf = (
  services: GoalPlanToolServices,
  eventId: string,
  ownerWords: string | undefined
) => {
  const { goalPlans, undos } = services;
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

  return (
    target: GoalPlanTarget,
    call: WorkCall
  ): Effect.Effect<JSONValue, unknown> => {
    switch (target.op) {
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
    ? textArgument("goal", goal ?? "")
    : textArgument("ownerSaid", ownerSaid);

const planArgumentsOf = (
  { goalPlans }: GoalPlanToolServices,
  { goalPlanId }: GoalPlanCall
) =>
  goalPlanRecordsOf(goalPlans).pipe(
    Effect.map((records) =>
      targetArguments("goalPlanId", [goalPlanId], records)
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
  const said = ownerValuesOf(call);
  return readOutsideText && call.op !== "start" && !changesOnlyHelp(call)
    ? planArgumentsOf(services, call).pipe(
        Effect.map((plan) => [...said, ...plan])
      )
    : Effect.succeed(said);
};

export interface GoalChangeTurn {
  readonly burst: Option.Option<Burst>;
  readonly eventId: string;
}

const descriptions = {
  start: `{goal, why, doneWhen, nextStep, billyCan, routineIds?}: start a plan at once, with no question, when the Owner names something to reach or keep up and it has no plan yet. goal is the part of the Owner's message that names it, copied with no change. Write the other four yourself, one short sentence each with at most ${maxPlanTextCharacters} characters, in the language of the Owner, with no invented facts and no web search. routineIds are the Routines that count for the goal.`,
  change:
    '{goalPlanId, goal?, why?, doneWhen?, nextStep?, billyCan?, routineIds?, webSearch?, stopHelp?, startHelpAgain?, ownerSaid?}: change only the given fields. webSearch is the answer of the Owner, allowed or refused, for this one goal. stopHelp and startHelpAgain take the kinds of help that you start alone: "stop researching this" stops research, and "you can look again" starts it again. ownerSaid is the exact words of the Owner that ask for the change.',
  pause: "{goalPlanId, ownerSaid?}: pause a plan.",
  continue:
    "{goalPlanId, ownerSaid?}: continue a paused plan, or start an ended one again.",
  end: "{goalPlanId, reason?, ownerSaid?}: end a plan. reason is reached when the goal is done, else stopped.",
} as const satisfies Record<GoalPlanChangeOp, string>;

export const goalPlanTool = (
  services: GoalPlanToolServices,
  { burst, eventId }: GoalChangeTurn,
  op: GoalPlanChangeOp
) => {
  const { progress, redactor } = services;
  const inputSchema: Schema.Codec<GoalPlanCall, unknown> = goalPlanInputs[op];
  const ownerWords = ownerWordsOfTurn(burst);
  const turnHasOwnerWords = ownerWords !== undefined;
  const work = workOf(services, eventId, ownerWords);
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: goalsToolName,
      callClass: "Undoable",
      undoable: () => true,
      change: changing(
        op === "start" ? "new Goal Plan" : "change to a Goal Plan"
      ),
      resolve: (call) =>
        targetOfCall(services, call).pipe(
          Effect.mapError((failure) =>
            failure instanceof ToolFailed
              ? failure
              : new ToolFailed({ message: goalPlanNotChangedMessage })
          )
        ),
      decidingValues: (call) =>
        planArgumentsOf(services, call).pipe(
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
      description: descriptions[op],
      inputSchema,
      failureMessage: goalPlanNotChangedMessage,
      work: (target: GoalPlanTarget, call: WorkCall) =>
        !turnHasOwnerWords && call.ownerApproval === undefined
          ? failed(planNeedsOwnerWordsMessage)
          : work(target, call),
    }
  );
};

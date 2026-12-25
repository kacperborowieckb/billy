import { Effect, Option, Schema } from "effect";

import { targetArguments } from "../approval/deciding-values.ts";
import type { Outbox, OutboxSend } from "../approval/outbox.ts";
import { sendIdOfOfferId } from "../channels/undo-offer.ts";
import { reverseServiceChange } from "../mcp/mcp-service-undo.ts";
import { callMcpToolToolName } from "../mcp/mcp-tool-names.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Notes } from "../notes/notes.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { Profile, ProfileLimits } from "../profile/profile.ts";
import { listChangesToolName } from "../receipt/list-changes-tool-name.ts";
import type { Routines } from "../routine/routines.ts";
import type { Schedules } from "../schedule/schedules.ts";
import type { Redactor } from "../tracing/redactor.ts";
import { sequenceOfReceiptItemId } from "./change-undos.ts";
import type { RecordedUndo, ChangeUndos } from "./change-undos.ts";
import { isPageInverse, putPageBack } from "./page-inverse.ts";
import type { PageInverse } from "./page-inverse.ts";
import { moveBriefBackWithQuietHours } from "./quiet-hours-brief-undo.ts";
import type { QuietHoursBriefServices } from "./quiet-hours-brief-undo.ts";
import { undoApprovalSummaryOf } from "./reversed-change.ts";
import { isSetInverse, partsOfSet } from "./set-inverse.ts";
import { changing } from "./tool-change.ts";
import { closedOpenLoopOf, openOpenLoopOf } from "./undo-inverse-state.ts";
import type { InverseServices } from "./undo-inverse-state.ts";
import type { UndoInverse } from "./undo-inverse.ts";
import type { UndoOutput } from "./undo-output.ts";
import { undoneItemsOf, undoReceiptItemToolName } from "./undo-output.ts";
import { putBackOf } from "./undo-put-back.ts";
import { undoTargetLabelOf } from "./undo-target-label.ts";
import type { UndoLabelServices } from "./undo-target-label.ts";

export const unknownReceiptItemMessage = `No change that can still be undone has this id, so nothing was put back. Use an id from the list of changes that can be undone in the Turn context, or an undoItemId of ${listChangesToolName}. Never guess an id.`;

export const alreadyUndoneMessage =
  "This Receipt item was already undone, so nothing was put back. Tell the Owner that it is already undone.";

export const changedSinceMessage =
  "The state changed after this change, for example the Schedule fired or was changed, so nothing was put back. Tell the Owner that you cannot undo it.";

export const undoNotCompletedMessage =
  "Nothing was put back. Tell the Owner that you could not undo it.";

const UndoInput = Schema.Struct({
  itemId: Schema.String.pipe(
    Schema.check(Schema.isPattern(/\S/u)),
    Schema.annotate({
      description: `The id of the change to undo, from the list of changes that can be undone in the Turn context, or the undoItemId of a change that ${listChangesToolName} gave.`,
    })
  ),
});

interface ScheduleLimits {
  readonly maxActiveScheduledTasks: number;
  readonly maxActiveAgentSchedules: number;
}

export interface UndoToolServices
  extends QuietHoursBriefServices, ScheduleLimits, UndoLabelServices {
  readonly undos: ChangeUndos["Service"];
  readonly schedules: Schedules["Service"];
  readonly notes: Notes["Service"];
  readonly preferences: OwnerPreferences["Service"];
  readonly profile: Profile["Service"];
  readonly profileLimits: ProfileLimits;
  readonly routines: Routines["Service"];
  readonly mcp: McpToolServices;
  readonly outbox: Pick<Outbox["Service"], "find" | "cancel">;
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

const restoreCoaching = (
  { preferences }: InverseServices,
  { restores }: Extract<UndoInverse, { _tag: "RestoreCoaching" }>,
  eventId: string
) =>
  preferences.restoreAllIfUnchanged(
    restores.map(({ key, earlier, after }) => ({
      key,
      earlier: Option.fromUndefinedOr(earlier),
      after,
      eventId,
    }))
  );

const restoreTimeZone = (
  { preferences, schedules }: InverseServices,
  inverse: Extract<UndoInverse, { _tag: "RestoreTimeZone" }>,
  eventId: string
) =>
  preferences
    .restoreIfUnchanged({
      key: "time_zone",
      earlier: Option.fromUndefinedOr(inverse.earlier),
      after: inverse.after,
      eventId,
    })
    .pipe(
      Effect.tap((restored) =>
        restored
          ? schedules.moveBackToTimeZones({
              moved: inverse.movedSchedules,
              movedTo: inverse.timeZone,
              eventId,
            })
          : Effect.void
      )
    );

type LocalInverse = Exclude<
  UndoInverse,
  PageInverse | { _tag: "ReverseServiceChange" }
>;

const runLocalInverse = (
  services: InverseServices &
    QuietHoursBriefServices &
    ScheduleLimits &
    Pick<UndoToolServices, "profileLimits">,
  eventId: string,
  inverse: LocalInverse
): Effect.Effect<boolean, unknown> => {
  switch (inverse._tag) {
    case "CancelSchedule": {
      return services.schedules
        .cancelIfUnchanged({
          scheduleId: inverse.scheduleId,
          changedAt: inverse.changedAt,
          eventId,
        })
        .pipe(Effect.map(Option.isSome));
    }
    case "RestoreSchedule": {
      return services.schedules
        .restoreIfUnchanged({
          scheduleId: inverse.scheduleId,
          cancelledAt: inverse.cancelledAt,
          eventId,
          activeScheduledTaskLimit: services.maxActiveScheduledTasks,
          activeAgentScheduleLimit: services.maxActiveAgentSchedules,
        })
        .pipe(Effect.map(Option.isSome));
    }
    case "RestoreScheduleEdit": {
      return services.schedules.restoreEditIfUnchanged({
        ...inverse,
        eventId,
        activeScheduledTaskLimit: services.maxActiveScheduledTasks,
      });
    }
    case "RestoreTimeZone": {
      return restoreTimeZone(services, inverse, eventId);
    }
    case "RestoreProfileEntry": {
      return services.profile.restoreFactIfUnchanged({
        change: inverse.change,
        entry: inverse.entry,
        eventId,
        limits: services.profileLimits,
      });
    }
    case "ReopenOpenLoop": {
      return services.notes
        .reopenOpenLoop({
          ...closedOpenLoopOf(inverse),
          eventId,
          earlier: openOpenLoopOf(inverse),
        })
        .pipe(Effect.map(({ _tag }) => _tag === "Reopened"));
    }
    case "RestoreNote": {
      return services.notes.restoreIfUnchanged(inverse, eventId);
    }
    case "RemoveNote": {
      return services.notes.removeIfUnchanged(inverse, eventId);
    }
    case "RestoreReplacedNote": {
      return services.notes.restoreReplacedIfUnchanged(inverse, eventId);
    }
    case "RemoveFollowUpHabit": {
      return services.followUpHabits.remove(inverse.habitId);
    }
    case "RestoreEntries": {
      return services.routines.restoreEntriesIfUnchanged(inverse.changes);
    }
    case "RestorePreference": {
      return services.preferences
        .restoreIfUnchanged({
          key: inverse.key,
          earlier: Option.fromUndefinedOr(inverse.earlier),
          after: inverse.after,
          eventId,
        })
        .pipe(
          Effect.tap((restored) =>
            restored && inverse.briefMoved === true
              ? moveBriefBackWithQuietHours(services, inverse, eventId)
              : Effect.void
          )
        );
    }
    case "RestoreStyleRules": {
      return services.profile.restoreStyleRulesIfUnchanged({
        removedAgain: inverse.removedAgain,
        putBack: inverse.putBack,
        styleRuleIdsAfter: inverse.styleRuleIdsAfter,
        eventId,
      });
    }
    case "DeleteRoutine": {
      return services.routines
        .deleteIfUnchanged({
          routineId: inverse.routineId,
          changedAt: inverse.changedAt,
          eventId,
        })
        .pipe(Effect.map(Option.isSome));
    }
    case "RestoreRoutine": {
      return services.routines.restoreIfUnchanged({ ...inverse, eventId });
    }
    case "RestoreGoalPlan": {
      return services.goalPlans.restoreIfUnchanged({ ...inverse, eventId });
    }
    case "RestorePlannedJob": {
      return services.plannedJobs.putBackIfUnchanged(inverse, eventId);
    }
    case "RestoreWorkLogEntries": {
      return services.workLog.restoreIfUnchanged(inverse);
    }
    case "RestoreCoaching": {
      return restoreCoaching(services, inverse, eventId);
    }
    default: {
      return inverse satisfies never;
    }
  }
};

const putBackPart = (
  services: UndoToolServices,
  eventId: string,
  inverse: LocalInverse | PageInverse
): Effect.Effect<boolean, unknown> =>
  isPageInverse(inverse)
    ? putPageBack(services.billyPages, inverse)
    : runLocalInverse(services, eventId, inverse);

const reversesServiceChange = (recorded: Option.Option<RecordedUndo>) =>
  Option.isSome(recorded) &&
  recorded.value.inverse._tag === "ReverseServiceChange";

const runInverse = Effect.fnUntraced(function* runInverse(
  services: UndoToolServices,
  eventId: string,
  { inverse }: RecordedUndo
) {
  if (inverse._tag === "ReverseServiceChange") {
    yield* reverseServiceChange(services.mcp, eventId, inverse);
    return 0;
  }
  const parts = isSetInverse(inverse) ? partsOfSet(inverse) : [inverse];
  const putBack = yield* Effect.forEach(parts, (part) =>
    putBackPart(services, eventId, part)
  ).pipe(
    Effect.mapError(() => new ToolFailed({ message: undoNotCompletedMessage }))
  );
  if (!putBack.includes(true)) {
    return yield* new ToolFailed({
      message: changedSinceMessage,
      reasonForOwner: "The change was changed again after it was made",
    });
  }
  return putBack.filter((done) => !done).length;
});

interface ResolvedUndo {
  readonly itemId: string;
  readonly waitingSend: Option.Option<OutboxSend>;
  readonly recorded: Option.Option<RecordedUndo>;
  readonly label: string | undefined;
}

const queuedSendOf = (
  { outbox }: Pick<UndoToolServices, "outbox">,
  itemId: string
) =>
  Option.match(sendIdOfOfferId(itemId.trim()), {
    onNone: () => Effect.succeedNone,
    onSome: outbox.find,
  });

const undoOfSentSend = Effect.fnUntraced(function* undoOfSentSend(
  services: Pick<UndoToolServices, "undos" | "outbox">,
  itemId: string
) {
  const send = yield* queuedSendOf(services, itemId);
  return Option.isNone(send)
    ? Option.none<RecordedUndo>()
    : yield* services.undos.ofCall(send.value.eventId, send.value.toolCallId);
});

const recordedUndoOf = (
  services: Pick<UndoToolServices, "undos" | "outbox">,
  itemId: string
) =>
  Option.match(sequenceOfReceiptItemId(itemId), {
    onNone: () => undoOfSentSend(services, itemId),
    onSome: (sequence) => services.undos.find(sequence).pipe(Effect.orDie),
  });

const stopWaitingSend = Effect.fnUntraced(function* stopWaitingSend(
  { outbox }: Pick<UndoToolServices, "outbox">,
  itemId: string,
  { sendId }: OutboxSend
) {
  if (!(yield* outbox.cancel(sendId, null))) {
    return yield* new ToolFailed({ message: undoNotCompletedMessage });
  }
  return {
    undone: true as const,
    itemId,
    putBack: "Waiting call stopped" as const,
    undoneTool: callMcpToolToolName,
  };
});

export const undoReceiptItemTool = (
  services: UndoToolServices,
  eventId: string
) =>
  recordedTool<
    typeof UndoInput.Type,
    typeof UndoOutput.Type,
    unknown,
    ResolvedUndo
  >(
    {
      eventId,
      progress: services.progress,
      redactor: services.redactor,
    },
    {
      name: undoReceiptItemToolName,
      decidingValues: ({ itemId }) =>
        Effect.succeed(targetArguments("itemId", [itemId], [])),
      callClass: "Lasting",
      ownerTap: "UnlessInOwnerWords",
      change: changing("undo of a change"),
      fixTarget: {
        keyOf: ({ itemId }) => itemId.trim(),
        isMiss: (message) => message === unknownReceiptItemMessage,
        coversEveryTry: true,
      },
      changeResultOf: () => "changed_nothing",
      hasExternalEffectOf: ({ itemId }) =>
        recordedUndoOf(services, itemId).pipe(
          Effect.map(reversesServiceChange)
        ),
      resolve: Effect.fnUntraced(function* resolveItem({ itemId }) {
        const waitingSend = Option.filter(
          yield* queuedSendOf(services, itemId),
          ({ state }) => state === "waiting"
        );
        const recorded = yield* recordedUndoOf(services, itemId);
        const label = Option.isNone(recorded)
          ? undefined
          : yield* undoTargetLabelOf(services, recorded.value.inverse);
        return { itemId, waitingSend, recorded, label };
      }),
      targetLabel: ({ label }) => (label === undefined ? {} : { ran: label }),
      approvalSummary: ({ recorded }) =>
        Option.match(recorded, {
          onNone: () => "Undo a change",
          onSome: ({ inverse }) => undoApprovalSummaryOf(inverse),
        }),
      ability: {
        group: "Undo",
        hint: 'Undo one change when the Owner asks for it in words, such as "undo that".',
      },
      description:
        "Undo one change: code puts back the state from before that change and nothing else. Fails with a message, and changes nothing, when the id is unknown, the item was already undone, or the state changed after the change, for example when the Schedule already fired. For a change of several records, it puts back each one that did not change since, and says how many stayed.",
      inputSchema: UndoInput,
      undoneItemsOf,
      failureMessage: undoNotCompletedMessage,
      work: Effect.fnUntraced(function* undoEffect({
        itemId,
        waitingSend,
        recorded,
      }) {
        if (Option.isSome(waitingSend)) {
          return yield* stopWaitingSend(services, itemId, waitingSend.value);
        }
        if (Option.isNone(recorded) || !recorded.value.offered) {
          return yield* new ToolFailed({ message: unknownReceiptItemMessage });
        }
        if (recorded.value.undone) {
          return yield* new ToolFailed({ message: alreadyUndoneMessage });
        }
        const stays = yield* runInverse(services, eventId, recorded.value);
        yield* services.undos
          .markUndone(recorded.value.itemSequence)
          .pipe(Effect.orDie);
        return {
          undone: true as const,
          itemId,
          ...putBackOf(recorded.value, stays),
        };
      }),
    }
  );

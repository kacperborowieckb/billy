import { Effect, Option, Schema } from "effect";

import { reverseServiceChange } from "../mcp/mcp-service-undo.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { Notes } from "../notes/notes.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { TurnProgress } from "../personal-agent/turn-progress.ts";
import type { OwnerPreferences } from "../preferences/owner-preferences.ts";
import type { Profile, ProfileLimits } from "../profile/profile.ts";
import { entryChangeKindOf } from "../routine/entry-state.ts";
import type { Routines } from "../routine/routines.ts";
import type { Schedules } from "../schedule/schedules.ts";
import type { Redactor } from "../tracing/redactor.ts";
import { sequenceOfReceiptItemId } from "./change-undos.ts";
import type { RecordedUndo, ChangeUndos } from "./change-undos.ts";
import { moveBriefBackWithQuietHours } from "./quiet-hours-brief-undo.ts";
import type { QuietHoursBriefServices } from "./quiet-hours-brief-undo.ts";
import {
  reversedChangeWordsOf,
  undoApprovalSummaryOf,
} from "./reversed-change.ts";
import { changing } from "./tool-change.ts";
import type { UndoneItem } from "./tool-change.ts";
import { closedOpenLoopOf, openOpenLoopOf } from "./undo-inverse-state.ts";
import type { InverseServices } from "./undo-inverse-state.ts";
import type { UndoInverse } from "./undo-inverse.ts";
import { undoTargetLabelOf } from "./undo-target-label.ts";
import type { UndoLabelServices } from "./undo-target-label.ts";

export const undoReceiptItemToolName = "undo_receipt_item";

export const undoPutBackWords = [
  "Schedule cancelled",
  "Reminder put back",
  "Scheduled Task put back",
  "Schedule put back",
  "Time zone put back",
  "Profile put back",
  "Open Loop opened again",
  "Note put back",
  "Note removed",
  "Log removed",
  "Entry put back",
  "Correction removed",
  "Log back to draft",
  "Quiet Hours put back",
  "Budget put back",
  "Identity Preset put back",
  "Mute put back",
  "Style rules put back",
  "Routine removed",
  "Routine put back",
  "Coaching put back",
  "Service change reversed",
] as const;

export const unknownReceiptItemMessage = `No change that can still be undone has this id, so nothing was put back. Use an id from the list of changes that can be undone in the Turn context. Never guess an id.`;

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
      description:
        "The id of the change to undo, from the list of changes that can be undone in the Turn context.",
    })
  ),
});

const UndoOutput = Schema.Struct({
  undone: Schema.Literal(true),
  itemId: Schema.String,
  putBack: Schema.Literals(undoPutBackWords),
  undoneTool: Schema.String,
});

const decodeOutput = Schema.decodeUnknownOption(UndoOutput);

const undoneItemsOf = (output: unknown): readonly UndoneItem[] =>
  Option.match(decodeOutput(output), {
    onNone: () => [],
    onSome: ({ itemId, putBack, undoneTool }) => [
      {
        ownerLine: `Undone: ${putBack}`,
        undoneAs: `${putBack} (${itemId})`,
        undoneTool,
      },
    ],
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
  readonly progress: TurnProgress["Service"];
  readonly redactor: Redactor["Service"];
}

const putBackWordsOfPreference = {
  quiet_hours: "Quiet Hours put back",
  proactive_message_budget: "Budget put back",
  identity_preset: "Identity Preset put back",
  muted_proactive_messages: "Mute put back",
} as const;

const putBackWordsOfEntryChange = {
  logged: "Log removed",
  deleted: "Entry put back",
  corrected: "Correction removed",
  confirmed: "Log back to draft",
} as const;

const putBackWordsOf = ({
  inverse,
}: RecordedUndo): (typeof undoPutBackWords)[number] => {
  switch (inverse._tag) {
    case "CancelSchedule": {
      return "Schedule cancelled";
    }
    case "RestoreSchedule": {
      return `${inverse.kind} put back`;
    }
    case "RestoreScheduleEdit": {
      return "Schedule put back";
    }
    case "RestoreTimeZone": {
      return "Time zone put back";
    }
    case "RestoreProfileEntry": {
      return "Profile put back";
    }
    case "ReopenOpenLoop": {
      return "Open Loop opened again";
    }
    case "RestoreNote": {
      return "Note put back";
    }
    case "RemoveNote": {
      return "Note removed";
    }
    case "RestoreEntries": {
      return putBackWordsOfEntryChange[entryChangeKindOf(inverse.changes)];
    }
    case "RestorePreference": {
      return putBackWordsOfPreference[inverse.key];
    }
    case "RestoreStyleRules": {
      return "Style rules put back";
    }
    case "DeleteRoutine": {
      return "Routine removed";
    }
    case "RestoreRoutine": {
      return "Routine put back";
    }
    case "RestoreCoaching": {
      return "Coaching put back";
    }
    case "ReverseServiceChange": {
      return "Service change reversed";
    }
    default: {
      return inverse satisfies never;
    }
  }
};

const putBackOf = (recorded: RecordedUndo) => ({
  putBack: putBackWordsOf(recorded),
  undoneTool: reversedChangeWordsOf(recorded.inverse).tool,
});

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

type LocalInverse = Exclude<UndoInverse, { _tag: "ReverseServiceChange" }>;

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
    case "RestoreCoaching": {
      return restoreCoaching(services, inverse, eventId);
    }
    default: {
      return inverse satisfies never;
    }
  }
};

const reversesServiceChange = (recorded: Option.Option<RecordedUndo>) =>
  Option.isSome(recorded) &&
  recorded.value.inverse._tag === "ReverseServiceChange";

const runInverse = Effect.fnUntraced(function* runInverse(
  services: UndoToolServices,
  eventId: string,
  { inverse }: RecordedUndo
) {
  if (inverse._tag === "ReverseServiceChange") {
    return yield* reverseServiceChange(services.mcp, eventId, inverse);
  }
  const done = yield* runLocalInverse(services, eventId, inverse).pipe(
    Effect.mapError(() => new ToolFailed({ message: undoNotCompletedMessage }))
  );
  if (!done) {
    return yield* new ToolFailed({
      message: changedSinceMessage,
      reasonForOwner: "The change was changed again after it was made",
    });
  }
});

interface ResolvedUndo {
  readonly itemId: string;
  readonly recorded: Option.Option<RecordedUndo>;
  readonly label: string | undefined;
}

const recordedUndoOf = (
  { undos }: Pick<UndoToolServices, "undos">,
  itemId: string
) =>
  Option.match(sequenceOfReceiptItemId(itemId), {
    onNone: () => Effect.succeedNone,
    onSome: (sequence) => undos.find(sequence).pipe(Effect.orDie),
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
      riskClass: "change",
      change: changing("undo of a change"),
      namesOnlyDeniedCalls: true,
      changeResultOf: () => "changed_nothing",
      hasExternalEffectOf: ({ itemId }) =>
        recordedUndoOf(services, itemId).pipe(
          Effect.map(reversesServiceChange)
        ),
      resolve: Effect.fnUntraced(function* resolveItem({ itemId }) {
        const recorded = yield* recordedUndoOf(services, itemId);
        const label = Option.isNone(recorded)
          ? undefined
          : yield* undoTargetLabelOf(services, recorded.value.inverse);
        return { itemId, recorded, label };
      }),
      targetLabel: ({ label }) => (label === undefined ? {} : { ran: label }),
      approvalSummary: ({ recorded }) =>
        Option.match(recorded, {
          onNone: () => "Undo a change",
          onSome: ({ inverse }) => undoApprovalSummaryOf(inverse),
        }),
      description:
        'Undo one change: code puts back the state from before that change and nothing else. Give the id from the list of changes that can be undone in the Turn context. Use it when the Owner asks in words to undo a change, also one that the Owner asked for and that has no Receipt line, for example "undo that". In a Turn that read text from outside, a safety check decides if the Owner asked for the undo. Fails with a message, and changes nothing, when the id is unknown, the item was already undone, or the state changed after the change, for example when the Schedule already fired. Say that it is undone only after it succeeded.',
      inputSchema: UndoInput,
      undoneItemsOf,
      failureMessage: undoNotCompletedMessage,
      work: Effect.fnUntraced(function* undoEffect({ itemId, recorded }) {
        if (Option.isNone(recorded) || !recorded.value.listed) {
          return yield* new ToolFailed({ message: unknownReceiptItemMessage });
        }
        if (recorded.value.undone) {
          return yield* new ToolFailed({ message: alreadyUndoneMessage });
        }
        yield* runInverse(services, eventId, recorded.value);
        yield* services.undos
          .markUndone(recorded.value.itemSequence)
          .pipe(Effect.orDie);
        return {
          undone: true as const,
          itemId,
          ...putBackOf(recorded.value),
        };
      }),
    }
  );

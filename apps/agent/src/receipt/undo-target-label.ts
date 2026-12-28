import { DateTime, Effect, Option, Schema } from "effect";

import {
  deletedSeveralPages,
  pageIdsOfDelete,
} from "../billy-page/page-delete.ts";
import { contactDetailWords } from "../contact-details/contact-detail-names.ts";
import { mcpTargetTextOf } from "../mcp/mcp-target-label.ts";
import type { McpToolServices } from "../mcp/mcp-tool-services.ts";
import { followUpHabitText } from "../night-review/follow-up-habit-words.ts";
import {
  noProactiveMutes,
  ProactiveMutesSchema,
} from "../proactive/proactive-mutes.ts";
import { routineIdsOfEntryChanges } from "../routine/entry-state.ts";
import { cancelledSetNameOf } from "../schedule/cancelled-kinds.ts";
import { actionOfColumns } from "../schedule/schedule-action.ts";
import type { ScheduleFields } from "../schedule/schedule-edits.ts";
import { scheduleTargetText } from "../schedule/schedule-target-label.ts";
import { namedTimeZone } from "../time/time-zone.ts";
import { isPageInverse } from "./page-inverse.ts";
import type { PageInverse } from "./page-inverse.ts";
import { earlierTimeZoneText } from "./reversed-change.ts";
import { earlierPreferenceText } from "./reversed-preference.ts";
import { isSetInverse, recordCountOf, reversesSeveral } from "./set-inverse.ts";
import type { SetInverse } from "./set-inverse.ts";
import { targetTitle, targetTitles } from "./target-label.ts";
import { isNoteInverse } from "./undo-inverse-state.ts";
import type { InverseServices, NoteInverse } from "./undo-inverse-state.ts";
import type { UndoInverse } from "./undo-inverse.ts";

export interface UndoLabelServices extends InverseServices {
  readonly mcp: Pick<McpToolServices, "catalog">;
  readonly ownerTimeZone: Effect.Effect<Option.Option<DateTime.TimeZone.Named>>;
}

const scheduleLabelOf = Effect.fnUntraced(function* scheduleLabelOf(
  { schedules, ownerTimeZone }: UndoLabelServices,
  scheduleId: string
) {
  const stored = yield* schedules.byId(scheduleId);
  const timeZone = Option.getOrElse(yield* ownerTimeZone, () =>
    DateTime.zoneMakeOffset(0)
  );
  return Option.getOrUndefined(
    Option.map(stored, ({ action, nextDueAt, repeat }) =>
      scheduleTargetText({
        action,
        dueAt: nextDueAt,
        timeZone: repeat?.timeZone ?? timeZone,
      })
    )
  );
});

const restoredScheduleLabelOf = Effect.fnUntraced(
  function* restoredScheduleLabelOf(
    { ownerTimeZone }: UndoLabelServices,
    { action, text, nextDueAt, recurrenceTimeZone }: ScheduleFields
  ) {
    const repeatZone = Option.fromNullishOr(recurrenceTimeZone).pipe(
      Option.flatMap(namedTimeZone)
    );
    const fallbackZone = Option.getOrElse(yield* ownerTimeZone, () =>
      DateTime.zoneMakeOffset(0)
    );
    return scheduleTargetText({
      action: actionOfColumns({ action, text }),
      dueAt: DateTime.makeUnsafe(nextDueAt),
      timeZone: Option.getOrElse(repeatZone, () => fallbackZone),
    });
  }
);

const routineLabelOfId = ({ routines }: UndoLabelServices, routineId: string) =>
  routines
    .byId(routineId)
    .pipe(
      Effect.map((stored) =>
        Option.getOrUndefined(
          Option.map(stored, ({ name }) => targetTitle(name))
        )
      )
    );

const routineLabelsOfIds = (
  services: UndoLabelServices,
  routineIds: readonly string[]
) =>
  Effect.forEach(routineIds, (routineId) =>
    services.routines.byId(routineId)
  ).pipe(
    Effect.map((stored) => {
      const names = stored.flatMap((routine) =>
        Option.isSome(routine) ? [routine.value.name] : []
      );
      return names.length === 0 ? undefined : `log in ${targetTitles(names)}`;
    })
  );

const decodeMutes = Schema.decodeUnknownOption(
  Schema.fromJsonString(ProactiveMutesSchema)
);

const mutesOf = (stored: string | undefined) =>
  Option.getOrElse(decodeMutes(stored), () => noProactiveMutes);

const inOnlyOne = (
  first: readonly string[],
  second: readonly string[]
): readonly string[] => [
  ...first.filter((value) => !second.includes(value)),
  ...second.filter((value) => !first.includes(value)),
];

type PreferenceInverse = Extract<UndoInverse, { _tag: "RestorePreference" }>;

export const changedMutesOf = ({ earlier, after }: PreferenceInverse) => {
  const before = mutesOf(earlier?.value);
  const changed = mutesOf(after.value);
  return {
    openLoopIds: inOnlyOne(before.openLoopIds, changed.openLoopIds),
    goalPlanIds: inOnlyOne(before.goalPlanIds, changed.goalPlanIds),
    kinds: inOnlyOne(before.kinds, changed.kinds),
  };
};

const muteLabelOf = Effect.fnUntraced(function* muteLabelOf(
  { notes, goalPlans }: UndoLabelServices,
  inverse: PreferenceInverse
) {
  const { openLoopIds, goalPlanIds, kinds } = changedMutesOf(inverse);
  const loops = yield* notes.byIds(openLoopIds);
  const goals = (yield* goalPlans.list).filter(({ goalPlanId }) =>
    goalPlanIds.includes(goalPlanId)
  );
  const named = [
    ...goals.map(({ goal }) => `messages about the goal ${targetTitle(goal)}`),
    ...loops.map(({ text }) => targetTitle(text)),
    ...kinds.map((kind) => `all Open Loops of kind ${targetTitle(kind)}`),
  ];
  return named.length === 0 ? undefined : named.join(", ");
});

const namesNoTarget = (
  inverse: Exclude<UndoInverse, PageInverse>
): inverse is Extract<
  UndoInverse,
  {
    _tag: "RestoreCoaching" | "RestorePlannedJob" | "RestoreWorkLogEntries";
  }
> =>
  inverse._tag === "RestoreCoaching" ||
  inverse._tag === "RestorePlannedJob" ||
  inverse._tag === "RestoreWorkLogEntries";

const setLabelOf = (inverse: SetInverse) => {
  const count = recordCountOf(inverse);
  switch (inverse._tag) {
    case "RestoreSchedule": {
      const { kind, more = [] } = inverse;
      return `${count} ${cancelledSetNameOf([kind, ...more.map((part) => part.kind)])}`;
    }
    case "ReopenOpenLoop": {
      return `${count} Open Loops`;
    }
    case "RestoreProfileEntry": {
      return `${count} facts`;
    }
    default: {
      return inverse satisfies never;
    }
  }
};

const pageLabelOf = ({ billyPages }: UndoLabelServices, inverse: PageInverse) =>
  inverse._tag === "RestorePage" && deletedSeveralPages(inverse)
    ? Effect.succeed(`${pageIdsOfDelete(inverse).length} pages`)
    : billyPages
        .currentNameOf(inverse.pageId)
        .pipe(
          Effect.map((page) =>
            Option.getOrUndefined(
              Option.map(page, ({ name }) => targetTitle(name))
            )
          )
        );

const noteLabelOf = (
  { notes }: UndoLabelServices,
  inverse: NoteInverse
): Effect.Effect<string | undefined, unknown> => {
  switch (inverse._tag) {
    case "ReopenOpenLoop": {
      return notes
        .byIds([inverse.noteId])
        .pipe(
          Effect.map(([note]) =>
            note === undefined ? undefined : targetTitle(note.text)
          )
        );
    }
    case "RestoreNote": {
      return Effect.succeed(targetTitle(inverse.earlier.text));
    }
    case "RemoveNote": {
      return Effect.succeed(targetTitle(inverse.after.text));
    }
    case "RestoreReplacedNote": {
      return Effect.succeed(targetTitle(inverse.text));
    }
    default: {
      return inverse satisfies never;
    }
  }
};

const labelOfInverse = (
  services: UndoLabelServices,
  inverse: Exclude<UndoInverse, PageInverse>
): Effect.Effect<string | undefined, unknown> => {
  if (namesNoTarget(inverse)) {
    return Effect.succeed(undefined);
  }
  if (isNoteInverse(inverse)) {
    return noteLabelOf(services, inverse);
  }
  switch (inverse._tag) {
    case "CancelSchedule":
    case "RestoreSchedule": {
      return scheduleLabelOf(services, inverse.scheduleId);
    }
    case "RestoreScheduleEdit": {
      return restoredScheduleLabelOf(services, inverse.earlier);
    }
    case "RestoreTimeZone": {
      return Effect.succeed(earlierTimeZoneText(inverse));
    }
    case "RestoreProfileEntry": {
      return Effect.succeed(targetTitle(inverse.entry.text));
    }
    case "RestoreContactDetail": {
      return Effect.succeed(contactDetailWords[inverse.name]);
    }
    case "RemoveFollowUpHabit": {
      return Effect.succeed(targetTitle(followUpHabitText(inverse)));
    }
    case "RestoreEntries": {
      return routineLabelsOfIds(
        services,
        routineIdsOfEntryChanges(inverse.changes)
      );
    }
    case "RestorePreference": {
      return inverse.key === "muted_proactive_messages"
        ? muteLabelOf(services, inverse)
        : Effect.succeed(earlierPreferenceText(inverse));
    }
    case "DeleteRoutine": {
      return routineLabelOfId(services, inverse.routineId);
    }
    case "RestoreRoutine": {
      return Effect.succeed(targetTitle(inverse.earlier.name));
    }
    case "RestoreGoalPlan": {
      return Effect.succeed(targetTitle(inverse.earlier.goal));
    }
    case "RestoreStyleRules": {
      return services.profile.read.pipe(
        Effect.map((entries) => {
          const texts = [
            ...inverse.putBack,
            ...entries.filter(({ entryId }) =>
              inverse.removedAgain.includes(entryId)
            ),
          ]
            .map(({ text }) => text)
            .toSorted((first, second) => first.localeCompare(second));
          return texts.length === 0 ? undefined : targetTitles(texts);
        })
      );
    }
    case "ReverseServiceChange": {
      return Effect.succeed(
        mcpTargetTextOf(services.mcp.catalog, inverse.catalogId)
      );
    }
    default: {
      return inverse satisfies never;
    }
  }
};

const labelOf = (
  services: UndoLabelServices,
  inverse: UndoInverse
): Effect.Effect<string | undefined, unknown> => {
  if (isPageInverse(inverse)) {
    return pageLabelOf(services, inverse);
  }
  return isSetInverse(inverse) && reversesSeveral(inverse)
    ? Effect.succeed(setLabelOf(inverse))
    : labelOfInverse(services, inverse);
};

export const undoTargetLabelOf = (
  services: UndoLabelServices,
  inverse: UndoInverse
): Effect.Effect<string | undefined> =>
  labelOf(services, inverse).pipe(
    Effect.orElseSucceed((): string | undefined => undefined)
  );

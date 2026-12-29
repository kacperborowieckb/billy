import type { JSONValue } from "ai";
import { DateTime, Effect, Option } from "effect";

import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import {
  noTimeZoneForRoutineMessage,
  resolveRoutineCall,
  routineNotChangedMessage,
} from "./change-routine-input.ts";
import {
  changeRoutineInputOf,
  shownRoutineInputOf,
} from "./change-routine-values.ts";
import type { ChangeRoutineCall } from "./change-routine-values.ts";
import { setCoaching } from "./coaching-call.ts";
import { withCoachingUndo } from "./coaching-undo.ts";
import { confirmOnlyFromTapMessage, entryCallsOf } from "./entry-calls.ts";
import {
  changeOfCall,
  notCurrentFailure,
  refusedFailure,
  sourceTrustOf,
  stateChangeKindOf,
} from "./routine-call-outcomes.ts";
import {
  checkInText,
  coachingLineOf,
  ownerCallLineOf,
  routineCallSummary,
  routineCardOf,
  routineCodeCardOf,
} from "./routine-card.ts";
import {
  routineDecidingValues,
  routineValuesNeededOf,
} from "./routine-deciding-values.ts";
import { replacesEveryWrittenLabel } from "./routine-labels.ts";
import type { EntryWords } from "./routine-owner-words.ts";
import { listedRoutineOf, routineLabelOf } from "./routine-presentation.ts";
import {
  changeResultOf,
  changeSavedOf,
  coachingSavedOf,
  savedItemsOf,
  setUpSavedOf,
} from "./routine-receipt.ts";
import { routineBeforeChangeOf } from "./routine-restore.ts";
import { routineTargetLabelOf } from "./routine-target-label.ts";
import { routineTargetState } from "./routine-target-state.ts";
import type { RoutineTarget } from "./routine-target.ts";
import { routinesToolName } from "./routine-tool-names.ts";
import type { RoutineChangeOp } from "./routine-tool-names.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import type { StoredRoutine } from "./routines.ts";
import { addedFieldTypes } from "./tracker-fields.ts";

export {
  confirmOnlyFromTapMessage,
  noTimeZoneForRoutineMessage,
  routineNotChangedMessage,
};

const workOf = (
  services: RoutineToolServices,
  eventId: string,
  words: EntryWords
) => {
  const { routines, undos } = services;
  const { ownerWords } = words;
  const { log, correct, deleteEntry, confirm } = entryCallsOf(
    services,
    eventId,
    words
  );

  const setUp = Effect.fnUntraced(function* setUp(
    target: Extract<RoutineTarget, { readonly op: "set_up" }>,
    call: WorkCall
  ) {
    const { toolCallId } = call;
    const { routine, alreadySet } = yield* routines.setUp({
      ...target,
      trustLevel: sourceTrustOf(call, target, ownerWords),
      sourceEventId: eventId,
    });
    if (!alreadySet) {
      yield* undos
        .record({
          eventId,
          toolCallId,
          inverse: {
            _tag: "DeleteRoutine",
            routineId: routine.routineId,
            changedAt: routine.changedAt,
          },
        })
        .pipe(Effect.orDie);
    }
    const checkIn = checkInText(routine.checkIn);
    return {
      routineId: routine.routineId,
      name: routineLabelOf(routine),
      checkIn,
      alreadySet,
      ...(alreadySet ? {} : setUpSavedOf(call, routine, checkIn)),
    };
  });

  const recordRestore = Effect.fnUntraced(function* recordRestore(
    { toolCallId }: WorkCall,
    before: StoredRoutine,
    after: StoredRoutine
  ) {
    const timeZone = yield* services.ownerTimeZone;
    yield* undos
      .record({
        eventId,
        toolCallId,
        inverse: {
          _tag: "RestoreRoutine",
          routineId: after.routineId,
          version: after.version,
          earlier: routineBeforeChangeOf(before),
          timeZone: Option.match(timeZone, {
            onNone: () => "",
            onSome: DateTime.zoneToString,
          }),
        },
      })
      .pipe(Effect.orDie);
  });

  const coaching = Effect.fnUntraced(function* coaching(
    target: Extract<RoutineTarget, { readonly op: "coaching" }>,
    call: WorkCall
  ) {
    const output = yield* withCoachingUndo(
      { preferences: services.coaching.preferences, undos },
      { eventId, toolCallId: call.toolCallId },
      {
        change: target,
        run: setCoaching(services.coaching.preferences, target, eventId),
      }
    );
    return { ...output, ...coachingSavedOf(call, coachingLineOf(target)) };
  });

  const change = Effect.fnUntraced(function* change(
    target: Extract<RoutineTarget, { readonly op: "change" }>,
    call: WorkCall
  ) {
    const changed = yield* routines.change({
      routineId: target.routine.routineId,
      expectedVersion: target.routine.version,
      change: target.change,
      timeZone: target.timeZone,
      trustLevel: sourceTrustOf(call, target, ownerWords),
      replacesEveryWrittenLabel: replacesEveryWrittenLabel(target),
      sourceEventId: eventId,
    });
    switch (changed._tag) {
      case "RoutineGone":
      case "StaleVersion": {
        return yield* notCurrentFailure(changed);
      }
      case "Refused": {
        return yield* refusedFailure(changed.problems);
      }
      case "Changed": {
        yield* recordRestore(call, changed.before, changed.routine);
        return {
          changed: listedRoutineOf(changed.routine),
          ...changeSavedOf(call, changed.routine, { _tag: "Changed" }),
        };
      }
      default: {
        return changed satisfies never;
      }
    }
  });

  const setState = Effect.fnUntraced(function* setState(
    target: Extract<
      RoutineTarget,
      { readonly op: "pause" | "hold" | "resume" }
    >,
    call: WorkCall
  ) {
    const set = yield* routines.setState({
      routineId: target.routine.routineId,
      expectedVersion: target.routine.version,
      trustLevel: sourceTrustOf(call, target, ownerWords),
      sourceEventId: eventId,
      next:
        target.op === "hold"
          ? { state: "held", until: target.until }
          : { state: target.op === "pause" ? "paused" : "active" },
    });
    if (set._tag !== "StateSet") {
      return yield* notCurrentFailure(set);
    }
    yield* recordRestore(call, target.routine, set.routine);
    return {
      changed: listedRoutineOf(set.routine),
      ...changeSavedOf(call, set.routine, stateChangeKindOf(target)),
    };
  });

  return (
    target: RoutineTarget,
    call: WorkCall
  ): Effect.Effect<JSONValue, unknown> => {
    switch (target.op) {
      case "set_up": {
        return setUp(target, call);
      }
      case "log": {
        return log(target, call);
      }
      case "correct": {
        return correct(target, call);
      }
      case "delete_entry": {
        return deleteEntry(target, call);
      }
      case "confirm": {
        return confirm(target, call);
      }
      case "change": {
        return change(target, call);
      }
      case "pause":
      case "hold":
      case "resume": {
        return setState(target, call);
      }
      case "coaching": {
        return coaching(target, call);
      }
      default: {
        return target satisfies never;
      }
    }
  };
};

const opsThatWaitForATap: ReadonlySet<RoutineChangeOp> = new Set([
  "delete_entry",
  "confirm",
]);

const undoableOps: ReadonlySet<RoutineChangeOp> = new Set(["set_up", "log"]);

const descriptions = {
  set_up: `{name, checkInTime, rhythm?, preset?, unit?, fields?, onlyIfNotLogged?, nudge?, dayMeaning?}: set up a habit from the Owner's own words, such as "help me read 20 minutes a day". checkInTime is HH:mm: with none in the words, pick one, usually 21:00, name it in your reply, and ask nothing more. rhythm is daily, weekdays, {weekdays: [Monday]}, or {everyDays: n}. preset workout_set has exercise, weight, reps, and sets. fields, only for values the Owner wants to track, is [{key, type, unit?, options?}] with type ${addedFieldTypes.join(", ")}. dayMeaning says which day an entry counts for when that is not its local day, such as "the night that ends on the morning of this day".`,
  log: "{entries}: log each entry that the words name, [{routineId, values, period?}]. values has one value for each field key: bench 80x5x3 is {exercise, weight 80, reps 5, sets 3}. With no period (YYYY-MM-DD), code takes today, or yesterday before 04:00. When a Routine or a required value is not clear, ask one question with Choices of log calls.",
  correct: "{entryId, values}: correct an entry.",
  delete_entry: "{entryId}: delete an entry.",
  confirm: "{entryIds}: log drafts. Only from a tap, so offer it as a Choice.",
  change:
    "{routineId, version, name?, checkInTime?, rhythm?, onlyIfNotLogged?, nudge?, addFields?, renameFields?, units?, target?, coachingLevel?, dayMeaning?, pin?, unpin?}: change a Routine. addFields is like fields, renameFields [{key, label}], units [{key, unit}], target {perWeek, field?}. pin [{name, query: {aggregate, field?, where?, derived?}}] and unpin [name] choose the numbers in the app; op describe gives the grammar. null resets target, coachingLevel, or dayMeaning.",
  pause: "{routineId, version}: stop the check-ins until a resume.",
  hold: "{routineId, version, until}: stop the check-ins up to a date, YYYY-MM-DD.",
  resume: "{routineId, version}: start the check-ins again.",
  coaching:
    '{level?, mute?, unmute?}: set the Coaching Level: "coach me harder" is strong, "less tips" is light, "stop coaching" is off, else active. "Less of this" about a suggestion is mute "last"; both also take a list of signal kinds. For one Routine, change its coachingLevel.',
} as const satisfies Record<RoutineChangeOp, string>;

const draftLogDescription =
  "{entries}: log entries as drafts, [{routineId, values, period?}], from what this job found or did for the Owner. values has one value for each field key. Take the ids and the fields from the Owner Context Block. period is YYYY-MM-DD; with none, code takes today. No query counts a draft, and the Owner confirms it in the chat.";

interface RoutineOperation {
  readonly op: RoutineChangeOp;
  readonly description: string;
}

interface RoutineRun {
  readonly eventId: string;
  readonly words: EntryWords;
}

const routineToolOf = (
  services: RoutineToolServices,
  { eventId, words }: RoutineRun,
  { op, description }: RoutineOperation
) => {
  const { ownerWords } = words;
  const { progress, redactor } = services;
  const resolve = resolveRoutineCall(services);
  const shownOf =
    <Shown>(shown: (target: RoutineTarget) => Option.Option<Shown>) =>
    (input: ChangeRoutineCall) =>
      resolve(input).pipe(
        Effect.map(shown),
        Effect.orElseSucceed(() => Option.none<Shown>())
      );
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: routinesToolName,
      callClass: "Undoable",
      change: changeOfCall,
      resolve,
      decidingValues: routineDecidingValues(
        services,
        resolve,
        ownerWords !== undefined
      ),
      approvalSummary: routineCallSummary,
      targetState: routineTargetState,
      targetLabel: routineTargetLabelOf,
      ownerSummaryOf: (input, { trustLevel }) =>
        trustLevel === "owner"
          ? Effect.succeedNone
          : shownOf(routineCardOf)(input),
      shortLineOf: shownOf((target) => Option.some(ownerCallLineOf(target))),
      codeCardOf: shownOf(routineCodeCardOf),
      undoable: () => undoableOps.has(op),
      ...(opsThatWaitForATap.has(op)
        ? { ownerTap: "BeforeEveryRun" as const }
        : {}),
      ownerValuesNeededOf: routineValuesNeededOf(services, resolve),
      createsNew: true,
      savedItemsOf,
      changeResultOf,
      description,
      inputSchema: changeRoutineInputOf(op),
      shownInputSchema: shownRoutineInputOf(op),
      failureMessage: routineNotChangedMessage,
      work: workOf(services, eventId, words),
    }
  );
};

export const changeRoutineTool = (
  services: RoutineToolServices,
  run: RoutineRun,
  op: RoutineChangeOp
) => routineToolOf(services, run, { op, description: descriptions[op] });

export const logDraftEntriesTool = (
  services: RoutineToolServices,
  eventId: string
) =>
  routineToolOf(
    services,
    { eventId, words: { ownerWords: undefined, logsOnlyDrafts: true } },
    { op: "log", description: draftLogDescription }
  );

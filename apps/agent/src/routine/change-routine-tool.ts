import type { JSONValue } from "ai";
import { DateTime, Effect, Option } from "effect";
import type { Schema } from "effect";

import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import {
  ChangeRoutineInput,
  LogEntriesInput,
  noTimeZoneForRoutineMessage,
  resolveRoutineCall,
  routineNotChangedMessage,
} from "./change-routine-input.ts";
import type { ChangeRoutineCall, RoutineOp } from "./change-routine-input.ts";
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
import { changeRoutineToolName } from "./routine-tool-names.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import type { StoredRoutine } from "./routines.ts";

export {
  changeRoutineToolName,
  confirmOnlyFromTapMessage,
  noTimeZoneForRoutineMessage,
  routineNotChangedMessage,
};

const opsThatWaitForATap: ReadonlySet<RoutineOp> = new Set([
  "delete_entry",
  "confirm",
]);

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

interface RoutineToolShape {
  readonly description: string;
  readonly inputSchema: Schema.Codec<ChangeRoutineCall, unknown>;
}

const everyOp: RoutineToolShape = {
  description:
    'Set up, log, and change the Owner\'s Routines from the Owner\'s own words. set_up for a habit, such as "help me read 20 minutes a day": guess a check-in time when none is given, usually 21:00, add fields only for values the Owner wants to track, and ask nothing more. log writes each entry that the words name, such as "ran 5k, read 30 min", with code numbers in the result. With no period, code takes today, or yesterday before 04:00. Use log only when exactly one Routine fits each entry and each required value is in the words; otherwise ask one question with Choices of log calls. correct and delete_entry take an entry id from the log result or routines. change makes a new version. When an entry counts for a day that is not its local day, set the dayMeaning of the Tracker in set_up or change (null resets it), for example "the night that ends on the morning of this day" for sleep logged in the morning. coaching {level?, mute?, unmute?} sets the Coaching Level: "coach me harder" is strong, "less tips" is light, "stop coaching" is off, and active is the default; for one Routine, change its coachingLevel. "Less of this" about a suggestion is coaching mute "last"; mute and unmute also take a list of signal kinds. pin and unpin in change choose the numbers that the app shows for a Routine; the grammar of query is in routines describe. Code adds a Receipt line for a setup; do not repeat it.',
  inputSchema: ChangeRoutineInput,
};

const logOnly: RoutineToolShape = {
  description:
    "Log entries of the Owner's Routines as drafts, from what this job found or did for the Owner. Take the Routine ids and fields from the Owner Context Block. Period is YYYY-MM-DD; with no period, code takes today. No query counts a draft, and the Owner confirms it in the chat.",
  inputSchema: LogEntriesInput,
};

interface RoutineRun {
  readonly eventId: string;
  readonly words: EntryWords;
}

const routineToolOf = (
  services: RoutineToolServices,
  { eventId, words }: RoutineRun,
  { description, inputSchema }: RoutineToolShape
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
      name: changeRoutineToolName,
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
      undoable: ({ op }) => op === "set_up" || op === "log",
      ownerTapOfInput: ({ op }) =>
        opsThatWaitForATap.has(op) ? "BeforeEveryRun" : undefined,
      ownerValuesNeededOf: routineValuesNeededOf(services, resolve),
      createsNew: true,
      savedItemsOf,
      changeResultOf,
      ability: {
        group: "Routines",
        hint: "Run Routines for a habit that the Owner asks help with: set up, log, correct, pause, hold, resume, and change them in the Owner's words, and set the Coaching Level.",
      },
      description,
      inputSchema,
      failureMessage: routineNotChangedMessage,
      work: workOf(services, eventId, words),
    }
  );
};

export const changeRoutineTool = (
  services: RoutineToolServices,
  eventId: string,
  words: EntryWords
) => routineToolOf(services, { eventId, words }, everyOp);

export const logDraftEntriesTool = (
  services: RoutineToolServices,
  eventId: string
) =>
  routineToolOf(
    services,
    { eventId, words: { ownerWords: undefined, logsOnlyDrafts: true } },
    logOnly
  );

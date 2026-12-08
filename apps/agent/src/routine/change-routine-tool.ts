import type { JSONValue } from "ai";
import { DateTime, Effect, Option } from "effect";

import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { entryNewsOf } from "../coaching/entry-news.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import {
  ChangeRoutineInput,
  failWith,
  noTimeZoneForRoutineMessage,
  resolveRoutineCall,
  routineNotChangedMessage,
} from "./change-routine-input.ts";
import type { ChangeRoutineCall, RoutineOp } from "./change-routine-input.ts";
import { setCoaching } from "./coaching-call.ts";
import { withCoachingUndo } from "./coaching-undo.ts";
import {
  changeOfCall,
  checkedValuesTrustOf,
  entryGoneFailure,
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
import { replacesEveryWrittenLabel } from "./routine-labels.ts";
import {
  entrySourceOf,
  entryValuesFoundIn,
  ownerWordsRuleOf,
} from "./routine-owner-words.ts";
import {
  entryOutputOf,
  listedRoutineOf,
  routineLabelOf,
  valuesForModelOf,
} from "./routine-presentation.ts";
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
import { trackerOfRoutine } from "./routine-tracker.ts";
import type { StoredRoutine } from "./routines.ts";
import type { StoredEntry } from "./tracker-entries.ts";

export {
  changeRoutineToolName,
  noTimeZoneForRoutineMessage,
  routineNotChangedMessage,
};

export const confirmOnlyFromTapMessage =
  'confirm runs only from a tap of a "Log this?" Choice. Offer the drafts with a Proposal instead.';

const routineChangeOps: ReadonlySet<RoutineOp> = new Set([
  "set_up",
  "correct",
  "delete_entry",
  "confirm",
  "change",
  "pause",
  "hold",
  "resume",
  "coaching",
]);

const draftsNextStep = (entries: readonly StoredEntry[]) =>
  `These entries are drafts, because this run read text from outside. No query counts them. Offer them with ${makeProposalToolName}: one Choice named "Log this" with the action ${changeRoutineToolName} {"op": "confirm", "values": {"entryIds": ${JSON.stringify(entries.map(({ entryId }) => entryId))}}}.`;

const workOf = (services: RoutineToolServices, eventId: string) => {
  const { routines, undos } = services;

  const setUp = Effect.fnUntraced(function* setUp(
    target: Extract<RoutineTarget, { readonly op: "set_up" }>,
    call: WorkCall
  ) {
    const { toolCallId } = call;
    const { routine, alreadySet } = yield* routines.setUp({
      ...target,
      trustLevel: sourceTrustOf(call, target),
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

  const progressOf = Effect.fnUntraced(function* progressOf(
    entry: StoredEntry
  ) {
    const routine = yield* routines.byId(entry.routineId);
    const tracker = Option.flatMap(routine, trackerOfRoutine);
    if (Option.isNone(routine) || Option.isNone(tracker)) {
      return {};
    }
    const { preferences } = services.coaching;
    const news = yield* entryNewsOf({
      routines,
      routine: routine.value,
      entryId: entry.entryId,
      period: entry.period,
      ownerLevel: yield* preferences.coachingLevel,
      mutedKinds: yield* preferences.mutedCoachingKinds,
    });
    return {
      ...(yield* routines.weekProgress(tracker.value.trackerId, entry.period)),
      ...(news.length === 0 ? {} : { news }),
    };
  });

  const log = Effect.fnUntraced(function* log(
    target: Extract<RoutineTarget, { readonly op: "log" }>,
    call: WorkCall
  ) {
    const logged = yield* routines.log({
      entries: target.entries,
      sourceOf: entrySourceOf(call),
      origin: "words",
      sourceEventId: eventId,
    });
    if (logged._tag === "Refused") {
      return yield* failWith("log", logged.problems);
    }
    const drafts = logged.entries.filter(
      ({ recordState }) => recordState === "draft"
    );
    const confirmed = logged.entries.filter(
      ({ recordState }) => recordState === "confirmed"
    );
    return {
      logged: yield* Effect.forEach(confirmed, (entry) =>
        progressOf(entry).pipe(
          Effect.map((progress) => ({ ...entryOutputOf(entry), ...progress }))
        )
      ),
      drafts: drafts.map(entryOutputOf),
      ...(drafts.length === 0 ? {} : { next: draftsNextStep(drafts) }),
    };
  });

  const correct = Effect.fnUntraced(function* correct(
    target: Extract<RoutineTarget, { readonly op: "correct" }>,
    call: WorkCall
  ) {
    const corrected = yield* routines.correct({
      entryId: target.entry.entryId,
      values: target.values,
      trustLevel: checkedValuesTrustOf(call),
      sourceEventId: eventId,
    });
    switch (corrected._tag) {
      case "EntryGone": {
        return yield* entryGoneFailure();
      }
      case "Refused": {
        return yield* refusedFailure(corrected.problems);
      }
      case "Corrected": {
        return {
          corrected: entryOutputOf(corrected.entry),
          earlierValues: valuesForModelOf(
            corrected.before,
            corrected.before.shownValues
          ),
        };
      }
      default: {
        return corrected satisfies never;
      }
    }
  });

  const deleteEntry = Effect.fnUntraced(function* deleteEntry(
    target: Extract<RoutineTarget, { readonly op: "delete_entry" }>
  ) {
    const deleted = yield* routines.deleteEntry(target.entry.entryId);
    if (Option.isNone(deleted)) {
      return yield* entryGoneFailure();
    }
    return { deleted: entryOutputOf(deleted.value) };
  });

  const confirm = Effect.fnUntraced(function* confirm(
    target: Extract<RoutineTarget, { readonly op: "confirm" }>,
    { ownerApproval }: WorkCall
  ) {
    if (ownerApproval === undefined) {
      return yield* new ToolFailed({ message: confirmOnlyFromTapMessage });
    }
    const confirmed = yield* routines.confirm(
      target.entries.map(({ entryId }) => entryId)
    );
    return { confirmed: confirmed.map(entryOutputOf) };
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
      trustLevel: sourceTrustOf(call, target),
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
      trustLevel: sourceTrustOf(call, target),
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
        return deleteEntry(target);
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

export const changeRoutineTool = (
  services: RoutineToolServices,
  eventId: string
) => {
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
      riskClass: "change",
      change: changeOfCall,
      resolve,
      approvalSummary: routineCallSummary,
      targetState: routineTargetState,
      targetLabel: routineTargetLabelOf,
      ownerSummaryOf: (input, { trustLevel }) =>
        trustLevel === "owner"
          ? Effect.succeedNone
          : shownOf(routineCardOf)(input),
      shortLineOf: shownOf((target) => Option.some(ownerCallLineOf(target))),
      codeCardOf: shownOf(routineCodeCardOf),
      undoable: ({ op }) => op === "set_up",
      changesRoutine: ({ op }) => routineChangeOps.has(op),
      ownerWords: {
        ruleOf: ownerWordsRuleOf,
        valuesFoundIn: (target, ownerWords) =>
          entryValuesFoundIn(services, target, ownerWords),
      },
      marksItsWorkUntrusted: ({ op }) => op === "log",
      createsNew: true,
      savedItemsOf,
      changeResultOf,
      description:
        'Set up, log, and change the Owner\'s Routines from the Owner\'s own words. set_up for a habit, such as "help me read 20 minutes a day": guess a check-in time when none is given, usually 21:00, add fields only for values the Owner wants to track, and ask nothing more. log writes each entry that the words name, such as "ran 5k, read 30 min", with code numbers in the result. With no period, code takes today, or yesterday before 04:00. Use log only when exactly one Routine fits each entry and each required value is in the words; otherwise ask one question with Choices of log calls. correct and delete_entry take an entry id from the log result or routines. change makes a new version. Code adds a Receipt line for a setup; do not repeat it. Say what you did only after it succeeded.',
      inputSchema: ChangeRoutineInput,
      failureMessage: routineNotChangedMessage,
      work: workOf(services, eventId),
    }
  );
};

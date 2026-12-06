import type { JSONValue } from "ai";
import { Effect, Option, Schema } from "effect";

import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import { entryNewsOf } from "../coaching/entry-news.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import { holdsUntrustedContent } from "../notes/note.ts";
import { recordedTool } from "../personal-agent/recorded-tool.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { quotedInLine } from "../receipt/quoted-in-line.ts";
import { changeResultOfRun, changing } from "../receipt/tool-change.ts";
import type {
  ChangeResult,
  SavedItem,
  ToolChange,
} from "../receipt/tool-change.ts";
import {
  ChangeRoutineInput,
  entryGoneReasonForOwner,
  failWith,
  noTimeZoneForRoutineMessage,
  resolveRoutineCall,
  routineGoneReasonForOwner,
  routineNotChangedMessage,
  staleRoutineReasonForOwner,
} from "./change-routine-input.ts";
import type { ChangeRoutineCall, RoutineOp } from "./change-routine-input.ts";
import {
  checkInText,
  routineCallSummary,
  routineCardOf,
} from "./routine-card.ts";
import type { CurrentRoutine } from "./routine-changes.ts";
import {
  entryOutputOf,
  listedRoutineOf,
  routineLabelOf,
  valuesForModelOf,
} from "./routine-presentation.ts";
import type { RoutineTarget } from "./routine-target.ts";
import { changeRoutineToolName } from "./routine-tool-names.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import { trackerOfRoutine } from "./routine-tracker.ts";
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

const SetUpOutput = Schema.Struct({
  routineId: Schema.String,
  name: Schema.String,
  checkIn: Schema.String,
  alreadySet: Schema.Boolean,
});

const decodeSetUpOutput = Schema.decodeUnknownOption(SetUpOutput);

const newSetUpOf = (output: unknown) =>
  Option.filter(
    decodeSetUpOutput(output),
    ({ alreadySet, name }) => !alreadySet && !holdsUntrustedContent(name)
  );

const savedItemsOf = (output: unknown): readonly SavedItem[] =>
  Option.match(newSetUpOf(output), {
    onNone: () => [],
    onSome: ({ routineId, name, checkIn }) => [
      {
        ownerLine: `Routine set: ${quotedInLine(name)}, check-in ${checkIn}`,
        savedAs: `Routine ${routineId}`,
      },
    ],
  });

const changeResultOf = (output: unknown): ChangeResult =>
  Option.isSome(newSetUpOf(output))
    ? "listed_as_saved"
    : changeResultOfRun(output);

const changeOfCall = ({ op }: ChangeRoutineCall): ToolChange => {
  if (op === "set_up") {
    return changing("new Routine");
  }
  if (op === "coaching") {
    return changing("change to coaching");
  }
  return op === "log" || op === "confirm"
    ? changing("Routine log")
    : changing("change to a Routine");
};

const draftsNextStep = (entries: readonly StoredEntry[]) =>
  `These entries are drafts, because this run read text from outside. No query counts them. Offer them with ${makeProposalToolName}: one Choice named "Log this" with the action ${changeRoutineToolName} {"op": "confirm", "values": {"entryIds": ${JSON.stringify(entries.map(({ entryId }) => entryId))}}}.`;

const sourceTrustOf = ({ ownerApproval }: Pick<WorkCall, "ownerApproval">) =>
  ownerApproval?.questionTurn.trustLevel ?? "owner";

const sourceOfLog = ({ markedUntrusted, ownerApproval }: WorkCall) => {
  if (ownerApproval !== undefined) {
    return {
      recordState: "confirmed",
      trustLevel: ownerApproval.questionTurn.trustLevel,
    } as const;
  }
  return markedUntrusted
    ? ({ recordState: "draft", trustLevel: "untrusted" } as const)
    : ({ recordState: "confirmed", trustLevel: "owner" } as const);
};

const notCurrentFailure = (
  current: Exclude<CurrentRoutine, { readonly _tag: "Current" }>
) =>
  new ToolFailed({
    message: routineNotChangedMessage,
    reasonForOwner:
      current._tag === "RoutineGone"
        ? routineGoneReasonForOwner
        : staleRoutineReasonForOwner,
  });

const refusedFailure = (problems: readonly string[]) =>
  new ToolFailed({
    message: `${routineNotChangedMessage} ${problems.join("; ")}`,
  });

const entryGoneFailure = () =>
  new ToolFailed({
    message: routineNotChangedMessage,
    reasonForOwner: entryGoneReasonForOwner,
  });

const workOf = (services: RoutineToolServices, eventId: string) => {
  const { routines, undos } = services;

  const setUp = Effect.fnUntraced(function* setUp(
    target: Extract<RoutineTarget, { readonly op: "set_up" }>,
    { toolCallId, ownerApproval }: WorkCall
  ) {
    const { routine, alreadySet } = yield* routines.setUp({
      ...target,
      trustLevel: sourceTrustOf({ ownerApproval }),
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
    return {
      routineId: routine.routineId,
      name: routineLabelOf(routine),
      checkIn: checkInText(routine.checkIn),
      alreadySet,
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
      ...sourceOfLog(call),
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
      trustLevel: sourceTrustOf(call),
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

  const change = Effect.fnUntraced(function* change(
    target: Extract<RoutineTarget, { readonly op: "change" }>,
    call: WorkCall
  ) {
    const changed = yield* routines.change({
      routineId: target.routine.routineId,
      expectedVersion: target.routine.version,
      change: target.change,
      timeZone: target.timeZone,
      trustLevel: sourceTrustOf(call),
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
        return { changed: listedRoutineOf(changed.routine) };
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
      trustLevel: sourceTrustOf(call),
      sourceEventId: eventId,
      next:
        target.op === "hold"
          ? { state: "held", until: target.until }
          : { state: target.op === "pause" ? "paused" : "active" },
    });
    if (set._tag !== "StateSet") {
      return yield* notCurrentFailure(set);
    }
    return { changed: listedRoutineOf(set.routine) };
  });

  const setCoaching = Effect.fnUntraced(function* setCoaching(
    target: Extract<RoutineTarget, { readonly op: "coaching" }>
  ) {
    const { preferences } = services.coaching;
    if (target.level !== undefined) {
      yield* preferences.setCoachingLevel(target.level, eventId);
    }
    if (target.mute.length > 0 || target.unmute.length > 0) {
      yield* preferences.changeCoachingMutes(target, eventId);
    }
    return {
      coachingLevel: yield* preferences.coachingLevel,
      mutedSignalKinds: yield* preferences.mutedCoachingKinds,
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
        return setCoaching(target);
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
  return recordedTool(
    { eventId, progress, redactor },
    {
      name: changeRoutineToolName,
      riskClass: "change",
      change: changeOfCall,
      resolve,
      approvalSummary: routineCallSummary,
      ownerSummaryOf: (input, { trustLevel }) =>
        trustLevel === "owner"
          ? Effect.succeedNone
          : resolve(input).pipe(
              Effect.map(routineCardOf),
              Effect.orElseSucceed(() => Option.none<string>())
            ),
      undoable: ({ op }) => op === "set_up",
      changesRoutine: ({ op }) => routineChangeOps.has(op),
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

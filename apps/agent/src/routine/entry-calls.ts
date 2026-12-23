import { Effect, Option } from "effect";

import { makeProposalToolName } from "../approval/proposal-tool-names.ts";
import {
  savingRunOfCall,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import { entryNewsOf } from "../coaching/entry-news.ts";
import { ToolFailed } from "../model-gateway/agent-tool.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { failWith } from "./change-routine-input.ts";
import { entryRecordsOf, recordEntryUndo } from "./entry-undo.ts";
import { entryGoneFailure, refusedFailure } from "./routine-call-outcomes.ts";
import { trackerValuesOf } from "./routine-deciding-values.ts";
import { entrySourceOf } from "./routine-owner-words.ts";
import type { EntryWords } from "./routine-owner-words.ts";
import { entryOutputOf, valuesForModelOf } from "./routine-presentation.ts";
import type { RoutineTarget } from "./routine-target.ts";
import { changeRoutineToolName } from "./routine-tool-names.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import { trackerOfRoutine } from "./routine-tracker.ts";
import type { StoredEntry } from "./tracker-entries.ts";

export const confirmOnlyFromTapMessage =
  'confirm runs only from a tap of a "Log this?" Choice. Offer the drafts with a Proposal instead.';

const draftsNextStep = (entries: readonly StoredEntry[]) =>
  `These entries are drafts, because this run read text from outside. No query counts them. Offer them with ${makeProposalToolName}: one Choice named "Log this" with the action ${changeRoutineToolName} {"op": "confirm", "values": {"entryIds": ${JSON.stringify(entries.map(({ entryId }) => entryId))}}}.`;

export const draftsOfJobNextStep =
  "These entries are drafts, because a Background Job wrote them. No query counts them. Say in the result that they are drafts, so that the Owner can confirm them in the chat.";

export const entryCallsOf = (
  services: RoutineToolServices,
  eventId: string,
  words: EntryWords
) => {
  const { ownerWords, logsOnlyDrafts = false } = words;
  const { routines } = services;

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
      sourceOf: entrySourceOf(call, words),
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
    yield* recordEntryUndo(
      services,
      { eventId, toolCallId: call.toolCallId },
      { entryIds: logged.entries.map(({ entryId }) => entryId) }
    );
    return {
      logged: yield* Effect.forEach(confirmed, (entry) =>
        progressOf(entry).pipe(
          Effect.map((progress) => ({ ...entryOutputOf(entry), ...progress }))
        )
      ),
      drafts: drafts.map(entryOutputOf),
      ...(drafts.length === 0
        ? {}
        : {
            next: logsOnlyDrafts ? draftsOfJobNextStep : draftsNextStep(drafts),
          }),
    };
  });

  const correct = Effect.fnUntraced(function* correct(
    target: Extract<RoutineTarget, { readonly op: "correct" }>,
    call: WorkCall
  ) {
    const entryIds = [target.entry.entryId];
    const earlier = yield* entryRecordsOf(routines, entryIds);
    const corrected = yield* routines.correct({
      entryId: target.entry.entryId,
      values: target.values,
      trustLevel: trustLevelOfSavedValues(
        yield* trackerValuesOf(services, target.entry.routineId, target.values),
        savingRunOfCall(call, ownerWords)
      ),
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
        yield* recordEntryUndo(
          services,
          { eventId, toolCallId: call.toolCallId },
          { entryIds, earlier }
        );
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
    target: Extract<RoutineTarget, { readonly op: "delete_entry" }>,
    { toolCallId }: WorkCall
  ) {
    const entryIds = [target.entry.entryId];
    const earlier = yield* entryRecordsOf(routines, entryIds);
    const deleted = yield* routines.deleteEntry(target.entry.entryId);
    if (Option.isNone(deleted)) {
      return yield* entryGoneFailure();
    }
    yield* recordEntryUndo(
      services,
      { eventId, toolCallId },
      { entryIds, earlier }
    );
    return { deleted: entryOutputOf(deleted.value) };
  });

  const confirm = Effect.fnUntraced(function* confirm(
    target: Extract<RoutineTarget, { readonly op: "confirm" }>,
    { ownerApproval, toolCallId }: WorkCall
  ) {
    if (ownerApproval === undefined) {
      return yield* new ToolFailed({ message: confirmOnlyFromTapMessage });
    }
    const entryIds = target.entries.map(({ entryId }) => entryId);
    const earlier = yield* entryRecordsOf(routines, entryIds);
    const confirmed = yield* routines.confirm(entryIds);
    yield* recordEntryUndo(
      services,
      { eventId, toolCallId },
      { entryIds: confirmed.map(({ entryId }) => entryId), earlier }
    );
    return { confirmed: confirmed.map(entryOutputOf) };
  });

  return { log, correct, deleteEntry, confirm };
};

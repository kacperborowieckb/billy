import { Effect, Option } from "effect";

import type { OwnerWordsRule } from "../approval/tool-gate.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import type { ChangeRoutineCall, RoutineOp } from "./change-routine-input.ts";
import { rawValuesFoundInWords, valuesFoundInWords } from "./owner-words.ts";
import type { RoutineTarget } from "./routine-target.ts";
import type { RoutineToolServices } from "./routine-tool-services.ts";
import { trackerOfRoutine } from "./routine-tracker.ts";
import type { CheckedEntry, EntrySource } from "./tracker-entries.ts";

const ownerSource: EntrySource = {
  recordState: "confirmed",
  trustLevel: "owner",
};

const draftSource: EntrySource = {
  recordState: "draft",
  trustLevel: "untrusted",
};

export const entrySourceOf =
  ({ markedUntrusted, ownerApproval, ownerWords }: WorkCall) =>
  ({ fields, values }: CheckedEntry): EntrySource => {
    if (ownerApproval !== undefined) {
      return {
        recordState: "confirmed",
        trustLevel: ownerApproval.questionTurn.trustLevel,
      };
    }
    if (!markedUntrusted) {
      return ownerSource;
    }
    return ownerWords !== undefined &&
      valuesFoundInWords(fields, values, ownerWords)
      ? ownerSource
      : draftSource;
  };

const opsThatRunInOwnerWords: ReadonlySet<RoutineOp> = new Set([
  "set_up",
  "change",
  "pause",
  "hold",
  "resume",
  "coaching",
]);

const opsThatRunWhenValuesAreInOwnerWords: ReadonlySet<RoutineOp> = new Set([
  "correct",
  "delete_entry",
]);

export const ownerWordsRuleOf = ({ op }: ChangeRoutineCall): OwnerWordsRule => {
  if (opsThatRunInOwnerWords.has(op)) {
    return "RunsAtOnce";
  }
  if (op === "log") {
    return "LogsValuesInWords";
  }
  return opsThatRunWhenValuesAreInOwnerWords.has(op)
    ? "RunsWhenValuesInWords"
    : "AsksOwner";
};

export const entryValuesFoundIn = (
  { routines }: RoutineToolServices,
  target: RoutineTarget,
  ownerWords: string
) => {
  if (target.op !== "correct" && target.op !== "delete_entry") {
    return Effect.succeed(false);
  }
  const { entry } = target;
  return routines.byId(entry.routineId).pipe(
    Effect.map((routine) => {
      const fields = Option.match(Option.flatMap(routine, trackerOfRoutine), {
        onNone: () => [],
        onSome: (tracker) => tracker.fields,
      });
      return target.op === "correct"
        ? rawValuesFoundInWords(fields, target.values, ownerWords)
        : valuesFoundInWords(fields, entry.values, ownerWords);
    })
  );
};

import { Option, Schema } from "effect";

import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { quotedInLine } from "../receipt/quoted-in-line.ts";
import { changeResultOfRun } from "../receipt/tool-change.ts";
import type { ChangeResult, SavedItem } from "../receipt/tool-change.ts";
import { periodText } from "./routine-period.ts";
import type { StoredRoutine } from "./routines.ts";

const SavedOutput = Schema.Struct({
  saved: Schema.Struct({ line: Schema.String, savedAs: Schema.String }),
});

const decodeSavedOutput = Schema.decodeUnknownOption(SavedOutput);

export const savedItemsOf = (output: unknown): readonly SavedItem[] =>
  Option.match(decodeSavedOutput(output), {
    onNone: () => [],
    onSome: ({ saved }) => [{ ownerLine: saved.line, savedAs: saved.savedAs }],
  });

export const changeResultOf = (output: unknown): ChangeResult =>
  Option.isSome(decodeSavedOutput(output))
    ? "listed_as_saved"
    : changeResultOfRun(output);

const savedOf = (line: string, savedAs: string) => ({
  saved: { line, savedAs },
});

export const setUpSavedOf = (
  { ownerApproval }: Pick<WorkCall, "ownerApproval">,
  routine: StoredRoutine,
  checkIn: string
) =>
  ownerApproval?.questionTurn.trustLevel === "untrusted"
    ? {}
    : savedOf(
        `Routine set: ${quotedInLine(routine.name)}, check-in ${checkIn}`,
        `Routine ${routine.routineId}`
      );

export const ranInOwnerWordsAfterOutsideText = ({
  markedUntrusted,
  ownerApproval,
}: Pick<WorkCall, "markedUntrusted" | "ownerApproval">) =>
  markedUntrusted && ownerApproval === undefined;

export type RoutineChangeKind =
  | { readonly _tag: "Changed" }
  | { readonly _tag: "Paused" }
  | { readonly _tag: "Held"; readonly until: string }
  | { readonly _tag: "Resumed" };

const changeWordsOf = (kind: RoutineChangeKind) => {
  switch (kind._tag) {
    case "Changed": {
      return "Routine changed";
    }
    case "Paused": {
      return "Routine paused";
    }
    case "Held": {
      return `Routine held until ${periodText(kind.until)}`;
    }
    case "Resumed": {
      return "Routine resumed";
    }
    default: {
      return kind satisfies never;
    }
  }
};

export const changeSavedOf = (
  call: Pick<WorkCall, "markedUntrusted" | "ownerApproval">,
  routine: StoredRoutine,
  kind: RoutineChangeKind
) =>
  ranInOwnerWordsAfterOutsideText(call)
    ? savedOf(
        `${changeWordsOf(kind)}: ${quotedInLine(routine.name)}, version ${routine.version}`,
        `Routine ${routine.routineId}`
      )
    : {};

export const coachingSavedOf = (
  call: Pick<WorkCall, "markedUntrusted" | "ownerApproval">,
  coachingLine: string
) =>
  ranInOwnerWordsAfterOutsideText(call)
    ? savedOf(`Coaching set: ${coachingLine}`, "Coaching")
    : {};

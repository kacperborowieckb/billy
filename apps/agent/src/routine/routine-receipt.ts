import { Option, Schema } from "effect";

import {
  untrustedContentClosing,
  untrustedContentOpening,
} from "../notes/note.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import { quotedInLine } from "../receipt/quoted-in-line.ts";
import { changeResultOfRun } from "../receipt/tool-change.ts";
import type { ChangeResult, SavedItem } from "../receipt/tool-change.ts";
import { periodText } from "./routine-period.ts";
import { routineLabelOf } from "./routine-presentation.ts";
import type { StoredRoutine } from "./routines.ts";

const SavedOutput = Schema.Struct({
  saved: Schema.Struct({
    what: Schema.String,
    routine: Schema.optionalKey(Schema.String),
    details: Schema.String,
    savedAs: Schema.String,
  }),
});

const decodeSavedOutput = Schema.decodeUnknownOption(SavedOutput);

export const savedItemsOf = (output: unknown): readonly SavedItem[] =>
  Option.match(decodeSavedOutput(output), {
    onNone: () => [],
    onSome: ({ saved }) => [
      {
        ownerLine: ownerLineOf(saved),
        savedAs: saved.savedAs,
        ...listedAsOf(saved),
      },
    ],
  });

export const changeResultOf = (output: unknown): ChangeResult =>
  Option.isSome(decodeSavedOutput(output))
    ? "listed_as_saved"
    : changeResultOfRun(output);

const markedPrefix = `${untrustedContentOpening}\n`;

const markedSuffix = `\n${untrustedContentClosing}`;

const unmarkedLabel = (label: string) =>
  label.startsWith(markedPrefix) && label.endsWith(markedSuffix)
    ? label.slice(markedPrefix.length, -markedSuffix.length)
    : label;

interface SavedLine {
  readonly what: string;
  readonly routine?: string;
  readonly details: string;
  readonly savedAs: string;
}

const savedOf = (saved: SavedLine) => ({ saved });

const isMarkedLabel = (label: string) => unmarkedLabel(label) !== label;

const listedAsOf = ({ what, routine, details }: SavedLine) =>
  routine !== undefined && isMarkedLabel(routine)
    ? { listedAs: `${what}: a Routine${details}` }
    : {};

const ownerLineOf = ({ what, routine, details }: SavedLine) =>
  routine === undefined
    ? `${what}: ${details}`
    : `${what}: ${quotedInLine(unmarkedLabel(routine))}${details}`;

export const setUpSavedOf = (
  { ownerApproval }: Pick<WorkCall, "ownerApproval">,
  routine: StoredRoutine,
  checkIn: string
) =>
  ownerApproval?.questionTurn.trustLevel === "untrusted"
    ? {}
    : savedOf({
        what: "Routine set",
        routine: routineLabelOf(routine),
        details: `, check-in ${checkIn}`,
        savedAs: `Routine ${routine.routineId}`,
      });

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
  { ownerApproval }: Pick<WorkCall, "ownerApproval">,
  routine: StoredRoutine,
  kind: RoutineChangeKind
) =>
  ownerApproval === undefined
    ? savedOf({
        what: changeWordsOf(kind),
        routine: routineLabelOf(routine),
        details: `, version ${routine.version}`,
        savedAs: `Routine ${routine.routineId}`,
      })
    : {};

export const coachingSavedOf = (
  { ownerApproval }: Pick<WorkCall, "ownerApproval">,
  coachingLine: string
) =>
  ownerApproval === undefined
    ? savedOf({
        what: "Coaching set",
        details: coachingLine,
        savedAs: "Coaching",
      })
    : {};

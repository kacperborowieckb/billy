import { Schema } from "effect";

import type { SpokenChange } from "./spoken-change.ts";

export type ChangeWords =
  | "new Note"
  | "change to a Note"
  | "change to an Open Loop"
  | "change to the Profile"
  | "change to the Contact Details"
  | "save of a habit"
  | "change to the time zone"
  | "change to Quiet Hours"
  | "change to the message Budget"
  | "change to the Identity Preset"
  | "change to the Detail Level"
  | "change to coaching"
  | "change to a mute"
  | "change to the pause of your own work"
  | "change to the Brief"
  | "change to a setting"
  | "new Schedule"
  | "change to a Schedule"
  | "new Routine"
  | "new watch"
  | "change to a watch"
  | "new Stored Script"
  | "change to a Stored Script"
  | "change to a Work Log"
  | "new permission"
  | "change to a Routine"
  | "new Goal Plan"
  | "change to a Goal Plan"
  | "new Planned Job"
  | "change to a Planned Job"
  | "change to a page"
  | "delete of a page"
  | "Routine log"
  | "check-in answer"
  | "undo of a change"
  | "change in a connected service"
  | "disconnect of a service"
  | "stop of a Background Job";

export type ChangeResult =
  | "ran"
  | "changed_nothing"
  | "listed_as_saved"
  | "not_run"
  | "unconfirmed"
  | "waits"
  | "queued"
  | "queued_undoable";

export interface ToolChange {
  readonly words: ChangeWords;
}

export type DeclaredChange<Input> =
  | (ToolChange & { readonly reads?: (input: Input) => boolean })
  | {
      readonly wordsOf: (input: unknown) => ChangeWords;
      readonly reads: (input: Input) => boolean;
    }
  | ((input: Input) => ToolChange | undefined);

export const changing = (words: ChangeWords): ToolChange => ({ words });

export const changingNothing = (): ToolChange | undefined => undefined;

export const namingNoItem = (): DoneItem | undefined => undefined;

const saysThatNothingChanged = Schema.is(
  Schema.Union([
    Schema.Struct({ changed: Schema.Literal(false) }),
    Schema.Struct({ alreadyKept: Schema.Literal(true) }),
    Schema.Struct({ alreadySet: Schema.Literal(true) }),
    Schema.Struct({ alreadyClosed: Schema.Literal(true) }),
  ])
);

export const changeResultOfRun = (output: unknown): ChangeResult =>
  saysThatNothingChanged(output) ? "changed_nothing" : "ran";

export interface SavedItem {
  readonly ownerLine: string;
  readonly savedAs: string;
  readonly listedAs?: string;
  readonly addsTarget?: true;
  readonly spoken?: SpokenChange;
}

export interface DoneItem {
  readonly ownerLine: string;
  readonly listedAs: string;
}

export interface UndoneItem {
  readonly ownerLine: string;
  readonly undoneAs: string;
  readonly undoneTool: string;
}

export interface FixTarget<Input> {
  readonly keyOf: (input: Input) => string;
  readonly isMiss: (failureMessage: string) => boolean;
  readonly coversEveryTry?: true;
  readonly recordNamesOf?: (input: Input) => readonly string[];
}

export interface ChangeReport {
  readonly createsNew: boolean;
  readonly fixesEveryTry: boolean;
  readonly fixTargetOf: (input: unknown) => string | undefined;
  readonly recordsOf: (input: unknown) => readonly string[];
  readonly recordNamesOf: (input: unknown) => readonly string[];
  readonly isMissingTarget: (failureMessage: string) => boolean;
  readonly changeOf: (input: unknown) => ToolChange | undefined;
  readonly isHousekeeping: (input: unknown) => boolean;
  readonly changeResultOf: (output: unknown) => ChangeResult;
  readonly savedItemsOf: (output: unknown) => readonly SavedItem[];
  readonly doneItemOf: (output: unknown) => DoneItem | undefined;
  readonly undoneItemsOf: (output: unknown) => readonly UndoneItem[];
}

export const changeReportOf = ({
  createsNew = false,
  fixesEveryTry = false,
  changeOf = changingNothing,
  isHousekeeping = () => false,
  changeResultOf = changeResultOfRun,
  savedItemsOf = () => [],
  doneItemOf = namingNoItem,
  fixTargetOf = () => "",
  recordsOf = () => [],
  recordNamesOf = () => [],
  isMissingTarget = () => false,
  undoneItemsOf = () => [],
}: Partial<ChangeReport>): ChangeReport => ({
  createsNew,
  fixesEveryTry,
  changeOf,
  isHousekeeping,
  changeResultOf,
  savedItemsOf,
  doneItemOf,
  fixTargetOf,
  recordsOf,
  recordNamesOf,
  isMissingTarget,
  undoneItemsOf,
});

export const changeOfDeclared =
  <Input>(
    declared: DeclaredChange<Input>,
    isInput: (value: unknown) => value is Input
  ) =>
  (input: unknown): ToolChange | undefined => {
    if (typeof declared === "function") {
      return isInput(input) ? declared(input) : undefined;
    }
    if (
      declared.reads !== undefined &&
      isInput(input) &&
      declared.reads(input)
    ) {
      return undefined;
    }
    return "wordsOf" in declared
      ? { words: declared.wordsOf(input) }
      : { words: declared.words };
  };

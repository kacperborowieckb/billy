import {
  savingRunOfCall,
  trustLevelOfSavedValues,
} from "../approval/saved-value-trust.ts";
import type { WorkCall } from "../personal-agent/recorded-tool.ts";
import type { CheckedEntry, EntrySource } from "./tracker-entries.ts";

const draftSource: EntrySource = {
  recordState: "draft",
  trustLevel: "untrusted",
};

export interface EntryWords {
  readonly ownerWords: string | undefined;
  readonly logsOnlyDrafts?: boolean;
}

export const entrySourceOf =
  (
    call: WorkCall,
    { ownerWords: questionTurnWords, logsOnlyDrafts = false }: EntryWords
  ) =>
  ({ fields, values }: CheckedEntry): EntrySource => {
    if (logsOnlyDrafts) {
      return draftSource;
    }
    const run = savingRunOfCall(call, questionTurnWords);
    const trustLevel = trustLevelOfSavedValues(
      [{ _tag: "TrackerValues", fields, values }],
      run
    );
    const confirmed: EntrySource = { recordState: "confirmed", trustLevel };
    if (call.ownerApproval !== undefined) {
      return confirmed;
    }
    return run.ownerWords === undefined || trustLevel === "untrusted"
      ? draftSource
      : confirmed;
  };
